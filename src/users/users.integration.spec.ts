// users/users.integration.spec.ts
//
// End-to-end proof of the /users authorization stack over HTTP: the global
// JwtAuthGuard, the @MinRole() hierarchy in RolesGuard, ParseCuidPipe on :id,
// and CsrfGuard on the mutating routes — wired exactly as production wires
// them (APP_GUARD + @UseGuards). No real DB: PrismaService and ConfigService
// are overridden, and requests authenticate with real signed access tokens in
// the access_token cookie (the strategy reads the cookie, so Bearer isn't
// enough here).

import { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { sign } from 'jsonwebtoken';
import type { Server } from 'node:http';
import request from 'supertest';
import { Role } from 'generated/prisma/client';
import { UsersModule } from './users.module';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';

const ACCESS_SECRET = 'test-access-secret';
const ID = 'c' + '0'.repeat(24);

const detail = {
  id: ID,
  email: 'reader@example.com',
  name: 'Reader',
  role: Role.USER,
  avatarUrl: null,
  bio: null,
  isActive: true,
  isBanned: false,
  emailVerifiedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const prismaMock = {
  user: {
    findFirst: jest.fn().mockResolvedValue(detail),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    update: jest.fn().mockResolvedValue(detail),
  },
  refreshToken: { updateMany: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn((actions: Promise<unknown>[]) => Promise.all(actions)),
};

const tokenFor = (role: Role): string =>
  sign(
    { sub: 'actor-1', email: 'actor@example.com', role, tokenType: 'access' },
    ACCESS_SECRET,
    { expiresIn: '15m' },
  );

const cookiesFor = (role: Role, csrf = 'csrf-abc'): string =>
  `access_token=${tokenFor(role)}; csrf_token=${csrf}`;

describe('Users module authorization (integration)', () => {
  let app: INestApplication;
  let server: Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        UsersModule,
        PrismaModule,
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      ],
      providers: [JwtStrategy, { provide: APP_GUARD, useClass: JwtAuthGuard }],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: jest.fn((key: string) =>
          key === 'jwt.accessSecret' ? ACCESS_SECRET : undefined,
        ),
      })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    server = app.getHttpServer() as Server;
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('authentication', () => {
    it('serves /users/me to any authenticated caller', async () => {
      await request(server)
        .get('/users/me')
        .set('Cookie', cookiesFor(Role.USER))
        .expect(200);
    });

    it('401s /users/me without a token', async () => {
      await request(server).get('/users/me').expect(401);
    });
  });

  describe('ADMIN+ hierarchy on list/detail', () => {
    it('allows an ADMIN to list users', async () => {
      await request(server)
        .get('/users')
        .set('Cookie', cookiesFor(Role.ADMIN))
        .expect(200);
    });

    it('allows a SUPER_ADMIN to list users', async () => {
      await request(server)
        .get('/users')
        .set('Cookie', cookiesFor(Role.SUPER_ADMIN))
        .expect(200);
    });

    it('403s a USER trying to list users', async () => {
      await request(server)
        .get('/users')
        .set('Cookie', cookiesFor(Role.USER))
        .expect(403);
    });

    it('403s an EDITOR trying to fetch a detail', async () => {
      await request(server)
        .get(`/users/${ID}`)
        .set('Cookie', cookiesFor(Role.EDITOR))
        .expect(403);
    });

    it('allows an ADMIN to fetch a detail with a valid cuid', async () => {
      await request(server)
        .get(`/users/${ID}`)
        .set('Cookie', cookiesFor(Role.ADMIN))
        .expect(200);
    });

    it('400s a malformed :id via ParseCuidPipe', async () => {
      await request(server)
        .get('/users/not-a-cuid')
        .set('Cookie', cookiesFor(Role.ADMIN))
        .expect(400);
    });
  });

  describe('role change', () => {
    it('403s an EDITOR (below ADMIN) at the guard', async () => {
      await request(server)
        .patch(`/users/${ID}/role`)
        .set('Cookie', cookiesFor(Role.EDITOR))
        .send({ role: Role.USER })
        .expect(403);
    });

    it('allows an ADMIN to assign a role up to EDITOR', async () => {
      await request(server)
        .patch(`/users/${ID}/role`)
        .set('Cookie', cookiesFor(Role.ADMIN))
        .set('X-CSRF-Token', 'csrf-abc')
        .send({ role: Role.AUTHOR })
        .expect(200);
    });

    it('403s an ADMIN trying to promote someone to ADMIN (service rule)', async () => {
      await request(server)
        .patch(`/users/${ID}/role`)
        .set('Cookie', cookiesFor(Role.ADMIN))
        .set('X-CSRF-Token', 'csrf-abc')
        .send({ role: Role.ADMIN })
        .expect(403);
    });
  });

  describe('ban', () => {
    it('allows an ADMIN to ban a user', async () => {
      await request(server)
        .patch(`/users/${ID}/ban`)
        .set('Cookie', cookiesFor(Role.ADMIN))
        .set('X-CSRF-Token', 'csrf-abc')
        .send({ isBanned: true })
        .expect(200);
    });
  });

  describe('delete', () => {
    it('403s an ADMIN at the guard (SUPER_ADMIN only)', async () => {
      await request(server)
        .delete(`/users/${ID}`)
        .set('Cookie', cookiesFor(Role.ADMIN))
        .set('X-CSRF-Token', 'csrf-abc')
        .expect(403);
    });

    it('allows a SUPER_ADMIN to delete and returns 204', async () => {
      await request(server)
        .delete(`/users/${ID}`)
        .set('Cookie', cookiesFor(Role.SUPER_ADMIN))
        .set('X-CSRF-Token', 'csrf-abc')
        .expect(204);
    });
  });

  describe('CSRF on cookie-authenticated mutations', () => {
    it('403s PATCH /users/me without a matching CSRF pair', async () => {
      await request(server)
        .patch('/users/me')
        .set('Cookie', cookiesFor(Role.USER))
        .send({ name: 'Hacked' })
        .expect(403);
    });

    it('accepts PATCH /users/me with a matching CSRF pair', async () => {
      await request(server)
        .patch('/users/me')
        .set('Cookie', cookiesFor(Role.USER))
        .set('X-CSRF-Token', 'csrf-abc')
        .send({ name: 'Reader' })
        .expect(200);
    });
  });
});
