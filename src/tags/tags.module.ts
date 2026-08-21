// tags/tags.module.ts
//
// Feature module for the /tags surface (§6.5). PrismaService is global and
// the guards are instantiated on-demand, so this module is just the
// controller + service — same shape as users/users.module.ts and
// categories/categories.module.ts.

import { Module } from '@nestjs/common';
import { TagsController } from './tags.controller';
import { TagsService } from './tags.service';

@Module({
  controllers: [TagsController],
  providers: [TagsService],
})
export class TagsModule {}
