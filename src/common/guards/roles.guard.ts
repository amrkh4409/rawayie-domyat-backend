// common/guards/roles.guard.ts
//
// Second-layer authorization: after JwtAuthGuard has confirmed the caller is
// authenticated, this guard checks whether req.user.role (attached by
// JwtStrategy.validate()) satisfies the route's role contract.
//
// Two kinds of role metadata are honored (see §6.11 of the plan):
//   - @Roles(...) — EXACT-match allow-list. Roles are values from the Prisma
//     enum, not a numeric hierarchy: @Roles(Role.EDITOR) admits only EDITOR,
//     not SUPER_ADMIN. This is the contract for "only these specific roles".
//   - @MinRole(role) — HIERARCHY check. Admits any role at or above the
//     given level per common/roles/role-levels.ts: @MinRole(Role.ADMIN)
//     admits ADMIN and SUPER_ADMIN. This is the contract for "ADMIN+".
//
// @Roles() wins when both are present — it is the stricter, exact contract
// and is checked first. Absent/empty metadata → allowed for any authenticated
// caller. Authorization is additive, never accidental.
//
// This guard must run AFTER JwtAuthGuard so req.user exists; Nest runs
// global APP_GUARDs first, so pairing @UseGuards(RolesGuard) on a route is
// enough.

import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Role } from 'generated/prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { MIN_ROLE_KEY } from '../decorators/min-role.decorator';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { roleLevel } from '../roles/role-levels';

type AuthenticatedRequest = Request & { user?: JwtPayload };

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }

    const handlers = [context.getHandler(), context.getClass()];
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(
      ROLES_KEY,
      handlers,
    );
    if (requiredRoles?.length) {
      const { user } = context
        .switchToHttp()
        .getRequest<AuthenticatedRequest>();
      return !!user && requiredRoles.includes(user.role);
    }

    const minRole = this.reflector.getAllAndOverride<Role>(
      MIN_ROLE_KEY,
      handlers,
    );
    if (minRole !== undefined) {
      const { user } = context
        .switchToHttp()
        .getRequest<AuthenticatedRequest>();
      return !!user && roleLevel(user.role) >= roleLevel(minRole);
    }

    return true;
  }
}
