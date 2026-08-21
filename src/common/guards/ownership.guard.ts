// common/guards/ownership.guard.ts
//
// Pure ownership guard — no role bypass. Reads @OwnedResource metadata to
// determine which Prisma model and owner field to check, then compares the
// resource owner's userId to the caller's sub.
//
// If @OwnedResource is absent the guard is a no-op (returns true), so it
// can safely sit in a shared guard pipeline without breaking routes that
// don't need an ownership check.
//
// For routes that need role bypass (EDITOR+ can access any resource),
// use OwnerOrRolesGuard with @OwnerLookup instead.

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { PrismaService } from '../../prisma/prisma.service';
import {
  OWNED_RESOURCE_KEY,
  type OwnedResourceConfig,
} from '../decorators/owned-resource.decorator';

type AuthenticatedRequest = Request & {
  user?: JwtPayload;
  params: Record<string, string>;
};

@Injectable()
export class OwnershipGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const config = this.reflector.getAllAndOverride<OwnedResourceConfig>(
      OWNED_RESOURCE_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!config) {
      return true; // No @OwnedResource → nothing to check here.
    }

    const { user, params } = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    if (!user) {
      return false;
    }

    const id = params[config.idParam ?? 'id'];
    const model = this.prisma[config.model] as unknown as {
      findUnique: (args: {
        where: { id: string };
        select: Record<string, true>;
      }) => Promise<Record<string, unknown> | null>;
    };

    const resource = await model.findUnique({
      where: { id },
      select: { [config.ownerField]: true },
    });

    if (!resource) {
      throw new NotFoundException(`${config.model} not found`);
    }

    return resource[config.ownerField] === user.sub;
  }
}
