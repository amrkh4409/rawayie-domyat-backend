// test/notifications.e2e-spec.ts
//
// M6 notifications end-to-end suite: event-driven notifications from comments
// and articles, plus CRUD operations (list, read, readAll, unreadCount).

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import type { Server } from 'node:http';
import request from 'supertest';
import {
  ArticleStatus,
  CommentStatus,
  Locale,
  NotificationType,
  Role,
} from '../generated/prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { InMemoryPrisma, genId } from './in-memory-prisma';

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

function accessTokenFor(sub: string, email: string, role: Role): string {
  return sign({ sub, email, role, tokenType: 'access' }, ACCESS_SECRET, {
    expiresIn: '15m',
  });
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

describe('M6 notifications (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;

  const articleAuthorId = genId();
  const commentAuthorId = genId();
  const parentAuthorId = genId();
  const editorId = genId();

  const articleAuthorToken = accessTokenFor(
    articleAuthorId,
    'author@example.com',
    Role.AUTHOR,
  );
  const commentAuthorToken = accessTokenFor(
    commentAuthorId,
    'commenter@example.com',
    Role.USER,
  );
  const parentAuthorToken = accessTokenFor(
    parentAuthorId,
    'parent@example.com',
    Role.USER,
  );
  const editorToken = accessTokenFor(
    editorId,
    'editor@example.com',
    Role.EDITOR,
  );

  const articleId = genId();

  beforeAll(async () => {
    prisma = new InMemoryPrisma();
    const result = await createApp(prisma);
    app = result.app;
    server = result.server;
  });

  beforeEach(() => {
    prisma.reset();
    prisma.seedUser({
      id: articleAuthorId,
      email: 'author@example.com',
      name: 'Author',
      role: Role.AUTHOR,
    });
    prisma.seedUser({
      id: commentAuthorId,
      email: 'commenter@example.com',
      name: 'Commenter',
      role: Role.USER,
    });
    prisma.seedUser({
      id: parentAuthorId,
      email: 'parent@example.com',
      name: 'Parent',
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
      authorId: articleAuthorId,
      status: ArticleStatus.PUBLISHED,
      publishedAt: new Date('2026-08-01T10:00:00.000Z'),
      translations: [
        { locale: Locale.EN, title: 'Test Article', content: 'Body' },
      ],
    });
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('rejects unauthenticated notification requests with 401', async () => {
    await request(server).get('/notifications').expect(401);
  });

  it('lists notifications for a user (empty initially)', async () => {
    const res = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.data).toEqual([]);
    expect(res.body.meta.unreadCount).toBe(0);
  });

  it('seeds and lists notifications directly', async () => {
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
    });
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.COMMENT_REPLY,
      payload: { commentId: genId(), articleId },
    });

    const res = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta.total).toBe(2);
    expect(res.body.meta.unreadCount).toBe(2);
  });

  it('filters notifications by type', async () => {
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
    });
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.COMMENT_REPLY,
      payload: { commentId: genId(), articleId },
    });

    const res = await request(server)
      .get('/notifications?type=ARTICLE_PUBLISHED')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].type).toBe(NotificationType.ARTICLE_PUBLISHED);
  });

  it('filters notifications by isRead status', async () => {
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
      isRead: true,
    });
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.COMMENT_REPLY,
      payload: { commentId: genId(), articleId },
      isRead: false,
    });

    const res = await request(server)
      .get('/notifications?isRead=false')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].isRead).toBe(false);
  });

  it('returns unread count', async () => {
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
      isRead: true,
    });
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.COMMENT_REPLY,
      payload: { commentId: genId(), articleId },
      isRead: false,
    });

    const res = await request(server)
      .get('/notifications/unread-count')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.count).toBe(1);
  });

  it('marks a single notification as read', async () => {
    const notif = prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
    });

    const res = await request(server)
      .patch(`/notifications/${notif.id}/read`)
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.isRead).toBe(true);
  });

  it('marks all notifications as read', async () => {
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
    });
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.COMMENT_REPLY,
      payload: { commentId: genId(), articleId },
    });

    const res = await request(server)
      .patch('/notifications/read-all')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.count).toBe(2);

    const countRes = await request(server)
      .get('/notifications/unread-count')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);
    expect(countRes.body.count).toBe(0);
  });

  it('does not show other users notifications', async () => {
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
    });

    const res = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${commentAuthorToken}`)
      .expect(200);

    expect(res.body.data).toHaveLength(0);
  });

  it('fires comment.approved event when an editor approves a USER comment', async () => {
    const commentId = genId();
    prisma.seedComment({
      id: commentId,
      content: 'Needs approval',
      authorId: commentAuthorId,
      articleId,
      status: CommentStatus.PENDING,
    });

    await request(server)
      .patch(`/comments/${commentId}/approve`)
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);

    // The article author should receive a COMMENT_MODERATED notification.
    const res = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    const notif = res.body.data.find(
      (n: { type: string }) => n.type === NotificationType.COMMENT_MODERATED,
    );
    expect(notif).toBeDefined();
    expect(notif.payload.commentId).toBe(commentId);
    expect(notif.payload.articleId).toBe(articleId);
  });

  it('fires comment.reply event when an EDITOR replies to a USERs comment (auto-approved)', async () => {
    const parentId = genId();
    prisma.seedComment({
      id: parentId,
      content: 'Parent comment',
      authorId: parentAuthorId,
      articleId,
      status: CommentStatus.APPROVED,
    });

    // EDITOR replies — auto-approved, so comment.reply event fires immediately.
    await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ content: 'Editor reply', parentId })
      .expect(201);

    // The parent author should receive a COMMENT_REPLY notification.
    const res = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${parentAuthorToken}`)
      .expect(200);

    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    const notif = res.body.data.find(
      (n: { type: string }) => n.type === NotificationType.COMMENT_REPLY,
    );
    expect(notif).toBeDefined();
    expect(notif.payload.articleId).toBe(articleId);
  });

  it('does not self-notify when replying to own comment', async () => {
    const parentId = genId();
    prisma.seedComment({
      id: parentId,
      content: 'My own comment',
      authorId: commentAuthorId,
      articleId,
      status: CommentStatus.APPROVED,
    });

    await request(server)
      .post(`/articles/${articleId}/comments`)
      .set('Authorization', `Bearer ${commentAuthorToken}`)
      .send({ content: 'Replying to myself', parentId })
      .expect(201);

    // The commenter should NOT receive a reply notification for their own reply.
    const res = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${commentAuthorToken}`)
      .expect(200);

    const replyNotifs = res.body.data.filter(
      (n: { type: string }) => n.type === NotificationType.COMMENT_REPLY,
    );
    expect(replyNotifs).toHaveLength(0);
  });

  it('publishes an article and creates an ARTICLE_PUBLISHED notification for the author', async () => {
    const draftId = genId();
    prisma.seedArticle({
      id: draftId,
      slug: 'draft-to-publish',
      authorId: articleAuthorId,
      status: ArticleStatus.DRAFT,
      translations: [
        { locale: Locale.EN, title: 'Draft to Publish', content: 'Body' },
      ],
    });

    // Author submits their draft for review.
    await request(server)
      .patch(`/articles/${draftId}/submit`)
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    // Editor publishes.
    await request(server)
      .patch(`/articles/${draftId}/publish`)
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);

    // The article author should receive an ARTICLE_PUBLISHED notification.
    const res = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);

    const notif = res.body.data.find(
      (n: { type: string }) => n.type === NotificationType.ARTICLE_PUBLISHED,
    );
    expect(notif).toBeDefined();
    expect(notif.payload.articleId).toBe(draftId);
    expect(notif.payload.slug).toBe('draft-to-publish');
  });

  it('approves a reply and notifies both the article author AND the parent comment author', async () => {
    // Seed a top-level comment from the parent author.
    const parentId = genId();
    prisma.seedComment({
      id: parentId,
      content: 'Top-level comment',
      authorId: parentAuthorId,
      articleId,
      status: CommentStatus.APPROVED,
    });

    // Seed a PENDING reply to that comment from the comment author.
    const replyId = genId();
    prisma.seedComment({
      id: replyId,
      content: 'Pending reply',
      authorId: commentAuthorId,
      articleId,
      parentId,
      status: CommentStatus.PENDING,
    });

    // Editor approves the reply.
    await request(server)
      .patch(`/comments/${replyId}/approve`)
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);

    // Article author should get COMMENT_MODERATED.
    const authorRes = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);
    const modNotif = authorRes.body.data.find(
      (n: { type: string }) => n.type === NotificationType.COMMENT_MODERATED,
    );
    expect(modNotif).toBeDefined();
    expect(modNotif.payload.commentId).toBe(replyId);

    // Parent comment author should get COMMENT_REPLY.
    const parentRes = await request(server)
      .get('/notifications')
      .set('Authorization', `Bearer ${parentAuthorToken}`)
      .expect(200);
    const replyNotif = parentRes.body.data.find(
      (n: { type: string }) => n.type === NotificationType.COMMENT_REPLY,
    );
    expect(replyNotif).toBeDefined();
    expect(replyNotif.payload.commentId).toBe(replyId);
    expect(replyNotif.payload.parentCommentId).toBe(parentId);
  });

  it('blocks marking someone elses notification as read (403)', async () => {
    const notif = prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
    });

    await request(server)
      .patch(`/notifications/${notif.id}/read`)
      .set('Authorization', `Bearer ${commentAuthorToken}`)
      .expect(403);
  });

  it('mark-all-read is idempotent — second call is a harmless no-op', async () => {
    prisma.seedNotification({
      userId: articleAuthorId,
      type: NotificationType.ARTICLE_PUBLISHED,
      payload: { articleId },
    });

    const res1 = await request(server)
      .patch('/notifications/read-all')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);
    expect(res1.body.count).toBe(1);

    const res2 = await request(server)
      .patch('/notifications/read-all')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);
    expect(res2.body.count).toBe(0);

    const countRes = await request(server)
      .get('/notifications/unread-count')
      .set('Authorization', `Bearer ${articleAuthorToken}`)
      .expect(200);
    expect(countRes.body.count).toBe(0);
  });
});
