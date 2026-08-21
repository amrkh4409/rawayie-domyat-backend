// auth/auth.controller.spec.ts
//
// Unit tests for the /auth endpoints. AuthService is fully mocked — these
// tests pin down the controller's job: call the right service method, set or
// clear the right cookies, and return the safe payload. Route metadata
// (what @Public()/@Throttle() actually attached) is asserted directly via
// Reflect so the security wiring can't silently drift.

import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { Request, Response } from 'express';
import { sign } from 'jsonwebtoken';
import { Role, Locale } from 'generated/prisma/client';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';
import {
  AUTH_FORGOT_PASSWORD_THROTTLE,
  AUTH_LOGIN_THROTTLE,
  AUTH_REGISTER_THROTTLE,
  AUTH_REFRESH_THROTTLE,
} from '../config/throttle.config';

const safeUser = {
  id: 'u1',
  email: 'reader@example.com',
  name: 'Reader',
  role: Role.USER,
  avatarUrl: null,
};
// Real signed tokens — setAuthCookies() derives cookie lifetimes from each
// token's `exp` claim, so the mocks must carry one.
const tokens = {
  accessToken: sign({}, 'test-secret', { expiresIn: '1h' }),
  refreshToken: sign({}, 'test-secret', { expiresIn: '30d' }),
};
const payload: JwtPayload = {
  sub: 'u1',
  email: 'reader@example.com',
  role: Role.USER,
  tokenType: 'access',
};

function makeRequest(
  cookies: Record<string, unknown> = {},
): Request & { cookies?: Record<string, unknown> } {
  return {
    cookies,
    ip: '203.0.113.1',
    headers: { 'user-agent': 'jest-agent' },
    // resolveRequestLocale() reads ConfigService off request.app; without a
    // stub it throws. Returning undefined makes defaultLocaleFrom() fall
    // back to AR — the same outcome as a request with no locale hints.
    app: { get: () => undefined },
  } as unknown as Request & { cookies?: Record<string, unknown> };
}

// What AuthController.requestContext() derives from makeRequest(): ip and
// user-agent come straight off the mock, locale resolves to the default (AR)
// because the request carries no ?locale= / Accept-Language hints.
const expectedContext = {
  ip: '203.0.113.1',
  userAgent: 'jest-agent',
  locale: Locale.AR,
};

describe('AuthController', () => {
  let controller: AuthController;

  // Plain jest.Mock variables rather than jest.Mocked<AuthService> members so
  // assertions don't trip @typescript-eslint/unbound-method.
  let register: jest.Mock;
  let login: jest.Mock;
  let refresh: jest.Mock;
  let logout: jest.Mock;
  let logoutAll: jest.Mock;
  let verifyEmail: jest.Mock;
  let forgotPassword: jest.Mock;
  let resetPassword: jest.Mock;
  let getProfile: jest.Mock;
  let cookie: jest.Mock;
  let clearCookie: jest.Mock;
  let res: Response;

  beforeEach(async () => {
    register = jest.fn();
    login = jest.fn();
    refresh = jest.fn();
    logout = jest.fn();
    logoutAll = jest.fn();
    verifyEmail = jest.fn();
    forgotPassword = jest.fn();
    resetPassword = jest.fn();
    getProfile = jest.fn();
    cookie = jest.fn();
    clearCookie = jest.fn();
    res = { cookie, clearCookie } as unknown as Response;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: {
            register,
            login,
            refresh,
            logout,
            logoutAll,
            verifyEmail,
            forgotPassword,
            resetPassword,
            getProfile,
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('registers a user and issues the auth cookies', async () => {
    register.mockResolvedValue({ user: safeUser, tokens });
    const dto = {
      name: 'Reader',
      email: 'reader@example.com',
      password: 'password1',
    };

    const result = await controller.register(dto, makeRequest(), res);

    expect(register).toHaveBeenCalledWith(dto, expectedContext);
    expect(cookie).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ user: safeUser });
  });

  it('logs in with request context and issues the auth cookies', async () => {
    login.mockResolvedValue({ user: safeUser, tokens });
    const dto = {
      email: 'reader@example.com',
      password: 'password1',
    };
    const req = makeRequest();

    const result = await controller.login(dto, req, res);

    expect(login).toHaveBeenCalledWith(dto, expectedContext);
    expect(cookie).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ user: safeUser });
  });

  it('rotates the refresh token from the cookie and re-issues cookies', async () => {
    refresh.mockResolvedValue({ user: safeUser, tokens });
    const req = makeRequest({ refresh_token: 'refresh-token' });

    const result = await controller.refresh(req, res);

    expect(refresh).toHaveBeenCalledWith('refresh-token', expectedContext);
    expect(cookie).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ user: safeUser });
  });

  it('rejects refresh when the refresh-token cookie is missing', async () => {
    const req = makeRequest();

    await expect(controller.refresh(req, res)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('revokes the presented refresh token and clears the cookies', async () => {
    const req = makeRequest({ refresh_token: 'refresh-token' });

    await controller.logout(req, res);

    expect(logout).toHaveBeenCalledWith('refresh-token');
    expect(clearCookie).toHaveBeenCalledTimes(3);
  });

  it('clears cookies even when logout has no refresh token to revoke', async () => {
    const req = makeRequest();

    await controller.logout(req, res);

    expect(logout).not.toHaveBeenCalled();
    expect(clearCookie).toHaveBeenCalledTimes(3);
  });

  it('revokes every refresh token for the current user and clears cookies', async () => {
    await controller.logoutAll(payload, res);

    expect(logoutAll).toHaveBeenCalledWith('u1');
    expect(clearCookie).toHaveBeenCalledTimes(3);
  });

  it('confirms the email with the verification token', async () => {
    const dto = { token: 'verify-token' };

    await controller.verifyEmail(dto);

    expect(verifyEmail).toHaveBeenCalledWith(dto);
  });

  it('requests a password reset silently', async () => {
    const dto = { email: 'reader@example.com' };

    await controller.forgotPassword(dto, makeRequest());

    expect(forgotPassword).toHaveBeenCalledWith(dto, expectedContext);
  });

  it('resets the password with the reset token', async () => {
    const dto = { token: 'reset-token', newPassword: 'newpassword1' };

    await controller.resetPassword(dto);

    expect(resetPassword).toHaveBeenCalledWith(dto);
  });

  it('returns the fresh profile for /auth/me', async () => {
    getProfile.mockResolvedValue(safeUser);

    await expect(controller.me(payload)).resolves.toEqual(safeUser);
    expect(getProfile).toHaveBeenCalledWith('u1');
  });

  describe('route metadata', () => {
    // SetMetadata on a method stores on the function itself, so read from
    // AuthController.prototype[method] — resolved through a Record cast to
    // avoid @typescript-eslint/unbound-method on a method reference.
    const methodMetadata = (key: string, method: string): unknown => {
      const prototype = AuthController.prototype as unknown as Record<
        string,
        unknown
      >;
      return Reflect.getMetadata(key, prototype[method] as object);
    };

    it('marks the unauthenticated flows @Public() and keeps the rest protected', () => {
      const publicRoutes = [
        'register',
        'login',
        'refresh',
        'verifyEmail',
        'forgotPassword',
        'resetPassword',
      ];
      for (const method of publicRoutes) {
        expect(
          methodMetadata(IS_PUBLIC_KEY, method) as boolean | undefined,
        ).toBe(true);
      }

      const protectedRoutes = ['logout', 'logoutAll', 'me'];
      for (const method of protectedRoutes) {
        expect(
          methodMetadata(IS_PUBLIC_KEY, method) as boolean | undefined,
        ).toBeUndefined();
      }
    });

    it('applies the strict §4.5 rate-limit tier to the four sensitive routes', () => {
      const limit = (method: string): number | undefined =>
        methodMetadata('THROTTLER:LIMITdefault', method) as number | undefined;
      const ttl = (method: string): number | undefined =>
        methodMetadata('THROTTLER:TTLdefault', method) as number | undefined;

      expect(limit('register')).toBe(AUTH_REGISTER_THROTTLE.limit);
      expect(limit('login')).toBe(AUTH_LOGIN_THROTTLE.limit);
      expect(limit('refresh')).toBe(AUTH_REFRESH_THROTTLE.limit);
      expect(limit('forgotPassword')).toBe(AUTH_FORGOT_PASSWORD_THROTTLE.limit);

      expect(ttl('login')).toBe(AUTH_LOGIN_THROTTLE.ttl);

      // verify/reset stay on the global default — no @Throttle() override.
      expect(limit('verifyEmail')).toBeUndefined();
      expect(limit('resetPassword')).toBeUndefined();
    });
  });
});
