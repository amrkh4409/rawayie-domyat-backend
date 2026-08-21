// auth/guards/refresh-jwt.guard.ts
//
// Passport guard for the 'jwt-refresh' strategy. Used ONLY by POST
// /auth/refresh, which is marked @Public() so the global JwtAuthGuard steps
// aside — refresh's whole purpose is to run when the access token has
// EXPIRED, so it must not be required here. This guard instead authenticates
// the refresh_token cookie (RefreshJwtStrategy verifies signature + expiry
// + tokenType === 'refresh') and attaches the payload to req.user.

import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class RefreshJwtGuard extends AuthGuard('jwt-refresh') {}
