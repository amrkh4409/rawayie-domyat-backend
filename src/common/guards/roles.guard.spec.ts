import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from 'generated/prisma/client';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { MIN_ROLE_KEY } from '../decorators/min-role.decorator';
import { RolesGuard } from './roles.guard';

const makeContext = (user?: JwtPayload): ExecutionContext =>
  ({
    getType: () => 'http',
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  }) as unknown as ExecutionContext;

const userWith = (role: Role): JwtPayload => ({
  sub: 'u1',
  email: 'a@b.com',
  role,
  tokenType: 'access',
});

describe('RolesGuard', () => {
  let metadata: Map<string, unknown>;
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: RolesGuard;

  beforeEach(() => {
    metadata = new Map();
    reflector = {
      getAllAndOverride: jest.fn((key: string) => metadata.get(key)),
    };
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  it('allows any authenticated caller when no role metadata is set', () => {
    expect(guard.canActivate(makeContext(userWith(Role.USER)))).toBe(true);
  });

  describe('@Roles() exact match', () => {
    beforeEach(() => {
      metadata.set(ROLES_KEY, [Role.EDITOR, Role.ADMIN]);
    });

    it('allows when the caller role is in the allow-list', () => {
      expect(guard.canActivate(makeContext(userWith(Role.EDITOR)))).toBe(true);
      expect(guard.canActivate(makeContext(userWith(Role.ADMIN)))).toBe(true);
    });

    it('denies when the caller role is not in the allow-list (exact match)', () => {
      // Exact-match on purpose: SUPER_ADMIN is NOT an implied EDITOR.
      expect(guard.canActivate(makeContext(userWith(Role.SUPER_ADMIN)))).toBe(
        false,
      );
      expect(guard.canActivate(makeContext(userWith(Role.USER)))).toBe(false);
    });
  });

  describe('@MinRole() hierarchy', () => {
    beforeEach(() => {
      metadata.set(MIN_ROLE_KEY, Role.ADMIN);
    });

    it('allows roles at or above the minimum', () => {
      expect(guard.canActivate(makeContext(userWith(Role.ADMIN)))).toBe(true);
      expect(guard.canActivate(makeContext(userWith(Role.SUPER_ADMIN)))).toBe(
        true,
      );
    });

    it('denies roles below the minimum', () => {
      expect(guard.canActivate(makeContext(userWith(Role.EDITOR)))).toBe(false);
      expect(guard.canActivate(makeContext(userWith(Role.USER)))).toBe(false);
    });
  });

  it('prefers @Roles() over @MinRole() when both are present', () => {
    metadata.set(ROLES_KEY, [Role.EDITOR]);
    metadata.set(MIN_ROLE_KEY, Role.ADMIN);

    // @Roles(EDITOR) is exact: a SUPER_ADMIN is not an EDITOR even though it
    // would clear the @MinRole(ADMIN) gate.
    expect(guard.canActivate(makeContext(userWith(Role.SUPER_ADMIN)))).toBe(
      false,
    );
    expect(guard.canActivate(makeContext(userWith(Role.EDITOR)))).toBe(true);
  });

  it('denies when there is no authenticated user', () => {
    metadata.set(ROLES_KEY, [Role.USER]);
    metadata.set(MIN_ROLE_KEY, Role.USER);

    expect(guard.canActivate(makeContext(undefined))).toBe(false);
  });
});
