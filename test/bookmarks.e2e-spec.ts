// test/bookmarks.e2e-spec.ts
//
// M6 bookmarks end-to-end suite: create (with 409 on duplicate), list,
// remove — all over real HTTP with the real guard pipeline. Only the
// database is swapped to InMemoryPrisma.

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import type { Server } from 'node:http';
import request from 'supertest';
import { ArticleStatus, Locale, Role } from '../generated/prisma/client';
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

describe('M6 bookmarks (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;

  const userId = genId();
  const otherUserId = genId();
  const userToken = accessTokenFor(userId, 'user@example.com', Role.USER);
  const otherToken = accessTokenFor(
    otherUserId,
    'other@example.com',
    Role.USER,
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
      id: userId,
      email: 'user@example.com',
      name: 'User',
      role: Role.USER,
    });
    prisma.seedUser({
      id: otherUserId,
      email: 'other@example.com',
      name: 'Other',
      role: Role.USER,
    });
    prisma.seedArticle({
      id: articleId,
      slug: 'test-article',
      authorId: userId,
      status: ArticleStatus.PUBLISHED,
      publishedAt: new Date('2026-08-01T10:00:00.000Z'),
      translations: [
        { locale: Locale.EN, title: 'Test Article', content: 'Body' },
      ],
    });
    prisma.seedArticle({
      id: otherArticleId,
      slug: 'other-article',
      authorId: userId,
      status: ArticleStatus.PUBLISHED,
      publishedAt: new Date('2026-08-01T10:00:00.000Z'),
      translations: [
        { locale: Locale.EN, title: 'Other Article', content: 'Other body' },
      ],
    });
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('rejects unauthenticated bookmark requests with 401', async () => {
    await request(server).post('/bookmarks').send({ articleId }).expect(401);
  });

  it('creates a bookmark on POST', async () => {
    const res = await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId })
      .expect(201);

    expect(res.body.articleId).toBe(articleId);
    expect(res.body.article.slug).toBe('test-article');
    expect(res.body.article.title).toBe('Test Article');
  });

  it('returns 409 when bookmarking the same article twice', async () => {
    await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId })
      .expect(201);

    await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId })
      .expect(409);
  });

  it('lists user bookmarks (paginated)', async () => {
    await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId })
      .expect(201);
    await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId: otherArticleId })
      .expect(201);

    const res = await request(server)
      .get('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta.total).toBe(2);
  });

  it('does not show other users bookmarks', async () => {
    await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId })
      .expect(201);

    const res = await request(server)
      .get('/bookmarks')
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(res.body.data).toHaveLength(0);
  });

  it('removes a bookmark via DELETE /bookmarks/:id', async () => {
    const createRes = await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId })
      .expect(201);

    const bookmarkId = createRes.body.id;

    await request(server)
      .delete(`/bookmarks/${bookmarkId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
  });

  it('blocks deleting another users bookmark (403 via OwnershipGuard)', async () => {
    const createRes = await request(server)
      .post('/bookmarks')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ articleId })
      .expect(201);

    const bookmarkId = createRes.body.id;

    await request(server)
      .delete(`/bookmarks/${bookmarkId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(403);
  });
});
