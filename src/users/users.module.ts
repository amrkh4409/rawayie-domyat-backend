// users/users.module.ts
//
// Feature module for the /users surface (§6.2). PrismaService is provided
// globally (prisma/prisma.module.ts), and the guards used here (RolesGuard,
// CsrfGuard) are instantiated on-demand by Nest with the globally-available
// Reflector — so this module needs nothing beyond the controller + service.

import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
