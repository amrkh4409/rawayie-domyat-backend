// common/decorators/owned-resource.decorator.ts
//
// Declarative ownership metadata for OwnershipGuard. The guard reads this
// config and does a single Prisma findUnique to verify the caller owns the
// resource. Simpler than @OwnerLookup for the common case where ownership
// lives on a single column — no async function needed.
//
// Usage:
//   @OwnedResource({ model: 'comment', ownerField: 'authorId' })
//   @UseGuards(OwnershipGuard, CsrfGuard)
//   @Patch(':id')
//   update(...) { }
//
// For routes that also need role bypass (@Roles()), use OwnerOrRolesGuard
// with @OwnerLookup instead — the two guards answer different questions.

import { SetMetadata } from '@nestjs/common';

export const OWNED_RESOURCE_KEY = 'ownedResource';

export interface OwnedResourceConfig {
  model: 'article' | 'comment' | 'media' | 'notification' | 'bookmark';
  ownerField: string;
  idParam?: string;
}

export const OwnedResource = (config: OwnedResourceConfig) =>
  SetMetadata(OWNED_RESOURCE_KEY, config);
