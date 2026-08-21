// articles/articles.module.ts
//
// Feature module for the /articles surface (§6.3). PrismaService is provided
// globally (prisma/prisma.module.ts), and the guards used here (RolesGuard,
// CsrfGuard) are instantiated on-demand by Nest with the globally-available
// Reflector — so this module needs nothing beyond the controller + service,
// mirroring categories/categories.module.ts.

import { Module } from '@nestjs/common';
import { ArticlesController } from './articles.controller';
import { ArticlesService } from './articles.service';

@Module({
  controllers: [ArticlesController],
  providers: [ArticlesService],
})
export class ArticlesModule {}
