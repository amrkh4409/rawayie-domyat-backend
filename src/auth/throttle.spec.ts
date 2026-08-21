// auth/throttle.spec.ts
//
// Integration proof that the §4.5 throttle tier actually works over HTTP:
// ThrottlerGuard is wired as an APP_GUARD (as in app.module.ts) and a route
// with @Throttle() rejects excess requests with 429 while the unannotated
// default stays loose. The real /auth routes get their strict values from
// the same constants — auth.controller.spec.ts asserts they are attached.

import { Controller, Get, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Server } from 'node:http';
import request from 'supertest';

@Controller('throttle-test')
class ThrottleTestController {
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  @Get('strict')
  strict(): string {
    return 'ok';
  }

  @Get('default')
  default(): string {
    return 'ok';
  }
}

describe('@Throttle() route overrides', () => {
  let app: INestApplication;
  let server: Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 100 }] }),
      ],
      controllers: [ThrottleTestController],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();

    app = moduleRef.createNestApplication();
    server = app.getHttpServer() as Server;
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('serves requests up to the @Throttle() limit', async () => {
    await request(server).get('/throttle-test/strict').expect(200);
    await request(server).get('/throttle-test/strict').expect(200);
  });

  it('rejects with 429 once the @Throttle() limit is exceeded', async () => {
    await request(server).get('/throttle-test/strict').expect(429);
  });

  it('leaves unannotated routes on the looser global default', async () => {
    await request(server).get('/throttle-test/default').expect(200);
    await request(server).get('/throttle-test/default').expect(200);
  });
});
