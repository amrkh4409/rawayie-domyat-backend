// categories/categories.module.ts
//
// Feature module for the /categories surface (§6.4). PrismaService is
// provided globally (prisma/prisma.module.ts), and the guards used here
// (RolesGuard, CsrfGuard) are instantiated on-demand by Nest with the
// globally-available Reflector — so this module needs nothing beyond the
// controller + service, mirroring users/users.module.ts.

import { Module } from '@nestjs/common';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';

@Module({
  controllers: [CategoriesController],
  providers: [CategoriesService],
})
export class CategoriesModule {}
