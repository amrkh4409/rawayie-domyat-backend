// comments/comments.module.ts
//
// Feature module for the /comments surface (plan §6.6). PrismaService is
// provided globally (prisma/prisma.module.ts), and the guards used here
// (RolesGuard, CsrfGuard, OwnerOrRolesGuard, OwnershipGuard) are instantiated on-demand
// by Nest with the globally-available Reflector — so this module needs
// nothing beyond the controller + service.

import { Module } from '@nestjs/common';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';

@Module({
  controllers: [CommentsController],
  providers: [CommentsService],
})
export class CommentsModule {}
