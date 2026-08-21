import { Response } from 'express';
import { sign } from 'jsonwebtoken';
import {
  setAuthCookies,
  clearAuthCookies,
  generateCsrfToken,
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
} from './cookies';

describe('setAuthCookies', () => {
  const accessToken = sign({}, 'test-secret', { expiresIn: '1h' });
  const refreshToken = sign({}, 'test-secret', { expiresIn: '30d' });
  const csrfToken = 'csrf-random';

  let cookie: jest.Mock;
  let res: Response;

  beforeEach(() => {
    cookie = jest.fn();
    res = { cookie } as unknown as Response;
    delete process.env.NODE_ENV;
  });

  const findOptions = (name: string): Record<string, unknown> => {
    const calls = cookie.mock.calls as Array<
      [string, string, Record<string, unknown>]
    >;
    const call = calls.find(([cookieName]) => cookieName === name);
    expect(call).toBeDefined();
    return call![2];
  };

  it('sets the three cookies with the §4.2/§4.3 attributes', () => {
    setAuthCookies(res, { accessToken, refreshToken, csrfToken });

    expect(cookie).toHaveBeenCalledTimes(3);
    expect(cookie).toHaveBeenCalledWith(ACCESS_TOKEN_COOKIE, accessToken, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: expect.any(Number) as number,
    });
    expect(cookie).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE, refreshToken, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: expect.any(Number) as number,
    });
    expect(cookie).toHaveBeenCalledWith(CSRF_TOKEN_COOKIE, csrfToken, {
      httpOnly: false,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: expect.any(Number) as number,
    });
  });

  it('defaults to Secure cookies in production', () => {
    process.env.NODE_ENV = 'production';

    setAuthCookies(res, { accessToken, refreshToken, csrfToken });

    expect(findOptions(ACCESS_TOKEN_COOKIE).secure).toBe(true);
    expect(findOptions(REFRESH_TOKEN_COOKIE).secure).toBe(true);
    expect(findOptions(CSRF_TOKEN_COOKIE).secure).toBe(true);
  });

  it('allows explicit secure / sameSite overrides', () => {
    setAuthCookies(
      res,
      { accessToken, refreshToken, csrfToken },
      {
        secure: true,
        sameSite: 'strict',
      },
    );

    expect(findOptions(ACCESS_TOKEN_COOKIE)).toEqual(
      expect.objectContaining({ secure: true, sameSite: 'strict' }),
    );
  });

  it('derives each cookie lifetime from the token exp claim', () => {
    setAuthCookies(res, { accessToken, refreshToken, csrfToken });

    const accessMaxAge = findOptions(ACCESS_TOKEN_COOKIE).maxAge as number;
    const refreshMaxAge = findOptions(REFRESH_TOKEN_COOKIE).maxAge as number;
    const csrfMaxAge = findOptions(CSRF_TOKEN_COOKIE).maxAge as number;

    expect(accessMaxAge).toBeGreaterThan(59 * 60 * 1000);
    expect(accessMaxAge).toBeLessThanOrEqual(60 * 60 * 1000);
    expect(refreshMaxAge).toBeGreaterThan(29 * 24 * 60 * 60 * 1000);
    expect(refreshMaxAge).toBeLessThanOrEqual(30 * 24 * 60 * 60 * 1000);
    // csrf_token mirrors the access token's remaining lifetime
    expect(csrfMaxAge).toBe(accessMaxAge);
  });

  it('fails loudly when a token has no exp claim', () => {
    const noExpToken = sign({}, 'test-secret');

    expect(() =>
      setAuthCookies(res, {
        accessToken: noExpToken,
        refreshToken,
        csrfToken,
      }),
    ).toThrow('no exp claim');
  });

  it('fails loudly on a malformed token', () => {
    expect(() =>
      setAuthCookies(res, {
        accessToken: 'not-a-jwt',
        refreshToken,
        csrfToken,
      }),
    ).toThrow('no exp claim');
  });
});

describe('clearAuthCookies', () => {
  let clearCookie: jest.Mock;
  let res: Response;

  beforeEach(() => {
    clearCookie = jest.fn();
    res = { clearCookie } as unknown as Response;
    delete process.env.NODE_ENV;
  });

  it('expires all three auth cookies with matching attributes', () => {
    clearAuthCookies(res);

    expect(clearCookie).toHaveBeenCalledTimes(3);
    expect(clearCookie).toHaveBeenCalledWith(ACCESS_TOKEN_COOKIE, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
    expect(clearCookie).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
    // csrf_token is NOT httpOnly — mirror its setAuthCookies() attribute.
    expect(clearCookie).toHaveBeenCalledWith(CSRF_TOKEN_COOKIE, {
      httpOnly: false,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
  });

  it('uses Secure cookies when in production', () => {
    process.env.NODE_ENV = 'production';

    clearAuthCookies(res);

    const calls = clearCookie.mock.calls as Array<
      [string, Record<string, unknown>]
    >;
    for (const [, options] of calls) {
      expect(options.secure).toBe(true);
    }
  });
});

describe('generateCsrfToken', () => {
  it('returns a fresh, unpredictable base64url value each call', () => {
    const first = generateCsrfToken();
    const second = generateCsrfToken();

    expect(first).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    expect(first).not.toBe(second);
  });
});
