// common/decorators/roles.decorator.ts
//
// Declares which roles may reach a handler/controller. RolesGuard (see
// common/guards/roles.guard.ts) reads this metadata and exact-matches the
// caller's req.user.role against the allow-list. Absent/empty metadata means
// "any authenticated caller" — authorization is additive, never accidental.
//
// Usage:
//   @Roles(Role.ADMIN, Role.SUPER_ADMIN)
//   deleteUser(@CurrentUser('sub') id: string) { ... }

import { SetMetadata } from '@nestjs/common';
import { Role } from 'generated/prisma/client';

export const ROLES_KEY = 'roles';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
