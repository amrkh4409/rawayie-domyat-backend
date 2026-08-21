// prisma/prisma.module.ts
//
// @Global() so every feature module (articles, comments, users, ...) can
// inject PrismaService without each one re-importing PrismaModule
// individually — matches the folder structure from the backend plan,
// where prisma/ is treated as a shared infrastructure boundary.

import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
