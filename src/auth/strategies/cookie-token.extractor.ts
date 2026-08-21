// auth/strategies/cookie-token.extractor.ts
//
// Passport-jwt `jwtFromRequest` extractor factory. Reads a named cookie
// (access_token / refresh_token) instead of the default Authorization
// header, per §4.2 of the plan (HttpOnly cookies for the Next.js app).
// Requires cookie-parser (mounted in main.ts) so req.cookies is populated.

import { Request } from 'express';

export const cookieTokenExtractor =
  (cookieName: string) =>
  (req: Request): string | null => {
    const cookies: Record<string, unknown> =
      (req as Request & { cookies: Record<string, unknown> }).cookies ?? {};
    const token = cookies[cookieName];
    return typeof token === 'string' ? token : null;
  };
