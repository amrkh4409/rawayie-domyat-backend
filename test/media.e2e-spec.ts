// test/media.e2e-spec.ts
//
// M4 end-to-end suite: media uploads over real HTTP with the full guard
// pipeline. The database is swapped for the shared InMemoryPrisma mock and
// StorageService is replaced by an in-memory tracking mock — everything else
// (file-type sniffing, sharp re-encode, multer limits, controller, guards)
// runs the real production code.
//
// Scenarios (plan §6.3 / §M4):
//   1. valid upload → 201, width/height present, mimetype=webp
//   2. renamed .exe as .png → 415 (magic-byte rejection)
//   3. oversized file (>5 MB) → 413 (multer limit)
//   4. unauthenticated upload → 401
//   5. delete permissions — non-owner non-Editor 403; owner 200; file gone
//      from storage after delete
//   6. coverImageId SetNull cascade — delete media used as article cover →
//      article.coverImageId becomes null
//   7. article with coverImageId → GET /articles/:slug returns working URL

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import sharp from 'sharp';
import type { Server } from 'node:http';
import request from 'supertest';
import { Role, ArticleStatus, Locale } from '../generated/prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { STORAGE_SERVICE } from '../src/media/storage/storage.interface';
import type {
  StorageService,
  UploadResult,
} from '../src/media/storage/storage.interface';
import { InMemoryPrisma, genId } from './in-memory-prisma';

// ── Env ─────────────────────────────────────────────────────────────────
const ACCESS_SECRET = 'e2e-access-secret';
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://e2e:test@localhost:5432/e2e';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_ACCESS_SECRET = ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret';
process.env.JWT_EMAIL_VERIFY_SECRET = 'e2e-email-verify-secret';
process.env.JWT_PASSWORD_RESET_SECRET = 'e2e-password-reset-secret';
process.env.CORS_ORIGIN = 'http://localhost:3000';
process.env.ARGON2_MEMORY_COST = '1024';
process.env.ARGON2_TIME_COST = '1';
process.env.ARGON2_PARALLELISM = '1';
process.env.STORAGE_PROVIDER = 'local';
process.env.STORAGE_LOCAL_DIR = 'uploads';
process.env.STORAGE_PUBLIC_BASE_URL = 'http://127.0.0.1:3000/uploads';

// ── Helpers ─────────────────────────────────────────────────────────────

interface MediaResponse {
  id: string;
  url: string;
  mimetype: string;
  width: number;
  height: number;
  uploadedByName: string;
}

interface MediaListResponse {
  data: MediaResponse[];
  meta: { total: number; page: number };
}

interface FlatArticleItem {
  slug: string;
  cover: { id: string; url: string; alt: string | null } | null;
}

interface ArticleListBody {
  data: FlatArticleItem[];
}

function accessTokenFor(sub: string, email: string, role: Role): string {
  return sign({ sub, email, role, tokenType: 'access' }, ACCESS_SECRET, {
    expiresIn: '15m',
  });
}

/** Create a small valid JPEG buffer (100×60, solid colour). */
async function makeJpegBuffer(): Promise<Buffer> {
  return sharp({
    create: {
      width: 100,
      height: 60,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  })
    .jpeg()
    .toBuffer();
}

/** Create a small valid PNG buffer (80×40, solid colour). */
async function makePngBuffer(): Promise<Buffer> {
  return sharp({
    create: {
      width: 80,
      height: 40,
      channels: 3,
      background: { r: 0, g: 128, b: 255 },
    },
  })
    .png()
    .toBuffer();
}

/** Create a small valid WebP buffer (70×50). */
async function makeWebpBuffer(): Promise<Buffer> {
  return sharp({
    create: {
      width: 70,
      height: 50,
      channels: 3,
      background: { r: 0, g: 200, b: 100 },
    },
  })
    .webp()
    .toBuffer();
}

/** Create a PNG-like buffer with wrong magic bytes (pretend .exe). */
function makeFakeBuffer(): Buffer {
  return Buffer.from('MZ\x90\x00\x03\x00 fake executable content here');
}

// ── Mock StorageService ──────────────────────────────────────────────────
class MockStorageService implements StorageService {
  /** storageKey → buffer map */
  readonly store = new Map<string, Buffer>();
  /** recorded delete calls */
  readonly deletedKeys: string[] = [];

  upload(
    buffer: Buffer,
    filename: string,
    _mimeType: string,
  ): Promise<UploadResult> {
    this.store.set(filename, buffer);
    return Promise.resolve({
      storageKey: filename,
      url: `${process.env.STORAGE_PUBLIC_BASE_URL}/${filename}`,
    });
  }

  delete(storageKey: string): Promise<void> {
    this.store.delete(storageKey);
    this.deletedKeys.push(storageKey);
    return Promise.resolve();
  }
}

// ── Tests ───────────────────────────────────────────────────────────────
describe('M4 media uploads (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;
  let mockStorage: MockStorageService;

  const authorId = genId();
  const otherAuthorId = genId();
  const editorId = genId();

  const authorToken = accessTokenFor(authorId, 'author@test.com', Role.AUTHOR);
  const otherToken = accessTokenFor(
    otherAuthorId,
    'other@test.com',
    Role.AUTHOR,
  );
  const editorToken = accessTokenFor(editorId, 'editor@test.com', Role.EDITOR);

  beforeAll(async () => {
    prisma = new InMemoryPrisma();
    mockStorage = new MockStorageService();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(STORAGE_SERVICE)
      .useValue(mockStorage)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    server = app.getHttpServer() as Server;
    await app.init();
  });

  beforeEach(() => {
    prisma.reset();
    mockStorage.store.clear();
    mockStorage.deletedKeys.length = 0;
    prisma.seedUser({
      id: authorId,
      email: 'author@test.com',
      name: 'Test Author',
      role: Role.AUTHOR,
    });
    prisma.seedUser({
      id: otherAuthorId,
      email: 'other@test.com',
      name: 'Other Author',
      role: Role.AUTHOR,
    });
    prisma.seedUser({
      id: editorId,
      email: 'editor@test.com',
      name: 'Editor',
      role: Role.EDITOR,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  // ── Scenario 1: valid upload → 201 ──────────────────────────────────
  describe('valid upload', () => {
    it('uploads a JPEG and returns 201 with width/height and webp mimetype', async () => {
      const buf = await makeJpegBuffer();
      const res = await request(server)
        .post('/media/upload')
        .set('Authorization', `Bearer ${authorToken}`)
        .attach('file', buf, {
          filename: 'photo.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201);

      const body = res.body as MediaResponse;
      expect(body).toHaveProperty('id');
      expect(body).toHaveProperty('url');
      expect(body.mimetype).toBe('image/webp');
      expect(body).toHaveProperty('width');
      expect(body).toHaveProperty('height');
      expect(body.width).toBeGreaterThan(0);
      expect(body.height).toBeGreaterThan(0);
      expect(body.uploadedByName).toBe('Test Author');
      expect(mockStorage.store.size).toBe(1);
    });

    it('uploads a PNG and returns 201', async () => {
      const buf = await makePngBuffer();
      const res = await request(server)
        .post('/media/upload')
        .set('Authorization', `Bearer ${authorToken}`)
        .attach('file', buf, { filename: 'icon.png', contentType: 'image/png' })
        .expect(201);
      expect((res.body as MediaResponse).mimetype).toBe('image/webp');
    });

    it('uploads a WebP and returns 201', async () => {
      const buf = await makeWebpBuffer();
      const res = await request(server)
        .post('/media/upload')
        .set('Authorization', `Bearer ${authorToken}`)
        .attach('file', buf, {
          filename: 'photo.webp',
          contentType: 'image/webp',
        })
        .expect(201);
      expect((res.body as MediaResponse).mimetype).toBe('image/webp');
    });
  });

  // ── Scenario 2: magic-byte rejection → 415 ──────────────────────────
  describe('magic-byte rejection', () => {
    it('rejects a renamed .exe with 415', async () => {
      const buf = makeFakeBuffer();
      const res = await request(server)
        .post('/media/upload')
        .set('Authorization', `Bearer ${authorToken}`)
        .attach('file', buf, {
          filename: 'virus.png',
          contentType: 'image/png',
        })
        .expect(415);

      expect((res.body as { message: string }).message).toMatch(
        /Unsupported file type/i,
      );
      expect(mockStorage.store.size).toBe(0);
    });
  });

  // ── Scenario 3: oversized file → 413 ────────────────────────────────
  describe('oversized file', () => {
    it('rejects a file > 5 MB with 413 or 400', async () => {
      // Create a buffer slightly over 5 MB
      const buf = Buffer.alloc(5 * 1024 * 1024 + 1, 0xff);
      const res = await request(server)
        .post('/media/upload')
        .set('Authorization', `Bearer ${authorToken}`)
        .attach('file', buf, {
          filename: 'huge.png',
          contentType: 'image/png',
        });

      // Multer returns 413 Payload Too Large or 400 depending on version
      expect([400, 413]).toContain(res.status);
      expect(mockStorage.store.size).toBe(0);
    });
  });

  // ── Scenario 4: unauthenticated upload → 401 ────────────────────────
  describe('unauthenticated upload', () => {
    it('returns 401 when no token is provided', async () => {
      const buf = await makeJpegBuffer();
      await request(server)
        .post('/media/upload')
        .attach('file', buf, {
          filename: 'test.jpg',
          contentType: 'image/jpeg',
        })
        .expect(401);
    });

    it('returns 401 with an invalid token', async () => {
      const buf = await makeJpegBuffer();
      await request(server)
        .post('/media/upload')
        .set('Authorization', 'Bearer invalid-token-here')
        .attach('file', buf, {
          filename: 'test.jpg',
          contentType: 'image/jpeg',
        })
        .expect(401);
    });
  });

  // ── Scenario 5: delete permissions ───────────────────────────────────
  describe('delete permissions', () => {
    let mediaId: string;
    let mediaStorageKey: string;

    beforeEach(() => {
      // Seed a media record directly (avoids the 10/min upload throttle)
      mediaId = genId();
      mediaStorageKey = `del-${mediaId}.jpg`;
      prisma.seedMedia({
        id: mediaId,
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/${mediaStorageKey}`,
        storageKey: mediaStorageKey,
        mimeType: 'image/webp',
        uploadedById: authorId,
      });
      mockStorage.store.set(mediaStorageKey, Buffer.from('fake'));
    });

    it('returns 403 for a non-owner non-Editor author', async () => {
      await request(server)
        .delete(`/media/${mediaId}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(403);
      // File still in storage
      expect(mockStorage.store.has(mediaStorageKey)).toBe(true);
    });

    it('returns 200 for the owner and removes the file from storage', async () => {
      await request(server)
        .delete(`/media/${mediaId}`)
        .set('Authorization', `Bearer ${authorToken}`)
        .expect(204);

      // File gone from storage
      expect(mockStorage.store.has(mediaStorageKey)).toBe(false);
      expect(mockStorage.deletedKeys).toContain(mediaStorageKey);

      // GET returns 404 now
      await request(server).get(`/media/${mediaId}`).expect(404);
    });

    it('returns 204 for an Editor and removes the file', async () => {
      await request(server)
        .delete(`/media/${mediaId}`)
        .set('Authorization', `Bearer ${editorToken}`)
        .expect(204);

      expect(mockStorage.store.has(mediaStorageKey)).toBe(false);
    });
  });

  // ── Scenario 6: coverImageId SetNull cascade ─────────────────────────
  describe('coverImageId cascade', () => {
    it('nulls article.coverImageId when the referenced media is deleted', async () => {
      // Seed a media record directly
      const coverMediaId = genId();
      const coverKey = `cover-${coverMediaId}.jpg`;
      prisma.seedMedia({
        id: coverMediaId,
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/${coverKey}`,
        storageKey: coverKey,
        mimeType: 'image/webp',
        uploadedById: authorId,
      });
      mockStorage.store.set(coverKey, Buffer.from('fake'));

      // Seed an article that references this media as its cover
      const articleSlug = 'article-with-cover';
      prisma.seedArticle({
        slug: articleSlug,
        authorId,
        status: ArticleStatus.DRAFT,
        coverImageId: coverMediaId,
        translations: [
          { locale: Locale.EN, title: 'Cover Test', content: 'body' },
        ],
      });

      // Verify the coverImageId is set
      const article = prisma.articles.values().next().value as
        { coverImageId: string | null } | undefined;
      expect(article).toBeDefined();
      expect(article!.coverImageId).toBe(coverMediaId);

      // Delete the media via the API
      await request(server)
        .delete(`/media/${coverMediaId}`)
        .set('Authorization', `Bearer ${authorToken}`)
        .expect(204);

      // Article's coverImageId should now be null (cascade)
      const updatedArticle = prisma.articles.values().next().value as
        { coverImageId: string | null } | undefined;
      expect(updatedArticle!.coverImageId).toBeNull();
    });
  });

  // ── Scenario 7: article with coverImageId → working URL ─────────────
  describe('article cover image URL', () => {
    it('GET /articles/:slug and GET /articles expose the resolved cover object', async () => {
      // Seed a media record directly
      const coverMediaId = genId();
      const coverKey = `cover-${coverMediaId}.png`;
      const coverUrl = `${process.env.STORAGE_PUBLIC_BASE_URL}/${coverKey}`;
      prisma.seedMedia({
        id: coverMediaId,
        url: coverUrl,
        storageKey: coverKey,
        mimeType: 'image/webp',
        alt: 'Sunset over the Nile',
        uploadedById: authorId,
      });

      // Seed a published article with this cover
      const slug = 'published-with-cover';
      prisma.seedArticle({
        slug,
        authorId,
        status: ArticleStatus.PUBLISHED,
        coverImageId: coverMediaId,
        publishedAt: new Date(),
        translations: [
          { locale: Locale.EN, title: 'Cover Article', content: 'content' },
        ],
      });

      const expectedCover = {
        id: coverMediaId,
        url: coverUrl,
        alt: 'Sunset over the Nile',
      };

      // The public detail view (no locale → flattened ArticleDetailView)
      // carries the resolved `cover` object, not the raw ID.
      const detailRes = await request(server)
        .get(`/articles/${slug}`)
        .expect(200);
      expect(detailRes.body.cover).toEqual(expectedCover);
      expect(detailRes.body.coverImageId).toBeUndefined();

      // The public feed carries the same object on every flat item.
      const feedRes = await request(server).get('/articles').expect(200);
      const feedItem = (feedRes.body as ArticleListBody).data.find(
        (item) => item.slug === slug,
      );
      expect(feedItem).toBeDefined();
      expect(feedItem!.cover).toEqual(expectedCover);

      // The admin view (?locale=all) keeps coverImageId AND adds `cover`.
      const adminRes = await request(server)
        .get(`/articles/${slug}`)
        .query({ locale: 'all' })
        .expect(200);
      expect(adminRes.body.coverImageId).toBe(coverMediaId);
      expect(adminRes.body.cover).toEqual(expectedCover);

      // The cover media record itself still resolves independently.
      const mediaRes = await request(server)
        .get(`/media/${coverMediaId}`)
        .expect(200);
      expect((mediaRes.body as MediaResponse).url).toBe(coverUrl);
    });
  });

  // ── GET /media list ─────────────────────────────────────────────────
  describe('GET /media', () => {
    it('returns paginated media list', async () => {
      // Seed two media records directly
      prisma.seedMedia({
        id: genId(),
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/a.jpg`,
        storageKey: 'a.jpg',
        mimeType: 'image/webp',
        uploadedById: authorId,
      });
      prisma.seedMedia({
        id: genId(),
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/b.png`,
        storageKey: 'b.png',
        mimeType: 'image/webp',
        uploadedById: authorId,
      });

      const res = await request(server).get('/media').expect(200);
      const body = res.body as MediaListResponse;

      expect(body.data).toHaveLength(2);
      expect(body.meta.total).toBe(2);
      expect(body.meta.page).toBe(1);
    });
  });

  // ── GET /media/mine ─────────────────────────────────────────────────
  describe('GET /media/mine', () => {
    it('returns 401 without a token', async () => {
      await request(server).get('/media/mine').expect(401);
    });

    it('returns 401 with an invalid token', async () => {
      await request(server)
        .get('/media/mine')
        .set('Authorization', 'Bearer invalid-token-here')
        .expect(401);
    });

    it('returns 403 for a USER (below AUTHOR)', async () => {
      const userToken = accessTokenFor(genId(), 'user@test.com', Role.USER);
      await request(server)
        .get('/media/mine')
        .set('Authorization', `Bearer ${userToken}`)
        .expect(403);
    });

    it('returns only the requester’s own uploads, newest first', async () => {
      // Three for the author, two for the other author
      prisma.seedMedia({
        id: genId(),
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/a.jpg`,
        storageKey: 'a.jpg',
        mimeType: 'image/webp',
        uploadedById: authorId,
      });
      prisma.seedMedia({
        id: genId(),
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/b.jpg`,
        storageKey: 'b.jpg',
        mimeType: 'image/webp',
        uploadedById: otherAuthorId,
      });
      prisma.seedMedia({
        id: genId(),
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/c.jpg`,
        storageKey: 'c.jpg',
        mimeType: 'image/webp',
        uploadedById: authorId,
      });
      prisma.seedMedia({
        id: genId(),
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/d.jpg`,
        storageKey: 'd.jpg',
        mimeType: 'image/webp',
        uploadedById: otherAuthorId,
      });
      prisma.seedMedia({
        id: genId(),
        url: `${process.env.STORAGE_PUBLIC_BASE_URL}/e.jpg`,
        storageKey: 'e.jpg',
        mimeType: 'image/webp',
        uploadedById: authorId,
      });

      const mine = await request(server)
        .get('/media/mine')
        .set('Authorization', `Bearer ${authorToken}`)
        .expect(200);

      const body = mine.body as MediaListResponse;
      expect(body.meta.total).toBe(3);
      expect(body.data).toHaveLength(3);
      expect(body.data.every((m) => m.uploadedByName === 'Test Author')).toBe(
        true,
      );

      const others = await request(server)
        .get('/media/mine')
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect((others.body as MediaListResponse).meta.total).toBe(2);
    });

    it('respects the limit query param', async () => {
      for (let i = 0; i < 3; i += 1) {
        prisma.seedMedia({
          id: genId(),
          url: `${process.env.STORAGE_PUBLIC_BASE_URL}/f${i}.jpg`,
          storageKey: `f${i}.jpg`,
          mimeType: 'image/webp',
          uploadedById: authorId,
        });
      }

      const res = await request(server)
        .get('/media/mine')
        .query({ limit: 2 })
        .set('Authorization', `Bearer ${authorToken}`)
        .expect(200);

      const body = res.body as MediaListResponse;
      expect(body.data).toHaveLength(2);
      expect(body.meta.total).toBe(3);
    });
  });

  // ── GET /media/:id ──────────────────────────────────────────────────
  describe('GET /media/:id', () => {
    it('returns a single media record', async () => {
      // Seed a media record directly
      const mediaId = genId();
      const mediaUrl = `${process.env.STORAGE_PUBLIC_BASE_URL}/single.webp`;
      prisma.seedMedia({
        id: mediaId,
        url: mediaUrl,
        storageKey: 'single.webp',
        mimeType: 'image/webp',
        uploadedById: authorId,
      });

      const res = await request(server).get(`/media/${mediaId}`).expect(200);

      expect((res.body as MediaResponse).id).toBe(mediaId);
      expect((res.body as MediaResponse).url).toBe(mediaUrl);
    });

    it('returns 404 for non-existent media', async () => {
      await request(server).get(`/media/${genId()}`).expect(404);
    });
  });
});
