// place-categories/place-categories.module.ts

import { Module } from '@nestjs/common';
import { PlaceCategoriesController } from './place-categories.controller';
import { PlaceCategoriesService } from './place-categories.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [PlaceCategoriesController],
  providers: [PlaceCategoriesService],
  exports: [PlaceCategoriesService],
})
export class PlaceCategoriesModule {}
