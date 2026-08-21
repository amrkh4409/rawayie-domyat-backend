// auth/global-guard.spec.ts
//
// Proves the APP_GUARD wiring in auth.module.ts actually behaves the way the
// docs promise: every route is protected by default and @Public() opts a
// route out. Boots a real Nest app (no DB — PrismaService and ConfigService
// are overridden) and hits it over HTTP, so this exercises the guard +
// passport strategy pipeline rather than just the class in isolation.

import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { AuthModule } from './auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../common/decorators/public.decorator';

@Controller('guard-test')
class GuardTestController {
  @Public()
  @Get('public')
  publicRoute(): string {
    return 'public-ok';
  }

  @Get('protected')
  protectedRoute(): string {
    return 'protected-ok';
  }
}

describe('JwtAuthGuard global registration', () => {
  let app: INestApplication;
  let server: Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        AuthModule,
        PrismaModule,
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      ],
      controllers: [GuardTestController],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue({
        get: jest.fn((key: string) => {
          const values: Record<string, unknown> = {
            'jwt.accessSecret': 'test-access-secret',
            'jwt.refreshSecret': 'test-refresh-secret',
            argon2: { memoryCost: 1, timeCost: 1, parallelism: 1 },
            // AuthModule pulls in MailModule, whose factory eagerly
            // constructs `new Resend(apiKey)` — without a non-empty value
            // the Resend constructor throws at module compile time. No
            // email flow runs in this spec, so a dummy key is enough.
            'mail.resendApiKey': 'test-resend-key',
          };
          return values[key];
        }),
      })
      .compile();

    app = moduleRef.createNestApplication();
    server = app.getHttpServer() as Server;
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('serves @Public() routes without any token', async () => {
    await request(server)
      .get('/guard-test/public')
      .expect(200)
      .expect('public-ok');
  });

  it('blocks routes without @Public() when no token is present', async () => {
    await request(server).get('/guard-test/protected').expect(401);
  });
});
