// common/guards/csrf.guard.ts
//
// Double-submit-cookie CSRF defense (§4.3 of the plan). The frontend reads
// the non-HttpOnly csrf_token cookie issued by setAuthCookies() and echoes
// it back on the X-CSRF-Token header for every state-changing request; this
// guard compares the two.
//
// It is deliberately scoped to where a CSRF attack could actually land:
//   - GET/HEAD/OPTIONS are skipped — they change nothing, and cross-site
//     reads are already blocked by SameSite=Lax + the CORS allow-list.
//   - Bearer-authenticated requests are skipped entirely — no cookie is
//     involved, so there is nothing for a cross-site request to smuggle.
//     This is the reserved path for a future mobile/API client (§4.3).
//   - Everything else must present matching cookie + header values, compared
//     timing-safely (timingSafeEqual) so an attacker can't probe the token
//     byte-by-byte via response timing.
//
// Relies on cookie-parser (mounted in main.ts) populating request.cookies.

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';

export const CSRF_COOKIE_NAME = 'csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';
// Only truly read-only methods skip the check. DELETE/PATCH/PUT/POST all
// mutate state, so a cross-site request using any of them must prove the
// double-submit token.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & { cookies?: Record<string, unknown> }>();

    if (SAFE_METHODS.has(request.method)) {
      return true;
    }
    if (this.isBearerAuthenticated(request)) {
      return true;
    }

    const cookie: unknown = request.cookies?.[CSRF_COOKIE_NAME];
    const header = request.headers[CSRF_HEADER_NAME];

    if (
      typeof cookie !== 'string' ||
      typeof header !== 'string' ||
      !this.safeEqual(cookie, header)
    ) {
      throw new ForbiddenException('CSRF token mismatch');
    }
    return true;
  }

  private isBearerAuthenticated(request: Request): boolean {
    const authorization = request.headers?.authorization;
    return (
      typeof authorization === 'string' && authorization.startsWith('Bearer ')
    );
  }

  private safeEqual(a: string, b: string): boolean {
    const aBuf = Buffer.from(a);
    const bBuf = Buffer.from(b);
    return aBuf.length === bBuf.length && timingSafeEqual(aBuf, bBuf);
  }
}
