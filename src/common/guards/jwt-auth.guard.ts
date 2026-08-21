// common/guards/jwt-auth.guard.ts
//
// The app's default authentication guard, designed to run globally
// (register as APP_GUARD). It extends the 'jwt' Passport strategy (see
// auth/strategies/jwt.strategy.ts), which extracts the access token from the
// access_token HttpOnly cookie OR the Authorization: Bearer header, verifies
// signature + expiry, and attaches the JwtPayload to req.user.
//
// Everything is protected by default. Handlers/controllers opt out with
// @Public() (see common/decorators/public.decorator.ts) — e.g. /auth/login,
// /auth/register, /auth/refresh, and public read endpoints. The @Public()
// flag is looked up on both the handler and the class (getAllAndOverride),
// so one decorator on a controller makes every route in it public.
//
// Requests to a protected route without a valid token are rejected by the
// underlying Passport strategy with 401 before the handler runs.

import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    return super.canActivate(context) as boolean | Promise<boolean>;
  }
}
