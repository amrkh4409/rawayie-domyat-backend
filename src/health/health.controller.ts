// health/health.controller.ts
//
// Liveness endpoint for PM2 / uptime monitors. Returns { status: 'ok' }
// and confirms the database is reachable with a `SELECT 1` via Prisma
// before answering, so a downed Postgres fails the health check instead
// of silently passing while queries start erroring later.

import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../common/decorators/public.decorator';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  // JwtAuthGuard runs globally and protects everything by default — health
  // checks come from PM2/uptime monitors with no access token, so this
  // endpoint opts out explicitly. Any future route here stays public by
  // keeping @Public().
  @Public()
  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException({ status: 'error' });
    }
  }
}
