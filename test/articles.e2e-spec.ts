// test/articles.e2e-spec.ts
//
// M3 end-to-end suite: the articles surface + editorial workflow over real
// HTTP, with the real guard pipeline (JwtAuthGuard → RolesGuard /
// OwnerOrRolesGuard / CsrfGuard) and real locale resolution. The ONLY thing
// swapped out is the database — PrismaService is replaced by the shared
// in-memory store (in-memory-prisma.ts), which now implements the article
// semantics the services rely on: nested translation creates, per-locale
// translation upserts, the viewCount increment update, tag diffing, P2025 on
// a missing article, and the tsvector search query emulated against the
// translation rows (locale-scoped like the real generated column).
//
// Role assertions use Bearer access tokens (signed with the process's test
// JWT secret) so CsrfGuard skips them — the JWT payload is the sole source of
// role truth for the guards, and JwtStrategy validates signatures only.
//
// Scenarios (plan §6.3 / §6 / §6.11):
//   1. full workflow — Author creates DRAFT → submit → PENDING_REVIEW → Editor
//      publish → PUBLISHED, and publishedAt is set on the first publish
//   2. invalid transition — PATCH /articles/:id/publish on a fresh DRAFT → 409
//   3. ownership — Author B cannot PATCH Author A's draft (403); the owner and
//      any EDITOR+ can (200) (OwnerOrRolesGuard)
//   4. visibility — the public GET /articles feed never returns a DRAFT or
//      PENDING_REVIEW item, even with no filters at all
//   5. locale fallback — an EN-only article fetched with ?locale=ar returns
//      the EN content with isFallbackLocale: true
//   6. search scoping — a term that only matches the AR translation finds
//      nothing with ?locale=en (and the article with ?locale=ar)
//   7. viewCount — GET /articles/:slug increments the counter, and the read
//      still 200s when the fire-and-forget increment write is simulated to
//      fail (never 500s the article being read)
//   8. cover — the PUBLIC feed + detail resolve `coverImageId` into a
//      `{ id, url, alt }` object (and null when no cover is set); the admin
//      view keeps `coverImageId` and adds `cover` (§39.15)
//
// Run: npm run test:e2e

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import type { Server } from 'node:http';
import request from 'supertest';
import { ArticleStatus, Locale, Role } from '../generated/prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { InMemoryPrisma, genId } from './in-memory-prisma';

// ── Env for this process only — see auth.e2e-spec.ts. ───────────────────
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

function accessTokenFor(sub: string, email: string, role: Role): string {
  return sign({ sub, email, role, tokenType: 'access' }, ACCESS_SECRET, {
    expiresIn: '15m',
  });
}

interface CoverBody {
  id: string;
  url: string;
  alt: string | null;
}

interface ArticleAdminBody {
  id: string;
  slug: string;
  status: ArticleStatus;
  authorId: string;
  categoryId: string | null;
  coverImageId: string | null;
  cover: CoverBody | null;
  translations: Array<{
    locale: Locale;
    title: string;
    excerpt: string | null;
    content: string;
    readingTimeMinutes: number | null;
  }>;
  tagIds: string[];
  isComplete: boolean;
  publishedAt: string | null;
  scheduledAt: string | null;
  isFeatured: boolean;
}

interface FlatArticle {
  id: string;
  slug: string;
  status: ArticleStatus;
  author: { id: string; name: string };
  categoryId: string | null;
  cover: CoverBody | null;
  title: string | null;
  excerpt: string | null;
  publishedAt: string | null;
  scheduledAt: string | null;
  viewCount: number;
  isFallbackLocale: boolean;
}

interface ArticleDetailBody extends FlatArticle {
  content: string | null;
  readingTimeMinutes: number | null;
}

interface ArticleListBody {
  data: FlatArticle[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

interface ArticleTranslationInput {
  locale: Locale;
  title: string;
  content: string;
}

describe('M3 articles & editorial workflow (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;

  const authorIdA = genId();
  const authorIdB = genId();
  const editorId = genId();

  const authorAToken = accessTokenFor(
    authorIdA,
    'author-a@example.com',
    Role.AUTHOR,
  );
  const authorBToken = accessTokenFor(
    authorIdB,
    'author-b@example.com',
    Role.AUTHOR,
  );
  const editorToken = accessTokenFor(
    editorId,
    'editor@example.com',
    Role.EDITOR,
  );

  const createDraft = async (
    token: string,
    translations: ArticleTranslationInput[],
  ): Promise<ArticleAdminBody> => {
    const res = await request(server)
      .post('/articles')
      .set('Authorization', `Bearer ${token}`)
      .send({ translations })
      .expect(201);
    return res.body as ArticleAdminBody;
  };

  beforeAll(async () => {
    prisma = new InMemoryPrisma();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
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
    prisma.seedUser({
      id: authorIdA,
      email: 'author-a@example.com',
      name: 'Author A',
      role: Role.AUTHOR,
    });
    prisma.seedUser({
      id: authorIdB,
      email: 'author-b@example.com',
      name: 'Author B',
      role: Role.AUTHOR,
    });
    prisma.seedUser({
      id: editorId,
      email: 'editor@example.com',
      name: 'Editor',
      role: Role.EDITOR,
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('editorial workflow', () => {
    it('runs the full DRAFT → PENDING_REVIEW → PUBLISHED flow and sets publishedAt', async () => {
      const created = await createDraft(authorAToken, [
        { locale: Locale.EN, title: 'Beach Guide', content: 'Best beaches' },
      ]);
      expect(created.status).toBe(ArticleStatus.DRAFT);
      expect(created.authorId).toBe(authorIdA);
      expect(created.publishedAt).toBeNull();

      const submitted = await request(server)
        .patch(`/articles/${created.id}/submit`)
        .set('Authorization', `Bearer ${authorAToken}`)
        .expect(200);
      expect(submitted.body).toMatchObject({
        id: created.id,
        status: ArticleStatus.PENDING_REVIEW,
        publishedAt: null,
      });

      const published = await request(server)
        .patch(`/articles/${created.id}/publish`)
        .set('Authorization', `Bearer ${editorToken}`)
        .expect(200);
      const publishedBody = published.body as ArticleAdminBody;
      expect(publishedBody).toMatchObject({
        id: created.id,
        status: ArticleStatus.PUBLISHED,
        authorId: authorIdA,
      });
      expect(publishedBody.publishedAt).toBeDefined();
      expect(publishedBody.publishedAt).not.toBeNull();

      const detail = await request(server)
        .get(`/articles/${created.slug}`)
        .query({ locale: 'en' })
        .expect(200);
      const detailBody = detail.body as ArticleDetailBody;
      expect(detailBody).toMatchObject({
        slug: created.slug,
        status: ArticleStatus.PUBLISHED,
        title: 'Beach Guide',
        isFallbackLocale: false,
      });
      expect(detailBody.publishedAt).toBe(publishedBody.publishedAt);
    });

    it('409s when an editor tries to publish a fresh DRAFT', async () => {
      const created = await createDraft(authorAToken, [
        { locale: Locale.EN, title: 'Not Ready', content: 'draft body' },
      ]);
      expect(created.status).toBe(ArticleStatus.DRAFT);

      const res = await request(server)
        .patch(`/articles/${created.id}/publish`)
        .set('Authorization', `Bearer ${editorToken}`)
        .expect(409);
      expect((res.body as { message: string }).message).toContain(
        'Cannot publish an article in DRAFT status',
      );
    });

    it('runs the submit → reject flow, returns REJECTED, and hides it publicly', async () => {
      const created = await createDraft(authorAToken, [
        { locale: Locale.EN, title: 'Needs Work', content: 'rough draft' },
      ]);

      await request(server)
        .patch(`/articles/${created.id}/submit`)
        .set('Authorization', `Bearer ${authorAToken}`)
        .expect(200);

      const rejected = await request(server)
        .patch(`/articles/${created.id}/reject`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ reason: 'Needs citations' })
        .expect(200);
      expect(rejected.body).toMatchObject({
        id: created.id,
        status: ArticleStatus.REJECTED,
        authorId: authorIdA,
      });

      // A rejected article must never surface on the public feed/detail.
      await request(server).get(`/articles/${created.slug}`).expect(404);
      const feed = await request(server).get('/articles').expect(200);
      expect((feed.body as ArticleListBody).data).toHaveLength(0);
    });

    it('409s when an editor rejects an article that is not in review', async () => {
      const created = await createDraft(authorAToken, [
        { locale: Locale.EN, title: 'Fresh Draft', content: 'body' },
      ]);

      const res = await request(server)
        .patch(`/articles/${created.id}/reject`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ reason: 'Nope' })
        .expect(409);
      expect((res.body as { message: string }).message).toContain(
        'Cannot reject an article in DRAFT status',
      );
    });
  });

  describe('ownership (OwnerOrRolesGuard)', () => {
    it('blocks a non-owner author, admits the owner and any editor', async () => {
      const created = await createDraft(authorAToken, [
        { locale: Locale.EN, title: 'Solo', content: 'mine' },
      ]);

      // Author B is neither the owner nor in the EDITOR+ bypass list → 403.
      await request(server)
        .patch(`/articles/${created.id}`)
        .set('Authorization', `Bearer ${authorBToken}`)
        .send({
          translations: [
            { locale: Locale.EN, title: 'Hijacked', content: 'not yours' },
          ],
        })
        .expect(403);

      // The owning author can edit their own draft → 200.
      const own = await request(server)
        .patch(`/articles/${created.id}`)
        .set('Authorization', `Bearer ${authorAToken}`)
        .send({
          translations: [
            { locale: Locale.EN, title: 'Solo v2', content: 'updated' },
          ],
        })
        .expect(200);
      const ownBody = own.body as ArticleAdminBody;
      expect(ownBody.translations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            locale: Locale.EN,
            title: 'Solo v2',
            content: 'updated',
          }),
        ]),
      );

      // EDITOR bypasses ownership entirely and can edit someone else's draft.
      const edited = await request(server)
        .patch(`/articles/${created.id}`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({
          translations: [
            { locale: Locale.AR, title: 'منفرد', content: 'نسخة عربية' },
          ],
        })
        .expect(200);
      const editedBody = edited.body as ArticleAdminBody;
      expect(editedBody).toMatchObject({
        id: created.id,
        status: ArticleStatus.DRAFT,
        authorId: authorIdA,
      });
      expect(editedBody.translations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            locale: Locale.AR,
            title: 'منفرد',
            content: 'نسخة عربية',
          }),
        ]),
      );
    });
  });

  describe('public feed visibility', () => {
    it('never returns DRAFT or PENDING_REVIEW items, even with no filters', async () => {
      prisma.seedArticle({
        slug: 'published-post',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-01T10:00:00.000Z'),
        translations: [
          { locale: Locale.EN, title: 'Published', content: 'live' },
        ],
      });
      prisma.seedArticle({
        slug: 'draft-post',
        authorId: authorIdA,
        status: ArticleStatus.DRAFT,
        translations: [
          { locale: Locale.EN, title: 'Draft', content: 'hidden' },
        ],
      });
      prisma.seedArticle({
        slug: 'pending-post',
        authorId: authorIdA,
        status: ArticleStatus.PENDING_REVIEW,
        translations: [
          { locale: Locale.EN, title: 'Pending', content: 'in review' },
        ],
      });

      const res = await request(server).get('/articles').expect(200);
      const body = res.body as ArticleListBody;

      expect(body.data.map((item) => item.slug)).toEqual(['published-post']);
      for (const item of body.data) {
        expect(item.status).not.toBe(ArticleStatus.DRAFT);
        expect(item.status).not.toBe(ArticleStatus.PENDING_REVIEW);
      }
    });
  });

  describe('public cover image', () => {
    it('resolves the cover media into ArticleFlatView and ArticleDetailView', async () => {
      const coverMediaId = genId();
      const coverUrl = 'https://cdn.example.com/covers/hero.webp';
      prisma.seedMedia({
        id: coverMediaId,
        url: coverUrl,
        storageKey: 'covers/hero.webp',
        mimeType: 'image/webp',
        alt: 'Damietta Corniche',
        uploadedById: authorIdA,
      });
      prisma.seedArticle({
        slug: 'cover-feature',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        coverImageId: coverMediaId,
        publishedAt: new Date('2026-08-06T10:00:00.000Z'),
        translations: [
          { locale: Locale.EN, title: 'Cover Feature', content: 'body' },
        ],
      });

      const expectedCover: CoverBody = {
        id: coverMediaId,
        url: coverUrl,
        alt: 'Damietta Corniche',
      };

      // The public feed carries the resolved cover on each flat item.
      const feed = await request(server).get('/articles').expect(200);
      const item = (feed.body as ArticleListBody).data.find(
        (a) => a.slug === 'cover-feature',
      );
      expect(item).toBeDefined();
      expect(item!.cover).toEqual(expectedCover);

      // The public detail view carries it too — as `cover`, never a raw ID.
      const detail = await request(server)
        .get('/articles/cover-feature')
        .expect(200);
      expect(detail.body.cover).toEqual(expectedCover);
      expect(detail.body.coverImageId).toBeUndefined();

      // The admin view (locale=all) keeps coverImageId AND adds `cover`.
      const admin = await request(server)
        .get('/articles/cover-feature')
        .query({ locale: 'all' })
        .expect(200);
      expect((admin.body as ArticleAdminBody).coverImageId).toBe(coverMediaId);
      expect((admin.body as ArticleAdminBody).cover).toEqual(expectedCover);
    });

    it('returns cover: null for an article without a cover', async () => {
      prisma.seedArticle({
        slug: 'no-cover',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-07T10:00:00.000Z'),
        translations: [
          { locale: Locale.EN, title: 'Bare', content: 'no cover' },
        ],
      });

      const feed = await request(server).get('/articles').expect(200);
      const item = (feed.body as ArticleListBody).data.find(
        (a) => a.slug === 'no-cover',
      );
      expect(item).toBeDefined();
      expect(item!.cover).toBeNull();

      const detail = await request(server)
        .get('/articles/no-cover')
        .expect(200);
      expect(detail.body.cover).toBeNull();
    });
  });

  describe('locale resolution', () => {
    it('falls back to the EN translation with isFallbackLocale: true', async () => {
      prisma.seedArticle({
        slug: 'en-only',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-02T10:00:00.000Z'),
        translations: [
          { locale: Locale.EN, title: 'English Only', content: 'body text' },
        ],
      });

      const res = await request(server)
        .get('/articles/en-only')
        .query({ locale: 'ar' })
        .expect(200);

      expect(res.body).toMatchObject({
        slug: 'en-only',
        title: 'English Only',
        isFallbackLocale: true,
      });
    });

    it('scopes search to the requested locale', async () => {
      prisma.seedArticle({
        slug: 'seef-beach',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-03T10:00:00.000Z'),
        translations: [
          {
            locale: Locale.AR,
            title: 'شاطئ السيف',
            content: 'من أفضل الشواطئ في البحرين',
          },
          {
            locale: Locale.EN,
            title: 'Seef Beach',
            content: 'A great beach in Bahrain',
          },
        ],
      });

      // The term appears ONLY in the AR translation.
      const arOnlyTerm = 'السيف';

      const en = await request(server)
        .get('/articles')
        .query({ locale: 'en', search: arOnlyTerm })
        .expect(200);
      const enBody = en.body as ArticleListBody;
      expect(enBody.data).toHaveLength(0);
      expect(enBody.meta.total).toBe(0);

      const ar = await request(server)
        .get('/articles')
        .query({ locale: 'ar', search: arOnlyTerm })
        .expect(200);
      const arBody = ar.body as ArticleListBody;
      expect(arBody.data.map((item) => item.slug)).toEqual(['seef-beach']);
      expect(arBody.meta.total).toBe(1);
    });

    it('returns the exact translation per ?locale= when both exist', async () => {
      prisma.seedArticle({
        slug: 'bilingual',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-05T10:00:00.000Z'),
        translations: [
          {
            locale: Locale.AR,
            title: 'المنامة ليلاً',
            content: 'جولة في المدينة',
          },
          { locale: Locale.EN, title: 'Manama at Night', content: 'City tour' },
        ],
      });

      const ar = await request(server)
        .get('/articles/bilingual')
        .query({ locale: 'ar' })
        .expect(200);
      expect(ar.body).toMatchObject({
        title: 'المنامة ليلاً',
        content: 'جولة في المدينة',
        isFallbackLocale: false,
      });

      const en = await request(server)
        .get('/articles/bilingual')
        .query({ locale: 'en' })
        .expect(200);
      expect(en.body).toMatchObject({
        title: 'Manama at Night',
        content: 'City tour',
        isFallbackLocale: false,
      });
    });

    it('honors the Accept-Language header, falling back to the default locale', async () => {
      prisma.seedArticle({
        slug: 'header-test',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-06T10:00:00.000Z'),
        translations: [
          { locale: Locale.AR, title: 'الرئيسية', content: 'محتوى عربي' },
          { locale: Locale.EN, title: 'The Homepage', content: 'English body' },
        ],
      });

      // No ?locale= and no header → configured default (AR).
      const dflt = await request(server)
        .get('/articles/header-test')
        .expect(200);
      expect(dflt.body).toMatchObject({
        title: 'الرئيسية',
        isFallbackLocale: false,
      });

      // ?locale= always beats the header.
      const queryWins = await request(server)
        .get('/articles/header-test')
        .set('Accept-Language', 'en-US,en;q=0.9')
        .query({ locale: 'ar' })
        .expect(200);
      expect(queryWins.body).toMatchObject({ title: 'الرئيسية' });

      // No ?locale= but an English Accept-Language header → EN.
      const fromHeader = await request(server)
        .get('/articles/header-test')
        .set('Accept-Language', 'en-US,en;q=0.9')
        .expect(200);
      expect(fromHeader.body).toMatchObject({
        title: 'The Homepage',
        isFallbackLocale: false,
      });
    });

    it('rejects an explicit invalid locale with 400 instead of falling back', async () => {
      prisma.seedArticle({
        slug: 'some-article',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-07T10:00:00.000Z'),
        translations: [{ locale: Locale.EN, title: 'Any', content: 'body' }],
      });

      await request(server)
        .get('/articles/some-article')
        .query({ locale: 'fr' })
        .expect(400);
    });

    it('serves the admin view for ?locale=all', async () => {
      prisma.seedArticle({
        slug: 'full-post',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-08T10:00:00.000Z'),
        translations: [
          { locale: Locale.AR, title: 'خبر كامل', content: 'نص عربي' },
          { locale: Locale.EN, title: 'Full Post', content: 'English text' },
        ],
      });

      const res = await request(server)
        .get('/articles/full-post')
        .query({ locale: 'all' })
        .expect(200);
      const body = res.body as ArticleAdminBody;
      expect(body).toMatchObject({
        slug: 'full-post',
        status: ArticleStatus.PUBLISHED,
        authorId: authorIdA,
        isComplete: true,
        tagIds: [],
      });
      expect(body.translations.map((t) => t.locale)).toEqual([
        Locale.AR,
        Locale.EN,
      ]);
    });
  });

  describe('view counting', () => {
    it('increments viewCount on detail reads and still 200s when the write fails', async () => {
      const id = genId();
      prisma.seedArticle({
        id,
        slug: 'popular',
        authorId: authorIdA,
        status: ArticleStatus.PUBLISHED,
        publishedAt: new Date('2026-08-04T10:00:00.000Z'),
        viewCount: 0,
        translations: [
          { locale: Locale.EN, title: 'Popular', content: 'body' },
        ],
      });

      // First read: the response is snapshotted before the async increment.
      const first = await request(server).get('/articles/popular').expect(200);
      expect((first.body as ArticleDetailBody).viewCount).toBe(0);

      // Second read: the previous increment has persisted.
      const second = await request(server).get('/articles/popular').expect(200);
      expect((second.body as ArticleDetailBody).viewCount).toBe(1);

      // Simulate the fire-and-forget view-count write failing: the read must
      // still 200 and the persisted counter must not change.
      const rowBefore = (prisma.articles.get(id) as { viewCount: number })
        .viewCount;
      prisma.failViewCountIncrement = true;
      const failing = await request(server)
        .get('/articles/popular')
        .expect(200);
      expect(failing.body).toMatchObject({
        slug: 'popular',
        status: 'PUBLISHED',
      });
      expect((failing.body as ArticleDetailBody).viewCount).toBe(rowBefore);
      expect((prisma.articles.get(id) as { viewCount: number }).viewCount).toBe(
        rowBefore,
      );
    });
  });
});
