// test/dashboard.e2e-spec.ts
//
// M7 end-to-end suite: dashboard & audit-log. The real guard pipeline
// runs (JwtAuthGuard → RolesGuard → CsrfGuard), only the database is
// swapped to InMemoryPrisma.
//
// Scenarios:
//   1. Publish article as Editor → AuditLog row with action, actorId, entityId
//   2. Change role as Admin → AuditLog row with metadata { from, to }
//   3. GET /dashboard/audit-log as Admin → 403; as SuperAdmin → 200
//   4. GET /dashboard/overview as Author → 403; as Editor → 200, counts match
//   5. GET /dashboard/users/stats as Editor → 403; as Admin → 200
//   6. Filter audit-log?entityType=Article → only article rows returned
//   7. Mock AuditLogService.record to throw → original request still succeeds
//   8. Top articles sorted by viewCount vs bookmarks return different orderings
//
// Run: npm run test:e2e

import { CanActivate, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ThrottlerStorage,
  type ThrottlerStorageService,
} from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import type { Server } from 'node:http';
import request from 'supertest';
import {
  ArticleStatus,
  CommentStatus,
  Locale,
  Role,
} from '../generated/prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuditLogService } from '../src/audit-log/audit-log.service';
import { InMemoryPrisma, genId } from './in-memory-prisma';

// ── Env for this process only — ConfigModule reads these at compile time. ──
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

// ── Helpers ────────────────────────────────────────────────────────────────

function accessTokenFor(sub: string, email: string, role: Role): string {
  return sign({ sub, email, role, tokenType: 'access' }, ACCESS_SECRET, {
    expiresIn: '15m',
  });
}

/** No-op throttler storage that always reports zero hits. */
class NoOpThrottlerStorage {
  increment(): Promise<{
    totalHits: number;
    timeToExpire: number;
    isBlocked: boolean;
    timeToBlockExpire: number;
  }> {
    return Promise.resolve({
      totalHits: 0,
      timeToExpire: Date.now() + 60_000,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  }
}

async function createApp(
  prisma: InMemoryPrisma,
): Promise<{ app: INestApplication; server: Server }> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PrismaService)
    .useValue(prisma)
    .overrideProvider(ThrottlerStorage)
    .useValue(new NoOpThrottlerStorage())
    .compile();

  const app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const server = app.getHttpServer() as Server;
  await app.init();
  return { app, server };
}

// ── The suite ──────────────────────────────────────────────────────────────

describe('M7 dashboard & audit-log (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;

  const authorId = genId();
  const editorId = genId();
  const adminId = genId();
  const superAdminId = genId();

  const authorToken = accessTokenFor(
    authorId,
    'author@example.com',
    Role.AUTHOR,
  );
  const editorToken = accessTokenFor(
    editorId,
    'editor@example.com',
    Role.EDITOR,
  );
  const adminToken = accessTokenFor(adminId, 'admin@example.com', Role.ADMIN);
  const superAdminToken = accessTokenFor(
    superAdminId,
    'super-admin@example.com',
    Role.SUPER_ADMIN,
  );

  beforeAll(async () => {
    prisma = new InMemoryPrisma();
    const result = await createApp(prisma);
    app = result.app;
    server = result.server;
  });

  beforeEach(() => {
    prisma.reset();
    prisma.seedUser({
      id: authorId,
      email: 'author@example.com',
      name: 'Author',
      role: Role.AUTHOR,
    });
    prisma.seedUser({
      id: editorId,
      email: 'editor@example.com',
      name: 'Editor',
      role: Role.EDITOR,
    });
    prisma.seedUser({
      id: adminId,
      email: 'admin@example.com',
      name: 'Admin',
      role: Role.ADMIN,
    });
    prisma.seedUser({
      id: superAdminId,
      email: 'super-admin@example.com',
      name: 'Super Admin',
      role: Role.SUPER_ADMIN,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  /** Create a DRAFT article via the API. */
  async function createDraft(
    token: string,
    title: string,
  ): Promise<{ id: string; slug: string }> {
    const res = await request(server)
      .post('/articles')
      .set('Authorization', `Bearer ${token}`)
      .send({
        translations: [{ locale: Locale.EN, title, content: `${title} body` }],
      })
      .expect(201);
    return { id: res.body.id, slug: res.body.slug };
  }

  // ── 1. Publish → audit log row ────────────────────────────────────────

  it('publish creates an AuditLog row with action/actorId/entityId', async () => {
    const { id } = await createDraft(authorToken, 'Audit Publish');
    await request(server)
      .patch(`/articles/${id}/submit`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    await request(server)
      .patch(`/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);

    const publishLog = prisma.auditLogs.find(
      (l) => l.action === 'article.published' && l.entityId === id,
    );
    expect(publishLog).toBeDefined();
    expect(publishLog!.actorId).toBe(editorId);
    expect(publishLog!.entityType).toBe('Article');
  });

  // ── 2. Change role → audit log row with metadata ──────────────────────

  it('change role creates an AuditLog row with metadata { from, to }', async () => {
    await request(server)
      .patch(`/users/${authorId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: Role.EDITOR })
      .expect(200);

    const roleLog = prisma.auditLogs.find(
      (l) => l.action === 'user_role_changed' && l.entityId === authorId,
    );
    expect(roleLog).toBeDefined();
    expect(roleLog!.actorId).toBe(adminId);
    expect(roleLog!.metadata).toMatchObject({
      from: Role.AUTHOR,
      to: Role.EDITOR,
    });
  });

  // ── 3. GET /dashboard/audit-log RBAC ──────────────────────────────────

  it('GET /dashboard/audit-log: Admin → 403, SuperAdmin → 200', async () => {
    await request(server)
      .get('/dashboard/audit-log')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    const res = await request(server)
      .get('/dashboard/audit-log')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
  });

  // ── 4. GET /dashboard/overview RBAC + counts ──────────────────────────

  it('GET /dashboard/overview: Author → 403, Editor → 200 with correct counts', async () => {
    await request(server)
      .get('/dashboard/overview')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(403);

    // Seed some fixtures so the counts aren't all zero
    prisma.seedArticle({
      slug: 'draft-one',
      authorId,
      status: ArticleStatus.DRAFT,
      translations: [
        { locale: Locale.EN, title: 'Draft One', content: 'body' },
      ],
    });
    const pubId = genId();
    prisma.seedArticle({
      id: pubId,
      slug: 'pub-one',
      authorId,
      status: ArticleStatus.PUBLISHED,
      viewCount: 42,
      translations: [
        { locale: Locale.EN, title: 'Published One', content: 'body' },
      ],
    });
    prisma.seedComment({
      content: 'pending comment',
      authorId,
      articleId: pubId,
      status: CommentStatus.PENDING,
    });

    const res = await request(server)
      .get('/dashboard/overview')
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);

    const body = res.body as {
      articlesByStatus: Array<{ status: string; _count: number }>;
      pendingComments: number;
      totalUsers: number;
    };

    expect(body.totalUsers).toBe(4);
    expect(body.pendingComments).toBe(1);

    const draftCount = body.articlesByStatus.find((s) => s.status === 'DRAFT');
    const pubCount = body.articlesByStatus.find(
      (s) => s.status === 'PUBLISHED',
    );
    expect(draftCount?._count).toBeGreaterThanOrEqual(1);
    expect(pubCount?._count).toBeGreaterThanOrEqual(1);
  });

  // ── 5. GET /dashboard/users/stats RBAC ────────────────────────────────

  it('GET /dashboard/users/stats: Editor → 403, Admin → 200', async () => {
    await request(server)
      .get('/dashboard/users/stats')
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(403);

    const res = await request(server)
      .get('/dashboard/users/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const body = res.body as {
      registrations: Array<{ day: string; count: number }>;
      activeAuthors: number;
    };
    expect(Array.isArray(body.registrations)).toBe(true);
    expect(typeof body.activeAuthors).toBe('number');
    expect(body.activeAuthors).toBeGreaterThanOrEqual(4);
  });

  // ── 6. Filter audit-log by entityType ─────────────────────────────────

  it('GET /dashboard/audit-log?entityType=Article returns only article rows', async () => {
    prisma.auditLog.create({
      data: {
        actorId: editorId,
        action: 'article.published',
        entityType: 'Article',
        entityId: 'art-1',
      },
    });
    prisma.auditLog.create({
      data: {
        actorId: adminId,
        action: 'user_role_changed',
        entityType: 'user',
        entityId: authorId,
      },
    });

    const res = await request(server)
      .get('/dashboard/audit-log')
      .query({ entityType: 'Article' })
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    expect(res.body.length).toBeGreaterThanOrEqual(1);
    for (const entry of res.body) {
      expect(entry.entityType).toBe('Article');
    }
  });

  // ── 7. Audit write failure → original request still succeeds ──────────

  it('audit write failure does not cascade to the original request', async () => {
    const auditLogService = app.get(AuditLogService);
    jest
      .spyOn(auditLogService, 'record')
      .mockRejectedValue(new Error('simulated audit write failure'));

    const { id } = await createDraft(authorToken, 'Resilience Test');
    await request(server)
      .patch(`/articles/${id}/submit`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);

    // Publish should succeed even though the audit write will fail
    await request(server)
      .patch(`/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);
  });

  // ── 8. Top articles: sortBy=views vs sortBy=bookmarks ────────────────

  it('top articles sorted by viewCount vs bookmarks return different orderings', async () => {
    const artA = genId(); // high views, few bookmarks
    const artB = genId(); // medium views, many bookmarks
    const artC = genId(); // low views, medium bookmarks

    prisma.seedArticle({
      id: artA,
      slug: 'high-views',
      authorId,
      status: ArticleStatus.PUBLISHED,
      viewCount: 100,
      translations: [
        { locale: Locale.EN, title: 'High Views', content: 'body' },
      ],
    });
    prisma.seedArticle({
      id: artB,
      slug: 'high-bookmarks',
      authorId,
      status: ArticleStatus.PUBLISHED,
      viewCount: 50,
      translations: [
        { locale: Locale.EN, title: 'High Bookmarks', content: 'body' },
      ],
    });
    prisma.seedArticle({
      id: artC,
      slug: 'balanced',
      authorId,
      status: ArticleStatus.PUBLISHED,
      viewCount: 25,
      translations: [{ locale: Locale.EN, title: 'Balanced', content: 'body' }],
    });

    // artB has 3 bookmarks, artC has 2, artA has 1
    prisma.seedBookmark({ userId: adminId, articleId: artA });
    prisma.seedBookmark({ userId: adminId, articleId: artB });
    prisma.seedBookmark({ userId: editorId, articleId: artB });
    prisma.seedBookmark({ userId: superAdminId, articleId: artB });
    prisma.seedBookmark({ userId: adminId, articleId: artC });
    prisma.seedBookmark({ userId: editorId, articleId: artC });

    const viewsRes = await request(server)
      .get('/dashboard/articles/top')
      .query({ sortBy: 'views' })
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);

    expect(viewsRes.body).toHaveLength(3);
    expect(viewsRes.body[0].id).toBe(artA);
    expect(viewsRes.body[1].id).toBe(artB);
    expect(viewsRes.body[2].id).toBe(artC);

    const bookmarksRes = await request(server)
      .get('/dashboard/articles/top')
      .query({ sortBy: 'bookmarks' })
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);

    expect(bookmarksRes.body).toHaveLength(3);
    expect(bookmarksRes.body[0].id).toBe(artB);
    expect(bookmarksRes.body[1].id).toBe(artC);
    expect(bookmarksRes.body[2].id).toBe(artA);
  });
});
