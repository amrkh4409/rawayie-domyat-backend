// common/decorators/owner-lookup.decorator.ts
//
// Pairs with OwnerOrRolesGuard to generalize the ownership check beyond
// articles. The decorator stores an async lookup function in metadata that
// the guard calls to resolve the resource owner's user id.
//
// Usage:
//   @OwnerLookup(async (prisma, id) => {
//     const m = await prisma.media.findUnique({ where: { id }, select: { uploadedById: true } });
//     return m?.uploadedById ?? null;
//   })
//   @Delete(':id')
//   remove(...) { }
//
// Without @OwnerLookup the guard falls back to the original Article lookup
// for backward compatibility with the /articles module.

import { SetMetadata } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';

export const OWNER_LOOKUP_KEY = 'ownerLookup';

export type OwnerLookupFn = (
  prisma: PrismaService,
  id: string,
) => Promise<string | null>;

export const OwnerLookup = (fn: OwnerLookupFn) =>
  SetMetadata(OWNER_LOOKUP_KEY, fn);
