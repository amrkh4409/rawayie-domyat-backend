// common/decorators/current-user.decorator.ts
//
// Extracts the authenticated user from the request. JwtStrategy.validate()
// returns the verified JwtPayload and Passport attaches it to req.user, so
// a handler can do:
//
//   @Get('me')
//   me(@CurrentUser() user: JwtPayload) { ... }
//
// and optionally pull a single claim:
//
//   updateArticle(@CurrentUser('sub') userId: string) { ... }
//
// Without this, every handler would have to reach into req.user itself.
// The resolver is exported separately so the extraction logic is directly
// unit-testable (the decorator itself is only executed by Nest's runtime).

import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

type UserRequest = Request & { user?: JwtPayload };

export function resolveCurrentUser(
  ctx: ExecutionContext,
  data?: keyof JwtPayload,
): JwtPayload | JwtPayload[keyof JwtPayload] | undefined {
  const { user } = ctx.switchToHttp().getRequest<UserRequest>();
  return data ? user?.[data] : user;
}

export const CurrentUser = createParamDecorator(
  (data: keyof JwtPayload | undefined, ctx: ExecutionContext) =>
    resolveCurrentUser(ctx, data),
);
