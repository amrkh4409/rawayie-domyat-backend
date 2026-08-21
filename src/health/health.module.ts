// health/health.module.ts
//
// PrismaService is available here without an explicit import because
// PrismaModule is @Global() (see prisma/prisma.module.ts).

import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';

@Module({
  controllers: [HealthController],
})
export class HealthModule {}
