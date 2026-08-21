// test/taxonomy.e2e-spec.ts
//
// M2 end-to-end suite: the taxonomy surface (categories + tags) over real
// HTTP, with the real guard pipeline and real locale resolution. The ONLY
// thing swapped out is the database — PrismaService is replaced by the shared
// in-memory store (in-memory-prisma.ts), which implements the categories/tags
// semantics the services rely on: relation includes, nested translation
// creates, per-locale upserts, P2025 on missing deletes, and SetNull behavior
// on category delete (children's parentId -> null).
//
// Scenarios (plan §6.4 / §6.5 / §6 / §6.11):
//   categories:
//   1. GET /categories?locale=ar vs ?locale=en → different names, same category
//   2. EN-only category, GET ?locale=ar → EN content + isFallbackLocale: true
//   3. GET /categories?locale=fr → 400 (explicitly invalid, not a silent fallback)
//   4. POST /categories as USER → 403; as EDITOR → 201
//   5. DELETE /categories/:id as EDITOR → 403; as ADMIN → 204 (controller uses
//      @HttpCode(NO_CONTENT), plan §6.4) and the child's parentId is nulled
//   6. PATCH /categories/:id updating only the AR translation leaves EN untouched
//   tags (mirrored minus the tree/cascade cases):
//   7-9. locale resolution + 400, as above
//  10. POST /tags as USER → 403; as AUTHOR → 201
//  11. DELETE /tags/:id as AUTHOR → 403; as EDITOR → 204
//
// Role assertions use Bearer access tokens (signed with the process's test
// JWT secret) so CsrfGuard skips them — the JWT payload is the sole source of
// role truth for RolesGuard, and JwtStrategy validates signatures only.
//
// Run: npm run test:e2e

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import type { Server } from 'node:http';
import request from 'supertest';
import { Role } from '../generated/prisma/client';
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

interface FlatCategory {
  id: string;
  slug: string;
  parentId: string | null;
  order: number;
  name: string | null;
  description: string | null;
  isFallbackLocale: boolean;
}

interface FlatTag {
  id: string;
  slug: string;
  name: string | null;
  isFallbackLocale: boolean;
}

interface CategoryListBody {
  items: FlatCategory[];
}

interface TagListBody {
  items: FlatTag[];
}

interface CategoryAdminBody {
  slug: string;
  parentId: string | null;
  isComplete: boolean;
  translations: Array<{
    locale: string;
    name: string;
    description: string | null;
  }>;
}

interface TagAdminBody {
  slug: string;
  isComplete: boolean;
  translations: Array<{ locale: string; name: string }>;
}

function categoryBySlug(items: FlatCategory[], slug: string): FlatCategory {
  const item = items.find((i) => i.slug === slug);
  if (!item) {
    throw new Error(`category '${slug}' not in list response`);
  }
  return item;
}

function tagBySlug(items: FlatTag[], slug: string): FlatTag {
  const item = items.find((i) => i.slug === slug);
  if (!item) {
    throw new Error(`tag '${slug}' not in list response`);
  }
  return item;
}

describe('M2 taxonomy (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;

  const editorToken = accessTokenFor(
    genId(),
    'editor@example.com',
    Role.EDITOR,
  );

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
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('categories — locale resolution', () => {
    it('returns different name values for the same category per ?locale=', async () => {
      prisma.seedCategory({
        slug: 'tourism',
        translations: [
          { locale: 'AR', name: 'السياحة', description: 'وصف السياحة' },
          { locale: 'EN', name: 'Tourism', description: 'All about tourism' },
        ],
      });

      const ar = await request(server)
        .get('/categories')
        .query({ locale: 'AR' })
        .expect(200);
      const en = await request(server)
        .get('/categories')
        .query({ locale: 'EN' })
        .expect(200);

      const arBody = ar.body as CategoryListBody;
      const enBody = en.body as CategoryListBody;
      const arItem = categoryBySlug(arBody.items, 'tourism');
      const enItem = categoryBySlug(enBody.items, 'tourism');

      expect(arItem.name).toBe('السياحة');
      expect(arItem.description).toBe('وصف السياحة');
      expect(enItem.name).toBe('Tourism');
      expect(enItem.description).toBe('All about tourism');
      expect(arItem.name).not.toBe(enItem.name);
      expect(arItem.isFallbackLocale).toBe(false);
      expect(enItem.isFallbackLocale).toBe(false);
    });

    it('falls back to the available translation with isFallbackLocale: true', async () => {
      prisma.seedCategory({
        slug: 'history',
        translations: [{ locale: 'EN', name: 'History' }],
      });

      const res = await request(server)
        .get('/categories')
        .query({ locale: 'AR' })
        .expect(200);

      const body = res.body as CategoryListBody;
      const item = categoryBySlug(body.items, 'history');
      expect(item.name).toBe('History');
      expect(item.isFallbackLocale).toBe(true);
    });

    it('400s on an unsupported ?locale= instead of silently falling back', async () => {
      const res = await request(server)
        .get('/categories')
        .query({ locale: 'FR' })
        .expect(400);
      const body = res.body as { message?: string };
      expect(body.message).toContain('Invalid locale');
    });
  });

  describe('categories — role gates and writes', () => {
    it('blocks USER from POST /categories and admits EDITOR', async () => {
      const userToken = accessTokenFor(genId(), 'user@example.com', Role.USER);

      await request(server)
        .post('/categories')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ translations: [{ locale: 'EN', name: 'Not Allowed' }] })
        .expect(403);

      const created = await request(server)
        .post('/categories')
        .set('Authorization', `Bearer ${editorToken}`)
        .send({
          translations: [
            { locale: 'EN', name: 'Tourism', description: 'Tourism stuff' },
          ],
        })
        .expect(201);

      const createdBody = created.body as CategoryAdminBody;
      expect(createdBody).toMatchObject({
        slug: 'tourism',
        parentId: null,
        isComplete: false,
      });
      expect(createdBody.translations).toEqual([
        { locale: 'EN', name: 'Tourism', description: 'Tourism stuff' },
      ]);
    });

    it('blocks EDITOR from DELETE and admits ADMIN, orphaning child categories', async () => {
      const adminToken = accessTokenFor(
        genId(),
        'admin@example.com',
        Role.ADMIN,
      );
      const parentId = genId();
      const childId = genId();

      prisma.seedCategory({
        id: parentId,
        slug: 'parent',
        translations: [{ locale: 'EN', name: 'Parent' }],
      });
      prisma.seedCategory({
        id: childId,
        slug: 'child',
        parentId,
        translations: [{ locale: 'EN', name: 'Child' }],
      });

      // EDITOR is below the ADMIN gate → forbidden.
      await request(server)
        .delete(`/categories/${parentId}`)
        .set('Authorization', `Bearer ${editorToken}`)
        .expect(403);

      // ADMIN deletes (controller returns 204 No Content).
      await request(server)
        .delete(`/categories/${parentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      // The DB SetNull semantics: the orphaned child now reports parentId null.
      const list = await request(server).get('/categories').expect(200);
      const listBody = list.body as CategoryListBody;
      const child = categoryBySlug(listBody.items, 'child');
      expect(child.parentId).toBeNull();
    });

    it('PATCH updates only the AR translation, leaving EN untouched', async () => {
      const catId = genId();
      prisma.seedCategory({
        id: catId,
        slug: 'beaches',
        translations: [
          { locale: 'AR', name: 'الشواطئ' },
          { locale: 'EN', name: 'Beaches' },
        ],
      });

      const patched = await request(server)
        .patch(`/categories/${catId}`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ translations: [{ locale: 'AR', name: 'شواطئ مميزة' }] })
        .expect(200);

      // Admin view shows the AR edit landed and the EN row is byte-identical.
      const patchedBody = patched.body as CategoryAdminBody;
      expect(patchedBody.translations).toEqual([
        { locale: 'AR', name: 'شواطئ مميزة', description: null },
        { locale: 'EN', name: 'Beaches', description: null },
      ]);

      // And the public EN read still serves the untouched translation.
      const en = await request(server)
        .get('/categories/beaches')
        .query({ locale: 'EN' })
        .expect(200);
      expect(en.body).toMatchObject({
        name: 'Beaches',
        isFallbackLocale: false,
      });
    });
  });

  describe('tags — locale resolution', () => {
    it('returns different name values for the same tag per ?locale=', async () => {
      prisma.seedTag({
        slug: 'family',
        translations: [
          { locale: 'AR', name: 'مناسب للعائلة' },
          { locale: 'EN', name: 'Family' },
        ],
      });

      const ar = await request(server)
        .get('/tags')
        .query({ locale: 'AR' })
        .expect(200);
      const en = await request(server)
        .get('/tags')
        .query({ locale: 'EN' })
        .expect(200);

      const arBody = ar.body as TagListBody;
      const enBody = en.body as TagListBody;
      const arItem = tagBySlug(arBody.items, 'family');
      const enItem = tagBySlug(enBody.items, 'family');
      expect(arItem.name).toBe('مناسب للعائلة');
      expect(enItem.name).toBe('Family');
      expect(arItem.name).not.toBe(enItem.name);
      expect(arItem.isFallbackLocale).toBe(false);
    });

    it('falls back to the available translation with isFallbackLocale: true', async () => {
      prisma.seedTag({
        slug: 'adventure',
        translations: [{ locale: 'EN', name: 'Adventure' }],
      });

      const res = await request(server)
        .get('/tags')
        .query({ locale: 'AR' })
        .expect(200);

      const body = res.body as TagListBody;
      const item = tagBySlug(body.items, 'adventure');
      expect(item.name).toBe('Adventure');
      expect(item.isFallbackLocale).toBe(true);
    });

    it('400s on an unsupported ?locale= instead of silently falling back', async () => {
      const res = await request(server)
        .get('/tags')
        .query({ locale: 'FR' })
        .expect(400);
      const body = res.body as { message?: string };
      expect(body.message).toContain('Invalid locale');
    });
  });

  describe('tags — role gates and writes', () => {
    it('blocks USER from POST /tags and admits AUTHOR', async () => {
      const userToken = accessTokenFor(genId(), 'user@example.com', Role.USER);
      const authorToken = accessTokenFor(
        genId(),
        'author@example.com',
        Role.AUTHOR,
      );

      await request(server)
        .post('/tags')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ translations: [{ locale: 'EN', name: 'Budget' }] })
        .expect(403);

      const created = await request(server)
        .post('/tags')
        .set('Authorization', `Bearer ${authorToken}`)
        .send({ translations: [{ locale: 'EN', name: 'Budget' }] })
        .expect(201);

      const createdBody = created.body as TagAdminBody;
      expect(createdBody).toMatchObject({ slug: 'budget', isComplete: false });
      expect(createdBody.translations).toEqual([
        { locale: 'EN', name: 'Budget' },
      ]);
    });

    it('blocks AUTHOR from DELETE and admits EDITOR', async () => {
      const authorToken = accessTokenFor(
        genId(),
        'author@example.com',
        Role.AUTHOR,
      );
      const tagId = genId();
      prisma.seedTag({
        id: tagId,
        slug: 'adventure',
        translations: [{ locale: 'EN', name: 'Adventure' }],
      });

      await request(server)
        .delete(`/tags/${tagId}`)
        .set('Authorization', `Bearer ${authorToken}`)
        .expect(403);

      await request(server)
        .delete(`/tags/${tagId}`)
        .set('Authorization', `Bearer ${editorToken}`)
        .expect(204);

      const list = await request(server).get('/tags').expect(200);
      const listBody = list.body as TagListBody;
      expect(listBody.items).toHaveLength(0);
    });
  });

  describe('authentication is enforced on mutating routes', () => {
    it('401s unauthenticated category mutations', async () => {
      const catId = genId();
      prisma.seedCategory({
        id: catId,
        slug: 'private',
        translations: [{ locale: 'EN', name: 'Private' }],
      });

      await request(server)
        .post('/categories')
        .send({ translations: [{ locale: 'EN', name: 'Sneak' }] })
        .expect(401);
      await request(server).patch(`/categories/${catId}`).send({}).expect(401);
      await request(server).delete(`/categories/${catId}`).expect(401);
    });

    it('401s unauthenticated tag mutations', async () => {
      const tagId = genId();
      prisma.seedTag({
        id: tagId,
        slug: 'private',
        translations: [{ locale: 'EN', name: 'Private' }],
      });

      await request(server)
        .post('/tags')
        .send({ translations: [{ locale: 'EN', name: 'Sneak' }] })
        .expect(401);
      await request(server).delete(`/tags/${tagId}`).expect(401);
    });
  });
});
