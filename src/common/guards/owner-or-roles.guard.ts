// common/guards/owner-or-roles.guard.ts
//
// Ownership-with-fallback authorization, used by /articles (§6.3) and /media
// (M4). Unlike the pure-metadata guards (RolesGuard), this one must load the
// resource before deciding, so it is not free: it runs one indexed Prisma
// read.
//
// Contract — the same @Roles() metadata RolesGuard reads:
//   @Roles(Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN) on a route means "these
//   roles always pass; anyone else must own the resource." The allow-list is
//   exact-match (no hierarchy), matching RolesGuard's @Roles() semantics.
//   Absent @Roles() metadata means NO role bypasses — everyone must own.
//
// Ownership lookup is driven by @OwnerLookup metadata (owner-lookup.decorator).
// The decorator stores an async function (prisma, id) => ownerId | null that
// the guard calls. Without @OwnerLookup the guard falls back to the original
// Article.authorId lookup for backward compatibility with /articles.
//
// A missing resource is a 404 (NotFoundException), not a 403: the caller
// failed to reference an existing resource, so "not found" is the truthful
// answer and it avoids leaking whether a resource exists.

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Role } from 'generated/prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import {
  OWNER_LOOKUP_KEY,
  type OwnerLookupFn,
} from '../decorators/owner-lookup.decorator';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { PrismaService } from '../../prisma/prisma.service';

type AuthenticatedRequest = Request & {
  user?: JwtPayload;
  params: Record<string, string>;
};

/** Default fallback: Article.authorId — keeps /articles working unchanged. */
const articleOwnerLookup: OwnerLookupFn = async (prisma, id) => {
  const article = await prisma.article.findUnique({
    where: { id },
    select: { authorId: true },
  });
  return article?.authorId ?? null;
};

@Injectable()
export class OwnerOrRolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, params } = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    if (!user) {
      return false;
    }

    const allowedRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (allowedRoles?.length && allowedRoles.includes(user.role)) {
      return true; // Editor/Admin/etc. bypass ownership entirely.
    }

    const lookup =
      this.reflector.getAllAndOverride<OwnerLookupFn>(OWNER_LOOKUP_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? articleOwnerLookup;

    const ownerId = await lookup(this.prisma, params.id);
    if (ownerId === null) {
      throw new NotFoundException('Resource not found');
    }

    return ownerId === user.sub;
  }
}
