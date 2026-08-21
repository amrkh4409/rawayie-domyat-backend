// auth/strategies/refresh-jwt.strategy.ts
//
// Used only by the /auth/refresh endpoint. Extracts the refresh token from
// the refresh_token HttpOnly cookie and verifies it against the refresh
// secret. Refresh token rotation/reuse-detection lives in AuthService, not
// here — this strategy only authenticates the cookie's bearer.

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { cookieTokenExtractor } from './cookie-token.extractor';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';

@Injectable()
export class RefreshJwtStrategy extends PassportStrategy(
  Strategy,
  'jwt-refresh',
) {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: cookieTokenExtractor('refresh_token'),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('jwt.refreshSecret')!,
    });
  }

  validate(payload: JwtPayload): JwtPayload {
    if (payload.tokenType !== 'refresh') {
      throw new UnauthorizedException('Invalid token type');
    }
    return payload;
  }
}
