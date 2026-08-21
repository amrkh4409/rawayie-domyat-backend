// common/decorators/min-role.decorator.ts
//
// Declares the MINIMUM role level a route admits, per the plan (§6.11:
// "RolesGuard checks roleLevel against route metadata (@Roles() / @MinRole())").
// Unlike @Roles(), which is an exact-match allow-list, @MinRole() admits
// anyone at or above the given level: @MinRole(Role.ADMIN) admits ADMIN and
// SUPER_ADMIN, not EDITOR. The level map lives in common/roles/role-levels.ts.
//
// @Roles() takes precedence when both are present on a handler — it's the
// stricter, exact contract and the guard checks it first.
//
// Usage:
//   @MinRole(Role.ADMIN)
//   listUsers(@Query() query: QueryUsersDto) { ... }

import { SetMetadata } from '@nestjs/common';
import { Role } from 'generated/prisma/client';

export const MIN_ROLE_KEY = 'minRole';

export const MinRole = (role: Role) => SetMetadata(MIN_ROLE_KEY, role);
