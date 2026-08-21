import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from 'generated/prisma/client';
import { Public, IS_PUBLIC_KEY } from './public.decorator';
import { Roles, ROLES_KEY } from './roles.decorator';
import { MinRole, MIN_ROLE_KEY } from './min-role.decorator';
import { CurrentUser, resolveCurrentUser } from './current-user.decorator';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

describe('decorators', () => {
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
  });

  describe('@Public()', () => {
    it('marks a controller as public', () => {
      @Public()
      class PublicController {}

      expect(
        reflector.getAllAndOverride(IS_PUBLIC_KEY, [PublicController]),
      ).toBe(true);
    });
  });

  describe('@Roles()', () => {
    it('stores the allowed roles on a controller', () => {
      @Roles(Role.EDITOR, Role.ADMIN)
      class ModerateController {}

      expect(
        reflector.getAllAndOverride(ROLES_KEY, [ModerateController]),
      ).toEqual([Role.EDITOR, Role.ADMIN]);
    });
  });

  describe('@MinRole()', () => {
    it('stores the minimum role level on a controller', () => {
      @MinRole(Role.ADMIN)
      class AdminController {}

      expect(reflector.getAllAndOverride(MIN_ROLE_KEY, [AdminController])).toBe(
        Role.ADMIN,
      );
    });
  });

  describe('@CurrentUser()', () => {
    const user: JwtPayload = {
      sub: 'u1',
      email: 'a@b.com',
      role: Role.USER,
      tokenType: 'access',
    };

    const contextWithUser = (req: { user?: JwtPayload }): ExecutionContext =>
      ({
        switchToHttp: () => ({
          getRequest: () => req,
        }),
      }) as unknown as ExecutionContext;

    it('returns the whole user when no key is given', () => {
      expect(resolveCurrentUser(contextWithUser({ user }))).toEqual(user);
    });

    it('returns a single claim when a key is given', () => {
      expect(resolveCurrentUser(contextWithUser({ user }), 'sub')).toBe('u1');
    });

    it('returns undefined when the request has no user', () => {
      expect(resolveCurrentUser(contextWithUser({}))).toBeUndefined();
    });

    it('is a parameter decorator (usable as @CurrentUser())', () => {
      expect(typeof CurrentUser).toBe('function');
    });
  });
});
