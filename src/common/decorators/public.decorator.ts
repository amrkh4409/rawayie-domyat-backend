// common/decorators/public.decorator.ts
//
// Route marker that opts a handler OUT of JwtAuthGuard's authentication.
// JwtAuthGuard is meant to run globally and require a valid access token by
// default; any handler (or whole controller) annotated @Public() is skipped
// entirely — no token parsed, no 401 thrown. Used for /auth/login,
// /auth/register, /auth/refresh, and all public read endpoints.
//
// Implementation note: this only writes a metadata flag; the guard decides
// what to do with it (see common/guards/jwt-auth.guard.ts). The key is
// exported so the guard references it instead of a magic string.

import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
