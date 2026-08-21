// auth/strategies/jwt.strategy.ts
//
// Default strategy for access-protected routes (used via
// @UseGuards(AuthGuard('jwt'))). Extracts the access token from the
// access_token HttpOnly cookie (the browser path) OR the standard
// `Authorization: Bearer <token>` header (API/mobile clients — plan §6.1:
// "sent as Authorization: Bearer or read from HttpOnly cookie (support both
// for API clients and browser SSR)"). Verifies signature + expiry and
// attaches the validated payload to req.user.
//
// Cookie is tried first so a browser session keeps working even if the
// request also carries a header; a Bearer-only request (no cookies) has no
// CSRF surface and is skipped by CsrfGuard (plan §3.6).

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { Request } from 'express';
import { cookieTokenExtractor } from './cookie-token.extractor';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';

const BEARER_PREFIX = 'Bearer ';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: (req: Request) => {
        const fromCookie = cookieTokenExtractor('access_token')(req);
        if (fromCookie) {
          return fromCookie;
        }
        const authorization = req.headers?.authorization;
        if (
          typeof authorization === 'string' &&
          authorization.startsWith(BEARER_PREFIX)
        ) {
          return authorization.slice(BEARER_PREFIX.length);
        }
        return null;
      },
      ignoreExpiration: false,
      secretOrKey: config.get<string>('jwt.accessSecret')!,
    });
  }

  validate(payload: JwtPayload): JwtPayload {
    if (payload.tokenType !== 'access') {
      throw new UnauthorizedException('Invalid token type');
    }
    return payload;
  }
}
