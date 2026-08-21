// common/roles/role-levels.ts
//
// Numeric ordering of the Role enum, per the plan's hierarchy
// (USER < AUTHOR < EDITOR < ADMIN < SUPER_ADMIN, §6.11 "RolesGuard checks
// roleLevel against route metadata"). Both RolesGuard (@MinRole()) and the
// users module (who-may-assign-what checks) use this single source of truth.

import { Role } from 'generated/prisma/client';

export const ROLE_LEVELS: Record<Role, number> = {
  [Role.USER]: 0,
  [Role.AUTHOR]: 1,
  [Role.EDITOR]: 2,
  [Role.ADMIN]: 3,
  [Role.SUPER_ADMIN]: 4,
};

export function roleLevel(role: Role): number {
  return ROLE_LEVELS[role];
}
