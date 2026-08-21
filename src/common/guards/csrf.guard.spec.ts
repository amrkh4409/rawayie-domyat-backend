import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Request } from 'express';
import { CsrfGuard, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from './csrf.guard';

const makeContext = (req: Partial<Request>): ExecutionContext =>
  ({
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  }) as unknown as ExecutionContext;

describe('CsrfGuard', () => {
  let guard: CsrfGuard;

  beforeEach(() => {
    guard = new CsrfGuard();
  });

  it('skips read-only methods entirely', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(guard.canActivate(makeContext({ method, cookies: {} }))).toBe(
        true,
      );
    }
  });

  it('enforces the token on every state-changing method (POST/PUT/PATCH/DELETE)', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(() =>
        guard.canActivate(makeContext({ method, cookies: {}, headers: {} })),
      ).toThrow(ForbiddenException);
    }
  });

  it('skips Bearer-authenticated requests (no cookie in play)', () => {
    const ctx = makeContext({
      method: 'POST',
      headers: { authorization: 'Bearer some-access-token' },
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows a state-changing request with matching cookie + header', () => {
    const token = 'csrf-123';
    const ctx = makeContext({
      method: 'POST',
      cookies: { [CSRF_COOKIE_NAME]: token },
      headers: { [CSRF_HEADER_NAME]: token },
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('rejects when cookie and header values differ', () => {
    const ctx = makeContext({
      method: 'POST',
      cookies: { [CSRF_COOKIE_NAME]: 'cookie-value' },
      headers: { [CSRF_HEADER_NAME]: 'header-value' },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects when the csrf cookie is missing', () => {
    const ctx = makeContext({
      method: 'POST',
      headers: { [CSRF_HEADER_NAME]: 'value' },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects when the X-CSRF-Token header is missing', () => {
    const ctx = makeContext({
      method: 'POST',
      headers: {},
      cookies: { [CSRF_COOKIE_NAME]: 'value' },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects when the header arrives as a non-string (duplicated)', () => {
    const ctx = makeContext({
      method: 'POST',
      cookies: { [CSRF_COOKIE_NAME]: 'value' },
      headers: { [CSRF_HEADER_NAME]: ['value', 'other'] },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
