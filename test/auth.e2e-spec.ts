// test/auth.e2e-spec.ts
//
// M1 end-to-end suite: the whole auth surface over real HTTP, with a real
// signed JWT stack (JwtService + passport strategies), real argon2 hashing,
// real cookie issuance, and the real global guard pipeline (ThrottlerGuard →
// JwtAuthGuard → route guards). The ONLY thing swapped out is the database:
// PrismaService is replaced by an in-memory store (in-memory-prisma.ts) that
// mirrors the exact subset of the Prisma API the auth/users services use (plus
// refresh-token rotation semantics, which live in AuthService, not the fake).
//
// Scenarios (plan §4.2 / §6.1 / §6.11):
//   1. full flow — register → login → protected route → refresh → logout →
//      the pre-rotation refresh token is rejected
//   2. reuse detection — replaying an already-rotated token revokes the whole
//      family (old AND new) and forces a fresh login
//   3. role gate — an Editor-only route (@MinRole(EDITOR)) 403s a plain USER
//      and 200s an EDITOR, while anonymous gets 401
//   4. CSRF — a mutating cookie-authenticated request is rejected with a
//      missing or mismatched X-CSRF-Token and accepted with a matching pair
//
// Run: npm run test:e2e

import {
  Controller,
  Get,
  INestApplication,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import type { Server } from 'node:http';
import request from 'supertest';
import type { Response } from 'supertest';
import { Role } from '../generated/prisma/client';
import { AppModule } from '../src/app.module';
import { MinRole } from '../src/common/decorators/min-role.decorator';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { PrismaService } from '../src/prisma/prisma.service';
import { InMemoryPrisma, genId } from './in-memory-prisma';

// ── Env for this process only — ConfigModule reads these at compile time,
//    and dotenv (loaded by @nestjs/config) never overrides an existing var,
//    so these known values win over whatever .env holds. ────────────────
const ACCESS_SECRET = 'e2e-access-secret';
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://e2e:test@localhost:5432/e2e';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_ACCESS_SECRET = ACCESS_SECRET;
process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret';
process.env.JWT_EMAIL_VERIFY_SECRET = 'e2e-email-verify-secret';
process.env.JWT_PASSWORD_RESET_SECRET = 'e2e-password-reset-secret';
process.env.CORS_ORIGIN = 'http://localhost:3000';
// Argon2 stays real but cheap in tests (validation floors: 1024/1/1).
process.env.ARGON2_MEMORY_COST = '1024';
process.env.ARGON2_TIME_COST = '1';
process.env.ARGON2_PARALLELISM = '1';

const PASSWORD = 'password123';

// ── Test-only Editor-only route ------------------------------------------
// Stands in for a future content-management route so the role gate can be
// proven over real HTTP today: authenticated REQUIRED (global JwtAuthGuard)
// + @MinRole(Role.EDITOR) via RolesGuard.

@Controller('content')
class EditorGateController {
  @UseGuards(RolesGuard)
  @MinRole(Role.EDITOR)
  @Get('drafts')
  drafts(): { ok: boolean } {
    return { ok: true };
  }
}

// ── Cookie helpers --------------------------------------------------------

interface CookieJar {
  access_token?: string;
  refresh_token?: string;
  csrf_token?: string;
}

function readCookies(res: Response): CookieJar {
  const raw = res.headers['set-cookie'] as string | string[] | undefined;
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const jar: CookieJar = {};
  for (const entry of entries) {
    const [pair] = entry.split(';');
    const eq = pair.indexOf('=');
    if (eq === -1) {
      continue;
    }
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (name === 'access_token') {
      jar.access_token = value;
    } else if (name === 'refresh_token') {
      jar.refresh_token = value;
    } else if (name === 'csrf_token') {
      jar.csrf_token = value;
    }
  }
  return jar;
}

function cookieHeader(jar: CookieJar): string {
  const pairs: string[] = [];
  if (jar.access_token) {
    pairs.push(`access_token=${jar.access_token}`);
  }
  if (jar.refresh_token) {
    pairs.push(`refresh_token=${jar.refresh_token}`);
  }
  if (jar.csrf_token) {
    pairs.push(`csrf_token=${jar.csrf_token}`);
  }
  return pairs.join('; ');
}

function accessTokenFor(sub: string, email: string, role: Role): string {
  return sign({ sub, email, role, tokenType: 'access' }, ACCESS_SECRET, {
    expiresIn: '15m',
  });
}

// ── The suite -------------------------------------------------------------

describe('M1 auth (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: InMemoryPrisma;

  const register = async (
    email: string,
  ): Promise<{ res: Response; jar: CookieJar }> => {
    const res = await request(server)
      .post('/auth/register')
      .send({ email, name: 'Test User', password: PASSWORD })
      .expect(201);
    return { res, jar: readCookies(res) };
  };

  const login = async (email: string): Promise<CookieJar> => {
    const res = await request(server)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return readCookies(res);
  };

  beforeAll(async () => {
    prisma = new InMemoryPrisma();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [EditorGateController],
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

  describe('full session flow', () => {
    it('register → login → protected route → refresh → logout → old refresh rejected', async () => {
      const email = 'flow@example.com';

      const { res, jar } = await register(email);
      expect(res.body).toMatchObject({
        user: { email, role: Role.USER, name: 'Test User' },
      });
      expect(jar.access_token).toBeDefined();
      expect(jar.refresh_token).toBeDefined();
      expect(jar.csrf_token).toBeDefined();

      // Fresh pair from login — the registration pair stays unused.
      const loginJar = await login(email);
      expect(loginJar.refresh_token).toBeDefined();
      expect(loginJar.refresh_token).not.toBe(jar.refresh_token);

      // Protected route with the access cookie.
      const me = await request(server)
        .get('/auth/me')
        .set('Cookie', cookieHeader({ access_token: loginJar.access_token! }))
        .expect(200);
      expect(me.body).toMatchObject({ email, role: Role.USER });

      // Refresh rotates the token.
      const preRefresh = loginJar.refresh_token!;
      const refreshed = await request(server)
        .post('/auth/refresh')
        .set('Cookie', cookieHeader({ refresh_token: preRefresh }))
        .expect(200);
      const postRefresh = readCookies(refreshed);
      expect(postRefresh.refresh_token).toBeDefined();
      expect(postRefresh.refresh_token).not.toBe(preRefresh);

      // Logout with the CURRENT refresh token + matching CSRF pair.
      await request(server)
        .post('/auth/logout')
        .set('Cookie', cookieHeader(postRefresh))
        .set('X-CSRF-Token', postRefresh.csrf_token!)
        .expect(204);

      // The pre-rotation token was already used by the refresh → rejected.
      await request(server)
        .post('/auth/refresh')
        .set('Cookie', cookieHeader({ refresh_token: preRefresh }))
        .expect(401);

      // The logged-out (rotated) token is revoked → rejected.
      await request(server)
        .post('/auth/refresh')
        .set(
          'Cookie',
          cookieHeader({ refresh_token: postRefresh.refresh_token! }),
        )
        .expect(401);
    });
  });

  describe('reuse detection', () => {
    it('replaying an already-rotated refresh token revokes the whole family', async () => {
      const email = 'reuse@example.com';
      const { jar } = await register(email);
      const original = jar.refresh_token!;

      // First use rotates to a successor.
      const rotatedRes = await request(server)
        .post('/auth/refresh')
        .set('Cookie', cookieHeader({ refresh_token: original }))
        .expect(200);
      const rotated = readCookies(rotatedRes).refresh_token!;
      expect(rotated).not.toBe(original);

      // Replaying the ORIGINAL is flagged as reuse (family killed).
      const replay = await request(server)
        .post('/auth/refresh')
        .set('Cookie', cookieHeader({ refresh_token: original }))
        .expect(401);
      const replayBody = replay.body as { message?: string };
      expect(replayBody.message).toContain('reuse');

      // The successor belongs to the same family → also dead.
      await request(server)
        .post('/auth/refresh')
        .set('Cookie', cookieHeader({ refresh_token: rotated }))
        .expect(401);

      // A fresh login starts a brand-new family.
      await login(email).then((j) => expect(j.refresh_token).toBeDefined());
    });
  });

  describe('role gate', () => {
    it('blocks a plain USER from an Editor-only route', async () => {
      const { jar } = await register('user@example.com');
      await request(server)
        .get('/content/drafts')
        .set('Cookie', cookieHeader({ access_token: jar.access_token! }))
        .expect(403);
    });

    it('admits an EDITOR', async () => {
      const editorId = genId();
      prisma.seedUser({
        id: editorId,
        email: 'editor@example.com',
        name: 'Editor',
        role: Role.EDITOR,
      });
      const token = accessTokenFor(editorId, 'editor@example.com', Role.EDITOR);
      await request(server)
        .get('/content/drafts')
        .set('Cookie', cookieHeader({ access_token: token }))
        .expect(200);
    });

    it('requires authentication first', async () => {
      await request(server).get('/content/drafts').expect(401);
    });
  });

  describe('CSRF on cookie-authenticated mutations', () => {
    it('rejects a missing/mismatched X-CSRF-Token and accepts a matching pair', async () => {
      const { jar } = await register('csrf@example.com');
      const authCookies = cookieHeader({
        access_token: jar.access_token!,
        csrf_token: jar.csrf_token!,
      });

      // Missing header.
      await request(server)
        .patch('/users/me')
        .set('Cookie', authCookies)
        .send({ name: 'Hacked Name' })
        .expect(403);

      // Mismatched header.
      await request(server)
        .patch('/users/me')
        .set('Cookie', authCookies)
        .set('X-CSRF-Token', 'attacker-guess')
        .send({ name: 'Hacked Name' })
        .expect(403);

      // Matching cookie + header → mutation goes through.
      const ok = await request(server)
        .patch('/users/me')
        .set('Cookie', authCookies)
        .set('X-CSRF-Token', jar.csrf_token!)
        .send({ name: 'Updated Name' })
        .expect(200);
      expect(ok.body).toMatchObject({ name: 'Updated Name' });
    });
  });
});
