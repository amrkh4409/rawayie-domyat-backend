// auth/cookies.ts
//
// Central place for the auth cookie attributes mandated by §4.2/§4.3 of the
// plan:
//   - access_token / refresh_token: HttpOnly, Secure, SameSite=Lax —
//     inaccessible to JS, so XSS can't exfiltrate them
//   - csrf_token: NOT HttpOnly (double-submit pattern, §4.3) — the frontend
//     reads it via JS and echoes it back on the X-CSRF-Token header for every
//     mutating request
//
// Cookie names must stay in sync with cookie-token.extractor.ts
// (access_token / refresh_token) and the Swagger addCookieAuth('access_token')
// declaration in main.ts.
//
// maxAge is derived from each token's `exp` claim so the cookie lifetime
// always tracks the signed token's real expiry (refresh tokens are
// long-lived per §4.2) without duplicating the TTL config anywhere.

import { randomBytes } from 'crypto';
import { Response } from 'express';
import { decode } from 'jsonwebtoken';

export interface AuthCookiesPayload {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}

export interface SetAuthCookiesOptions {
  /** `Secure` flag. Defaults to `NODE_ENV === 'production'`; dev runs over http://localhost. */
  secure?: boolean;
  /** Defaults to `lax` per §4.3 (baseline CSRF defense); override with `strict` if UX allows. */
  sameSite?: 'lax' | 'strict' | 'none';
}

export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';
export const CSRF_TOKEN_COOKIE = 'csrf_token';

export function setAuthCookies(
  res: Response,
  { accessToken, refreshToken, csrfToken }: AuthCookiesPayload,
  options: SetAuthCookiesOptions = {},
): void {
  const secure = options.secure ?? process.env.NODE_ENV === 'production';
  const sameSite = options.sameSite ?? 'lax';

  res.cookie(ACCESS_TOKEN_COOKIE, accessToken, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: tokenMaxAge(accessToken),
  });
  res.cookie(REFRESH_TOKEN_COOKIE, refreshToken, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: tokenMaxAge(refreshToken),
  });
  // csrf_token mirrors the access token's lifetime — it only needs to be
  // valid while the access token it protects is, and refresh re-issues it.
  res.cookie(CSRF_TOKEN_COOKIE, csrfToken, {
    httpOnly: false,
    secure,
    sameSite,
    path: '/',
    maxAge: tokenMaxAge(accessToken),
  });
}

/**
 * Fresh unpredictable value for the double-submit csrf_token cookie (§4.3).
 * The server never stores or signs it — the frontend reads it from the cookie
 * and echoes it on X-CSRF-Token, and CsrfGuard compares the two. Any value
 * that an attacker can't guess is fine; this is just 256 bits of CSPRNG.
 */
export function generateCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Expires all three auth cookies. Used by logout/logout-all so a token that
 * has been revoked server-side is also dead client-side. Attributes must
 * mirror setAuthCookies() (path/secure/sameSite) or the browser won't clear
 * them — clearCookie only matches cookies by name+path.
 */
export function clearAuthCookies(
  res: Response,
  options: SetAuthCookiesOptions = {},
): void {
  const secure = options.secure ?? process.env.NODE_ENV === 'production';
  const sameSite = options.sameSite ?? 'lax';

  res.clearCookie(ACCESS_TOKEN_COOKIE, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
  });
  res.clearCookie(REFRESH_TOKEN_COOKIE, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
  });
  res.clearCookie(CSRF_TOKEN_COOKIE, {
    httpOnly: false,
    secure,
    sameSite,
    path: '/',
  });
}

/**
 * Remaining lifetime in milliseconds for a signed token, read off its `exp`
 * claim. Callers only ever pass freshly signed tokens, so a missing/opaque
 * `exp` is a programming error — fail loudly rather than set a dead cookie.
 */
function tokenMaxAge(token: string): number {
  const payload = decode(token) as { exp?: number } | null;
  if (!payload?.exp) {
    throw new Error('Cannot set cookie: signed token has no exp claim');
  }
  return payload.exp * 1000 - Date.now();
}
