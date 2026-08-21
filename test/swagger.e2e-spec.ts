// test/swagger.e2e-spec.ts
//
// M1 + M2 acceptance: Swagger at /api/docs exposes the Auth, Users, Categories,
// and Tags endpoint groups with the correct auth schemes and the locale query
// param. It boots the real AppModule (Prisma swapped for a stub — document
// generation is metadata-only), wires the SAME setupSwagger() that main.ts
// uses (single source of truth), and asserts:
//   - /api/docs serves the UI (200 text/html)
//   - /api/docs-json lists the /auth, /users, /categories and /tags paths
//   - the three security schemes exist (bearer, access_token, refresh_token)
//   - protected endpoints require bearer OR access_token cookie
//   - /auth/refresh requires the refresh_token cookie
//   - public endpoints (register/login, category/tag reads) require nothing
//   - the taxonomy public reads document the `locale` query param (ar | en)

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { Server } from 'node:http';
import request from 'supertest';
import type { Response } from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { setupSwagger, SWAGGER_PATH } from '../src/common/swagger';

// ── Env for this process only — same values as auth.e2e-spec.ts. ────────
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://e2e:test@localhost:5432/e2e';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_ACCESS_SECRET = 'e2e-access-secret';
process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret';
process.env.JWT_EMAIL_VERIFY_SECRET = 'e2e-email-verify-secret';
process.env.JWT_PASSWORD_RESET_SECRET = 'e2e-password-reset-secret';
process.env.CORS_ORIGIN = 'http://localhost:3000';
process.env.ARGON2_MEMORY_COST = '1024';
process.env.ARGON2_TIME_COST = '1';
process.env.ARGON2_PARALLELISM = '1';

interface OpenAPIParameter {
  name: string;
  in: string;
  required?: boolean;
  schema?: { type?: string; enum?: string[] };
}
interface OpenAPIOperation {
  security?: Array<Record<string, string[]>>;
  tags?: string[];
  parameters?: OpenAPIParameter[];
  responses?: Record<string, { description?: string }>;
}
interface OpenAPIDocument {
  tags?: Array<{ name: string }>;
  paths?: Record<string, Record<string, OpenAPIOperation>>;
  components?: { securitySchemes?: Record<string, unknown> };
}

describe('Swagger document (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let doc: OpenAPIDocument;

  const fetchJson = async (url: string): Promise<OpenAPIDocument> => {
    const res: Response = await request(server).get(url).expect(200);
    return res.body as OpenAPIDocument;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: (): void => undefined,
        $disconnect: (): void => undefined,
      })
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
    setupSwagger(app);
    await app.init();

    doc = await fetchJson(`/${SWAGGER_PATH}-json`);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('serves the Swagger UI at /api/docs', async () => {
    const res = await request(server).get(`/${SWAGGER_PATH}`).expect(200);
    const contentType = res.headers['content-type'];
    expect(typeof contentType).toBe('string');
    expect(contentType).toContain('text/html');
  });

  it('exposes the Auth and Users endpoint groups', () => {
    const tagNames = doc.tags?.map((tag) => tag.name) ?? [];
    expect(tagNames).toEqual(expect.arrayContaining(['auth', 'users']));

    const paths = Object.keys(doc.paths ?? {});
    for (const expected of [
      '/auth/register',
      '/auth/login',
      '/auth/refresh',
      '/auth/me',
      '/auth/logout',
      '/auth/logout-all',
      '/users/me',
      '/users',
      '/users/{id}',
    ]) {
      expect(paths).toContain(expected);
    }

    const operationTags = (path: string, method: string): string[] =>
      doc.paths?.[path]?.[method]?.tags ?? [];
    expect(operationTags('/auth/me', 'get')).toContain('auth');
    expect(operationTags('/auth/register', 'post')).toContain('auth');
    expect(operationTags('/users/me', 'get')).toContain('users');
    expect(operationTags('/users', 'get')).toContain('users');
  });

  it('exposes the dashboard endpoint group with correct auth and RBAC docs', () => {
    const tagNames = doc.tags?.map((tag) => tag.name) ?? [];
    expect(tagNames).toContain('dashboard');

    const pathKeys = Object.keys(doc.paths ?? {});
    for (const expected of [
      '/dashboard/overview',
      '/dashboard/articles/top',
      '/dashboard/users/stats',
      '/dashboard/audit-log',
    ]) {
      expect(pathKeys).toContain(expected);
    }

    const opTags = (path: string, method: string): string[] =>
      doc.paths?.[path]?.[method]?.tags ?? [];
    expect(opTags('/dashboard/overview', 'get')).toContain('dashboard');
    expect(opTags('/dashboard/audit-log', 'get')).toContain('dashboard');

    const dp = doc.paths ?? {};
    for (const [path, method] of [
      ['/dashboard/overview', 'get'],
      ['/dashboard/articles/top', 'get'],
      ['/dashboard/users/stats', 'get'],
      ['/dashboard/audit-log', 'get'],
    ] as const) {
      const security = dp[path]?.[method]?.security;
      expect(security).toBeDefined();
      expect(security).toEqual(
        expect.arrayContaining([{ bearer: [] }, { access_token: [] }]),
      );
    }

    for (const [path, method] of [
      ['/dashboard/overview', 'get'],
      ['/dashboard/articles/top', 'get'],
      ['/dashboard/users/stats', 'get'],
      ['/dashboard/audit-log', 'get'],
    ] as const) {
      const responses = dp[path]?.[method]?.responses ?? {};
      for (const status of ['401', '403']) {
        expect(responses[status]).toBeDefined();
        expect(typeof responses[status].description).toBe('string');
      }
    }

    const topParams = dp['/dashboard/articles/top']?.get?.parameters ?? [];
    const paramNames = topParams.map((p) => p.name);
    expect(paramNames).toContain('sortBy');
    expect(paramNames).toContain('range');
  });

  it('declares the bearer and cookie security schemes', () => {
    const schemes = doc.components?.securitySchemes ?? {};
    expect(Object.keys(schemes)).toEqual(
      expect.arrayContaining(['bearer', 'access_token', 'refresh_token']),
    );
    expect(schemes['bearer']).toEqual({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
    expect(schemes['access_token']).toEqual({
      type: 'apiKey',
      in: 'cookie',
      name: 'access_token',
    });
    expect(schemes['refresh_token']).toEqual({
      type: 'apiKey',
      in: 'cookie',
      name: 'refresh_token',
    });
  });

  it('marks protected endpoints with bearer OR access_token cookie', () => {
    const paths = doc.paths ?? {};
    for (const [path, method] of [
      ['/auth/me', 'get'],
      ['/auth/logout', 'post'],
      ['/auth/logout-all', 'post'],
      ['/users/me', 'get'],
      ['/users/me', 'patch'],
      ['/users', 'get'],
      ['/users/{id}', 'get'],
      ['/users/{id}/role', 'patch'],
      ['/users/{id}/ban', 'patch'],
      ['/users/{id}', 'delete'],
    ] as const) {
      const security = paths[path]?.[method]?.security;
      expect(security).toBeDefined();
      expect(security).toEqual(
        expect.arrayContaining([{ bearer: [] }, { access_token: [] }]),
      );
    }
  });

  it('marks /auth/refresh with the refresh_token cookie only', () => {
    expect(doc.paths?.['/auth/refresh']?.post?.security).toEqual([
      { refresh_token: [] },
    ]);
  });

  it('leaves public endpoints unsecured', () => {
    expect(doc.paths?.['/auth/register']?.post?.security).toBeUndefined();
    expect(doc.paths?.['/auth/login']?.post?.security).toBeUndefined();
    expect(doc.paths?.['/auth/verify-email']?.post?.security).toBeUndefined();
    expect(
      doc.paths?.['/auth/forgot-password']?.post?.security,
    ).toBeUndefined();
    expect(doc.paths?.['/auth/reset-password']?.post?.security).toBeUndefined();
  });

  it('exposes the Categories and Tags groups with the locale query param', () => {
    const tagNames = doc.tags?.map((tag) => tag.name) ?? [];
    expect(tagNames).toEqual(expect.arrayContaining(['categories', 'tags']));

    const paths = Object.keys(doc.paths ?? {});
    for (const expected of [
      '/categories',
      '/categories/{slug}',
      '/categories/{id}',
      '/tags',
      '/tags/{id}',
    ]) {
      expect(paths).toContain(expected);
    }

    const localeParam = (
      path: string,
      method: string,
    ): OpenAPIParameter | undefined =>
      doc.paths?.[path]?.[method]?.parameters?.find(
        (p) => p.name === 'locale' && p.in === 'query',
      );

    // Public reads document the locale query param with the supported enum.
    for (const [path, method] of [
      ['/categories', 'get'],
      ['/categories/{slug}', 'get'],
      ['/tags', 'get'],
    ] as const) {
      const param = localeParam(path, method);
      expect(param).toBeDefined();
      expect(param?.schema?.enum).toEqual(expect.arrayContaining(['AR', 'EN']));
    }

    // Mutating endpoints require bearer OR access_token (like M1).
    for (const [path, method] of [
      ['/categories', 'post'],
      ['/categories/{id}', 'patch'],
      ['/categories/{id}', 'delete'],
      ['/tags', 'post'],
      ['/tags/{id}', 'delete'],
    ] as const) {
      expect(doc.paths?.[path]?.[method]?.security).toEqual(
        expect.arrayContaining([{ bearer: [] }, { access_token: [] }]),
      );
    }

    // The public reads are unsecured.
    expect(doc.paths?.['/categories']?.get?.security).toBeUndefined();
    expect(doc.paths?.['/categories/{slug}']?.get?.security).toBeUndefined();
    expect(doc.paths?.['/tags']?.get?.security).toBeUndefined();
  });

  it('exposes the Articles workflow endpoints with auth + failure states', () => {
    const tagNames = doc.tags?.map((tag) => tag.name) ?? [];
    expect(tagNames).toEqual(expect.arrayContaining(['articles']));

    const paths = doc.paths ?? {};
    for (const expected of [
      '/articles',
      '/articles/mine',
      '/articles/{slug}',
      '/articles/{id}',
      '/articles/{id}/submit',
      '/articles/{id}/publish',
      '/articles/{id}/reject',
      '/articles/{id}/archive',
    ]) {
      expect(Object.keys(paths)).toContain(expected);
    }

    // Mutating + workflow endpoints require bearer OR access_token.
    for (const [path, method] of [
      ['/articles', 'post'],
      ['/articles/{id}', 'patch'],
      ['/articles/{id}', 'delete'],
      ['/articles/{id}/submit', 'patch'],
      ['/articles/{id}/publish', 'patch'],
      ['/articles/{id}/reject', 'patch'],
      ['/articles/{id}/archive', 'patch'],
    ] as const) {
      const security = paths[path]?.[method]?.security;
      expect(security).toBeDefined();
      expect(security).toEqual(
        expect.arrayContaining([{ bearer: [] }, { access_token: [] }]),
      );
    }

    // Public reads are unsecured.
    expect(paths['/articles']?.get?.security).toBeUndefined();
    expect(paths['/articles/{slug}']?.get?.security).toBeUndefined();

    // Every workflow transition documents its failure states: 401
    // (missing/invalid token), 403 (wrong role/ownership/CSRF) and 409
    // (invalid status transition).
    for (const [path, method] of [
      ['/articles/{id}/submit', 'patch'],
      ['/articles/{id}/publish', 'patch'],
      ['/articles/{id}/reject', 'patch'],
      ['/articles/{id}/archive', 'patch'],
    ] as const) {
      const responses = paths[path]?.[method]?.responses ?? {};
      for (const status of ['401', '403', '409']) {
        expect(responses[status]).toBeDefined();
        expect(typeof responses[status].description).toBe('string');
      }
    }

    // The feed documents the locale query param with the supported enum plus
    // the `all` admin sentinel.
    const localeParam = paths['/articles']?.get?.parameters?.find(
      (p) => p.name === 'locale' && p.in === 'query',
    );
    expect(localeParam).toBeDefined();
    expect(localeParam?.schema?.enum).toEqual(
      expect.arrayContaining(['AR', 'EN', 'all']),
    );
  });
});
