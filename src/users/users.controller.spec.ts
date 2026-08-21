// users/users.controller.spec.ts
//
// Unit tests: the controller must forward the right args to UsersService,
// gate routes with the right metadata (@MinRole, @UseGuards(RolesGuard/
// CsrfGuard)), and apply ParseCuidPipe to :id params. Service-level
// authorization rules (self-targeting, ADMIN vs SUPER_ADMIN assignment) live
// in users.service.spec.ts; role-gating over HTTP is proven in
// users.integration.spec.ts.

import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { Role } from 'generated/prisma/client';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { MIN_ROLE_KEY } from '../common/decorators/min-role.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';

const detail = {
  id: 'c' + '0'.repeat(24),
  email: 'reader@example.com',
  name: 'Reader',
  role: Role.USER,
  avatarUrl: null,
  bio: null,
  isActive: true,
  isBanned: false,
  emailVerifiedAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

const actor: JwtPayload = {
  sub: 'admin-1',
  email: 'admin@example.com',
  role: Role.ADMIN,
  tokenType: 'access',
};

describe('UsersController', () => {
  let controller: UsersController;

  // Plain jest.Mock locals (not jest.Mocked<UsersService> members) so the
  // assertions don't trip @typescript-eslint/unbound-method.
  let getMe: jest.Mock;
  let updateMe: jest.Mock;
  let list: jest.Mock;
  let getDetail: jest.Mock;
  let changeRole: jest.Mock;
  let setBan: jest.Mock;
  let remove: jest.Mock;

  beforeEach(async () => {
    getMe = jest.fn();
    updateMe = jest.fn();
    list = jest.fn();
    getDetail = jest.fn();
    changeRole = jest.fn();
    setBan = jest.fn();
    remove = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: {
            getMe,
            updateMe,
            list,
            getDetail,
            changeRole,
            setBan,
            remove,
          },
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('GET /users/me calls getMe with the caller id', async () => {
    getMe.mockResolvedValue(detail);
    await expect(controller.me(actor)).resolves.toBe(detail);
    expect(getMe).toHaveBeenCalledWith('admin-1');
  });

  it('PATCH /users/me calls updateMe with the caller id and body', async () => {
    updateMe.mockResolvedValue(detail);
    const dto = { name: 'New Name' };
    await expect(controller.updateMe(actor, dto)).resolves.toBe(detail);
    expect(updateMe).toHaveBeenCalledWith('admin-1', dto);
  });

  it('GET /users calls list with the query', async () => {
    list.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 20,
      totalPages: 1,
    });
    const query = { page: 2, limit: 10, search: 'reader' };
    await expect(controller.list(query)).resolves.toBeDefined();
    expect(list).toHaveBeenCalledWith(query);
  });

  it('GET /users/:id calls getDetail with the parsed cuid', async () => {
    getDetail.mockResolvedValue(detail);
    const id = 'c' + '0'.repeat(24);
    await expect(controller.detail(id)).resolves.toBe(detail);
    expect(getDetail).toHaveBeenCalledWith(id);
  });

  it('PATCH /users/:id/role calls changeRole with actor, id and dto', async () => {
    changeRole.mockResolvedValue(detail);
    const id = 'c' + '0'.repeat(24);
    const dto = { role: Role.AUTHOR };
    await expect(controller.changeRole(actor, id, dto)).resolves.toBe(detail);
    expect(changeRole).toHaveBeenCalledWith(actor, id, dto);
  });

  it('PATCH /users/:id/ban calls setBan with actor, id and dto', async () => {
    setBan.mockResolvedValue(detail);
    const id = 'c' + '0'.repeat(24);
    const dto = { isBanned: true };
    await expect(controller.ban(actor, id, dto)).resolves.toBe(detail);
    expect(setBan).toHaveBeenCalledWith(actor, id, dto);
  });

  it('DELETE /users/:id calls remove and returns 204', async () => {
    remove.mockResolvedValue(undefined);
    const id = 'c' + '0'.repeat(24);
    await expect(controller.remove(actor, id)).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledWith(actor, id);
  });

  describe('route metadata', () => {
    // SetMetadata stores on the method function, so read through a Record
    // cast to avoid @typescript-eslint/unbound-method (see auth.controller.spec).
    const methodMetadata = (key: string, method: string): unknown => {
      const prototype = UsersController.prototype as unknown as Record<
        string,
        unknown
      >;
      return Reflect.getMetadata(key, prototype[method] as object);
    };
    const guardsFor = (method: string): unknown[] => {
      const guards = methodMetadata(GUARDS_METADATA, method);
      return Array.isArray(guards) ? guards : [];
    };

    it('requires ADMIN+ on the list, detail, role and ban routes', () => {
      for (const method of ['list', 'detail', 'changeRole', 'ban']) {
        expect(methodMetadata(MIN_ROLE_KEY, method)).toBe(Role.ADMIN);
      }
    });

    it('requires SUPER_ADMIN on the delete route', () => {
      expect(methodMetadata(MIN_ROLE_KEY, 'remove')).toBe(Role.SUPER_ADMIN);
    });

    it('leaves the /users/me routes role-free', () => {
      expect(methodMetadata(MIN_ROLE_KEY, 'me')).toBeUndefined();
      expect(methodMetadata(MIN_ROLE_KEY, 'updateMe')).toBeUndefined();
    });

    it('runs RolesGuard on every admin route', () => {
      for (const method of ['list', 'detail', 'changeRole', 'ban', 'remove']) {
        expect(guardsFor(method)).toContain(RolesGuard);
      }
    });

    it('runs CsrfGuard on the mutating routes', () => {
      for (const method of ['updateMe', 'changeRole', 'ban', 'remove']) {
        expect(guardsFor(method)).toContain(CsrfGuard);
      }
    });

    it('applies ParseCuidPipe to every :id param', () => {
      // Param-decorator metadata is defined on the class constructor keyed by
      // method name (not on the handler function like SetMetadata), and each
      // entry carries its own `pipes` array.
      const pipesFor = (method: string): unknown[] => {
        const routeArgs = Reflect.getMetadata(
          ROUTE_ARGS_METADATA,
          UsersController,
          method,
        ) as Record<string, { pipes?: unknown[] }> | undefined;
        return Object.values(routeArgs ?? {}).flatMap(
          (entry) => entry.pipes ?? [],
        );
      };

      for (const method of ['detail', 'changeRole', 'ban', 'remove']) {
        expect(pipesFor(method)).toContain(ParseCuidPipe);
      }
    });
  });
});
