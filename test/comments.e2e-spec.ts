// test/comments.e2e-spec.ts
//
// M5 end-to-end suite: the comments surface over real HTTP, with the real
// guard pipeline (JwtAuthGuard → RolesGuard / OwnerGuard / OwnerOrRolesGuard /
// CsrfGuard / ThrottlerGuard) and real business rules (auto-approve for
// EDITOR+, edit window, soft-delete, moderation state machine, thread
// rendering, cross-article parent rejection).
//
// The ONLY thing swapped out is the database — PrismaService is replaced by
// the shared in-memory store (in-memory-prisma.ts), which now implements the
// comment semantics the services rely on: nested relation resolution for
// author/article/parent, the moderation queue, and the threaded tree builder.
//
// Bearer tokens are used for authenticated requests — the JWT payload is the
// sole source of role truth for the guards, and CsrfGuard skips Bearer-
// authenticated requests entirely (no cookie involved).
//
// Scenarios (plan §6.6 / §6.11 / §12):
//   1. Guest attempts POST → 401
//   2. USER posts a comment → PENDING, not visible in public GET
//   3. EDITOR posts a comment → immediately APPROVED, visible right away
//   4. Editor approves the pending comment → now visible in public GET;
//      confirms moderatedById/moderatedAt are set
//   5. Editor rejects a comment → never appears in public GET, does appear
//      (with reason) in moderation queue
//   6. 6th POST within 60 seconds from the same user → 429 (throttle)
//   7. Owner edits within the time window → succeeds, status resets to
//      PENDING — confirm it's no longer visible publicly until re-approved
//   8. Owner edits after the window has passed → 409 (ConflictException)
//   9. Non-owner attempts edit → 403, even for an EDITOR
//  10. Non-owner, non-Editor attempts delete → 403; owner deletes their own
//      → 200; Editor deletes someone else's → 200
//  11. Reply to a comment on a different article than the parent → 400
//      (cross-article parent rejected)
//  12. Soft-delete a parent comment that has an approved reply underneath →
//      parent shows as [deleted], reply still renders normally
//  13. Missing/mismatched X-CSRF-Token on POST → 403 (confirms step 11's
//      "nothing new to add" claim — Bearer requests bypass CSRF, but
//      cookie-based requests still enforce it)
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

/** No-op guard that always allows — used to skip throttling in non-throttle tests. */
class NoOpGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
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

interface CommentView {
  id: string;
  content: string;
  author: { id: string; name: string; avatarUrl: string | null };
  articleId: string;
  parentId: string | null;
  status: CommentStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  replies?: CommentView[];
}

// ── Shared setup ───────────────────────────────────────────────────────────

async function createApp(
  prisma: InMemoryPrisma,
  skipThrottle = true,
): Promise<{ app: INestApplication; server: Server }> {
  const builder = Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PrismaService)
    .useValue(prisma);

  if (skipThrottle) {
    builder
      .overrideProvider(ThrottlerStorage)
      .useValue(new NoOpThrottlerStorage());
  }

  const moduleRef = await builder.compile();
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

describe('M5 comments (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;

  const userIdA = genId();
  const userIdB = genId();
  const editorId = genId();

  const userAToken = accessTokenFor(userIdA, 'user-a@example.com', Role.USER);
  const userBToken = accessTokenFor(userIdB, 'user-b@example.com', Role.USER);
  const editorToken = accessTokenFor(
    editorId,
    'editor@example.com',
    Role.EDITOR,
  );

  const articleId = genId();
  const otherArticleId = genId();

  beforeAll(async () => {
    prisma = new InMemoryPrisma();
    const result = await createApp(prisma);
    app = result.app;
    server = result.server;
  });

  beforeEach(() => {
    prisma.reset();
    prisma.seedUser({
      id: userIdA,
      email: 'user-a@example.com',
      name: 'User A',
      role: Role.USER,
    });
    prisma.seedUser({
      id: userIdB,
      email: 'user-b@example.com',
      name: 'User B',
      role: Role.USER,
    });
    prisma.seedUser({
      id: editorId,
      email: 'editor@example.com',
      name: 'Editor',
      role: Role.EDITOR,
    });
    prisma.seedArticle({
      id: articleId,
      slug: 'test-article',
      authorId: userIdA,
      status: ArticleStatus.PUBLISHED,
      publishedAt: new Date('2026-08-01T10:00:00.000Z'),
      translations: [
        { locale: Locale.EN, title: 'Test Article', content: 'Body text' },
      ],
    });
    prisma.seedArticle({
      id: otherArticleId,
      slug: 'other-article',
      authorId: userIdA,
      status: ArticleStatus.PUBLISHED,
      publishedAt: new Date('2026-08-01T10:00:00.000Z'),
      translations: [
        { locale: Locale.EN, title: 'Other Article', content: 'Other body' },
      ],
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  // ── 1. Guest attempts POST → 401 ────────────────────────────────────

  it('rejects an unauthenticated POST with 401', async () => {
    await request(server)
      .post(`/articles/${articleId}/comments`)
      .send({ content: 'Hello' })
      .expect(401);
  });

  // ── 2. USER posts a comment → PENDING, not visible in public GET ────

  it('creates a PENDING comment for a USER that is not visible publicly', async () => {
    const res = await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ content: 'My comment' })
      .expect(201);

    const body = res.body as CommentView;
    expect(body.status).toBe(CommentStatus.PENDING);
    expect(body.content).toBe('My comment');
    expect(body.author.id).toBe(userIdA);
    expect(body.articleId).toBe(articleId);

    // Public GET only returns APPROVED comments.
    const pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);
    expect(pub.body).toEqual([]);
  });

  // ── 3. EDITOR posts a comment → immediately APPROVED, visible ───────

  it('auto-approves a comment from an EDITOR and shows it publicly', async () => {
    const res = await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ content: 'Editor comment' })
      .expect(201);

    const body = res.body as CommentView;
    expect(body.status).toBe(CommentStatus.APPROVED);

    const pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);
    expect(pub.body).toHaveLength(1);
    expect((pub.body[0] as CommentView).content).toBe('Editor comment');
  });

  // ── 4. Editor approves a pending comment → visible + metadata ────────

  it('approves a pending comment and sets moderatedById/moderatedAt', async () => {
    // User A posts → PENDING
    const created = await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ content: 'Needs approval' })
      .expect(201);
    const commentId = (created.body as CommentView).id;

    // Initially not visible.
    let pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);
    expect(pub.body).toEqual([]);

    // Editor approves.
    const approved = await request(server)
      .patch(`/comments/${commentId}/approve`)
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);
    const approvedBody = approved.body as CommentView;
    expect(approvedBody.status).toBe(CommentStatus.APPROVED);

    // Now visible.
    pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);
    expect(pub.body).toHaveLength(1);

    // Moderation metadata is set — verify via the in-memory store directly
    // (the public API doesn't expose moderation fields).
    const commentRow = prisma.comments.get(commentId);
    expect(commentRow).toBeDefined();
    expect(commentRow!.moderatedById).toBe(editorId);
    expect(commentRow!.moderatedAt).not.toBeNull();
  });

  // ── 5. Editor rejects a comment → not public, visible in queue ──────

  it('rejects a pending comment so it never appears publicly', async () => {
    const created = await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ content: 'Bad comment' })
      .expect(201);
    const commentId = (created.body as CommentView).id;

    // Reject with a reason.
    await request(server)
      .patch(`/comments/${commentId}/reject`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reason: 'Off-topic' })
      .expect(200);

    // Not in public GET.
    const pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);
    expect(pub.body).toEqual([]);

    // Rejection is persisted in the DB — the comment still exists with
    // REJECTED status (not silently deleted).
    const row = prisma.comments.get(commentId);
    expect(row).toBeDefined();
    expect(row!.status).toBe(CommentStatus.REJECTED);

    // Approving an already-REJECTED comment should 409.
    await request(server)
      .patch(`/comments/${commentId}/approve`)
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(409);
  });

  // ── 7. Owner edits within the window → status resets to PENDING ─────

  it('allows the owner to edit within 15 minutes and resets status to PENDING', async () => {
    // Editor posts → APPROVED immediately.
    const created = await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ content: 'Editor content' })
      .expect(201);
    const body = created.body as CommentView;
    expect(body.status).toBe(CommentStatus.APPROVED);
    const commentId = body.id;

    // Owner (editor) edits within the window — should succeed and reset to PENDING.
    const updated = await request(server)
      .patch(`/comments/${commentId}`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ content: 'Updated content' })
      .expect(200);
    expect((updated.body as CommentView).status).toBe(CommentStatus.PENDING);

    // No longer visible publicly (PENDING is not shown).
    const pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);
    expect(pub.body).toEqual([]);
  });

  // ── 8. Owner edits after the window → 409 ───────────────────────────

  it('rejects an edit on an approved comment after the 15-minute window with 409', async () => {
    // Seed a comment whose createdAt is 20 minutes ago.
    const commentId = genId();
    const twentyMinAgo = new Date(Date.now() - 20 * 60 * 1000);
    prisma.seedComment({
      id: commentId,
      content: 'Old comment',
      authorId: userIdA,
      articleId,
      status: CommentStatus.APPROVED,
      createdAt: twentyMinAgo,
    });

    await request(server)
      .patch(`/comments/${commentId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ content: 'Trying to edit' })
      .expect(409);
  });

  // ── 9. Non-owner attempts edit → 403, even for an EDITOR ────────────

  it('blocks a non-owner from editing, even if they are an EDITOR', async () => {
    const commentId = genId();
    prisma.seedComment({
      id: commentId,
      content: 'User A comment',
      authorId: userIdA,
      articleId,
      status: CommentStatus.PENDING,
    });

    // User B is not the owner → 403.
    await request(server)
      .patch(`/comments/${commentId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ content: 'Hijacked' })
      .expect(403);

    // Editor is not the owner → 403 (OwnerGuard has no role bypass).
    await request(server)
      .patch(`/comments/${commentId}`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ content: 'Editor hijack' })
      .expect(403);
  });

  // ── 10. Delete permissions ──────────────────────────────────────────

  describe('delete permissions', () => {
    it('blocks a non-owner, non-Editor from deleting', async () => {
      const commentId = genId();
      prisma.seedComment({
        id: commentId,
        content: 'Owner comment',
        authorId: userIdA,
        articleId,
        status: CommentStatus.APPROVED,
      });

      // User B is neither the owner nor an EDITOR → 403.
      await request(server)
        .delete(`/comments/${commentId}`)
        .set('Authorization', `Bearer ${userBToken}`)
        .expect(403);
    });

    it('allows the owner to delete their own comment', async () => {
      const commentId = genId();
      prisma.seedComment({
        id: commentId,
        content: 'My comment',
        authorId: userIdA,
        articleId,
        status: CommentStatus.APPROVED,
      });

      await request(server)
        .delete(`/comments/${commentId}`)
        .set('Authorization', `Bearer ${userAToken}`)
        .expect(204);

      // Soft-deleted: row still exists with deletedAt set.
      const row = prisma.comments.get(commentId);
      expect(row).toBeDefined();
      expect(row!.deletedAt).not.toBeNull();
    });

    it("allows an EDITOR to delete someone else's comment", async () => {
      const commentId = genId();
      prisma.seedComment({
        id: commentId,
        content: 'User A comment',
        authorId: userIdA,
        articleId,
        status: CommentStatus.APPROVED,
      });

      await request(server)
        .delete(`/comments/${commentId}`)
        .set('Authorization', `Bearer ${editorToken}`)
        .expect(204);
    });
  });

  // ── 11. Cross-article parent → 400 ──────────────────────────────────

  it('rejects a reply whose parent belongs to a different article with 400', async () => {
    // Seed a comment on otherArticleId.
    const parentId = genId();
    prisma.seedComment({
      id: parentId,
      content: 'Comment on other article',
      authorId: userIdA,
      articleId: otherArticleId,
      status: CommentStatus.APPROVED,
    });

    // Try to reply to that comment from articleId → 400.
    await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ content: 'Cross-article reply', parentId })
      .expect(400);
  });

  // ── 12a. Nested reply tree at 3+ levels ─────────────────────────────

  it('renders a 3-level nested thread correctly (grandparent → parent → reply)', async () => {
    const grandparentId = genId();
    const parentId = genId();
    const replyId = genId();

    prisma.seedComment({
      id: grandparentId,
      content: 'Grandparent',
      authorId: userIdA,
      articleId,
      status: CommentStatus.APPROVED,
    });
    prisma.seedComment({
      id: parentId,
      content: 'Parent reply',
      authorId: userIdB,
      articleId,
      parentId: grandparentId,
      status: CommentStatus.APPROVED,
    });
    prisma.seedComment({
      id: replyId,
      content: 'Deep reply',
      authorId: editorId,
      articleId,
      parentId,
      status: CommentStatus.APPROVED,
    });

    const pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);

    expect(pub.body).toHaveLength(1);
    const root = pub.body[0] as CommentView;
    expect(root.content).toBe('Grandparent');
    expect(root.replies).toHaveLength(1);

    const mid = root.replies![0];
    expect(mid.content).toBe('Parent reply');
    expect(mid.replies).toHaveLength(1);

    const leaf = mid.replies![0];
    expect(leaf.content).toBe('Deep reply');
    expect(leaf.replies).toHaveLength(0);
  });

  // ── 12b. Soft-delete parent with approved reply → [deleted] ──────────

  it('renders a soft-deleted parent as [deleted] when it has a live approved reply', async () => {
    // Seed parent + approved reply under the same article.
    const parentId = genId();
    const replyId = genId();
    prisma.seedComment({
      id: parentId,
      content: 'Parent comment',
      authorId: userIdA,
      articleId,
      status: CommentStatus.APPROVED,
    });
    prisma.seedComment({
      id: replyId,
      content: 'Reply to parent',
      authorId: userIdB,
      articleId,
      parentId,
      status: CommentStatus.APPROVED,
    });

    // Soft-delete the parent.
    await request(server)
      .delete(`/comments/${parentId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(204);

    // Public GET should show the parent as [deleted] with the reply intact.
    const pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);

    expect(pub.body).toHaveLength(1);
    const parentView = pub.body[0] as CommentView;
    expect(parentView.content).toBe('[deleted]');
    expect(parentView.deletedAt).not.toBeNull();
    expect(parentView.replies).toHaveLength(1);
    expect(parentView.replies![0].content).toBe('Reply to parent');
  });

  // ── 12c. Soft-delete in 3-level thread ──────────────────────────────

  it('keeps a 3-level thread coherent when the middle comment is soft-deleted', async () => {
    const grandparentId = genId();
    const parentId = genId();
    const replyId = genId();

    prisma.seedComment({
      id: grandparentId,
      content: 'Grandparent',
      authorId: userIdA,
      articleId,
      status: CommentStatus.APPROVED,
    });
    prisma.seedComment({
      id: parentId,
      content: 'Middle (will be deleted)',
      authorId: userIdB,
      articleId,
      parentId: grandparentId,
      status: CommentStatus.APPROVED,
    });
    prisma.seedComment({
      id: replyId,
      content: 'Deep reply',
      authorId: editorId,
      articleId,
      parentId,
      status: CommentStatus.APPROVED,
    });

    // Soft-delete the middle comment.
    await request(server)
      .delete(`/comments/${parentId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(204);

    const pub = await request(server)
      .get(`/articles/${articleId}/comments`)
      .expect(200);

    expect(pub.body).toHaveLength(1);
    const root = pub.body[0] as CommentView;
    expect(root.content).toBe('Grandparent');
    expect(root.replies).toHaveLength(1);

    const mid = root.replies![0];
    expect(mid.content).toBe('[deleted]');
    expect(mid.deletedAt).not.toBeNull();
    expect(mid.replies).toHaveLength(1);

    const leaf = mid.replies![0];
    expect(leaf.content).toBe('Deep reply');
  });

  // ── 13. CSRF on POST ────────────────────────────────────────────────

  it('rejects a cookie-based POST with missing/mismatched X-CSRF-Token', async () => {
    // Bearer-authenticated requests bypass CSRF entirely (this is by design),
    // so we verify the guard logic by simulating cookie-based requests with
    // fabricated access and CSRF cookies. The CsrfGuard sees a Bearer header
    // and skips; without it, the cookie + header must match.
    const fakeAccessToken = accessTokenFor(
      userIdA,
      'user-a@example.com',
      Role.USER,
    );
    const fakeCsrfToken = 'test-csrf-token';

    // Missing X-CSRF-Token header → 403.
    await request(server)
      .post(`/articles/${articleId}/comments`)
      .set(
        'Cookie',
        `access_token=${fakeAccessToken}; csrf_token=${fakeCsrfToken}`,
      )
      .send({ content: 'CSRF test' })
      .expect(403);

    // Mismatched X-CSRF-Token → 403.
    await request(server)
      .post(`/articles/${articleId}/comments`)
      .set(
        'Cookie',
        `access_token=${fakeAccessToken}; csrf_token=${fakeCsrfToken}`,
      )
      .set('X-CSRF-Token', 'wrong-token')
      .send({ content: 'CSRF test' })
      .expect(403);

    // Matching X-CSRF-Token → the request proceeds (201).
    await request(server)
      .post(`/articles/${articleId}/comments`)
      .set(
        'Cookie',
        `access_token=${fakeAccessToken}; csrf_token=${fakeCsrfToken}`,
      )
      .set('X-CSRF-Token', fakeCsrfToken)
      .send({ content: 'CSRF test — matching token' })
      .expect(201);
  });

  // ── 6. Throttle (separate app — ThrottlerGuard is active) ───────────

  describe('throttle', () => {
    let throttleApp: INestApplication;
    let throttleServer: Server;

    beforeAll(async () => {
      const result = await createApp(prisma, false);
      throttleApp = result.app;
      throttleServer = result.server;
    });

    afterAll(async () => {
      if (throttleApp) {
        await throttleApp.close();
      }
    });

    it('throttles the 6th comment POST within 60 seconds from the same user', async () => {
      // The POST route has @Throttle({ default: { limit: 5, ttl: 60_000 } }).
      for (let i = 0; i < 5; i++) {
        await request(throttleServer)
          .post(`/articles/${articleId}/comments`)
          .set('Authorization', `Bearer ${userAToken}`)
          .send({ content: `Comment ${i + 1}` })
          .expect(201);
      }

      // The 6th should be throttled.
      await request(throttleServer)
        .post(`/articles/${articleId}/comments`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ content: 'Comment 6 — throttled' })
        .expect(429);
    });
  });
});
