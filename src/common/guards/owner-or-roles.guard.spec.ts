import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from 'generated/prisma/client';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { OWNER_LOOKUP_KEY } from '../decorators/owner-lookup.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { OwnerOrRolesGuard } from './owner-or-roles.guard';

const ID = 'carticle0000000000000000';

const makeContext = (
  user: JwtPayload | undefined,
  id: string = ID,
): ExecutionContext =>
  ({
    getType: () => 'http',
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user, params: { id } }),
    }),
  }) as unknown as ExecutionContext;

const userWith = (role: Role, sub = 'u1'): JwtPayload => ({
  sub,
  email: 'a@b.com',
  role,
  tokenType: 'access',
});

const articleByAuthor = jest.fn();

const prisma = {
  article: {
    findUnique: articleByAuthor,
  },
} as unknown as PrismaService;

describe('OwnerOrRolesGuard', () => {
  let metadata: Map<string, unknown>;
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: OwnerOrRolesGuard;

  beforeEach(() => {
    metadata = new Map();
    reflector = {
      getAllAndOverride: jest.fn((key: string) => metadata.get(key)),
    };
    guard = new OwnerOrRolesGuard(reflector as unknown as Reflector, prisma);
    articleByAuthor.mockReset();
    articleByAuthor.mockResolvedValue({ authorId: 'u1' });
  });

  it('denies when there is no authenticated user', async () => {
    metadata.set(ROLES_KEY, [Role.EDITOR]);
    await expect(guard.canActivate(makeContext(undefined))).resolves.toBe(
      false,
    );
    expect(articleByAuthor).not.toHaveBeenCalled();
  });

  describe('with @Roles() metadata (bypass list)', () => {
    beforeEach(() => {
      metadata.set(ROLES_KEY, [Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN]);
    });

    it('allows an allowed role without touching the database', async () => {
      await expect(
        guard.canActivate(makeContext(userWith(Role.EDITOR))),
      ).resolves.toBe(true);
      expect(articleByAuthor).not.toHaveBeenCalled();
    });

    it('denies an allowed-role caller who is not the author', async () => {
      articleByAuthor.mockResolvedValue({ authorId: 'someone-else' });

      await expect(
        guard.canActivate(makeContext(userWith(Role.USER))),
      ).resolves.toBe(false);
    });

    it('allows the owner when their role is not in the bypass list', async () => {
      await expect(
        guard.canActivate(makeContext(userWith(Role.AUTHOR))),
      ).resolves.toBe(true);
    });

    it('denies a non-owner who is not in the bypass list', async () => {
      articleByAuthor.mockResolvedValue({ authorId: 'someone-else' });

      await expect(
        guard.canActivate(makeContext(userWith(Role.AUTHOR))),
      ).resolves.toBe(false);
    });
  });

  describe('without @Roles() metadata', () => {
    it('requires ownership for every role, including high ones', async () => {
      await expect(
        guard.canActivate(makeContext(userWith(Role.AUTHOR))),
      ).resolves.toBe(true);

      articleByAuthor.mockResolvedValue({ authorId: 'someone-else' });
      await expect(
        guard.canActivate(makeContext(userWith(Role.SUPER_ADMIN))),
      ).resolves.toBe(false);
    });
  });

  it('throws NotFoundException when the resource does not exist', async () => {
    articleByAuthor.mockResolvedValue(null);

    await expect(
      guard.canActivate(makeContext(userWith(Role.AUTHOR))),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('looks the article up by the route :id, selecting only authorId', async () => {
    await guard.canActivate(
      makeContext(userWith(Role.AUTHOR), 'cid9876543210'),
    );

    expect(articleByAuthor).toHaveBeenCalledWith({
      where: { id: 'cid9876543210' },
      select: { authorId: true },
    });
  });

  describe('with @OwnerLookup metadata', () => {
    const mediaLookup = jest.fn();
    const MEDIA_ID = 'cmedia0000000000000000';

    beforeEach(() => {
      metadata.set(OWNER_LOOKUP_KEY, mediaLookup);
      mediaLookup.mockReset();
      mediaLookup.mockResolvedValue('u1');
    });

    it('uses the custom lookup instead of the article fallback', async () => {
      await guard.canActivate(makeContext(userWith(Role.AUTHOR), MEDIA_ID));

      expect(mediaLookup).toHaveBeenCalledWith(prisma, MEDIA_ID);
      expect(articleByAuthor).not.toHaveBeenCalled();
    });

    it('allows the owner via custom lookup', async () => {
      await expect(
        guard.canActivate(makeContext(userWith(Role.AUTHOR), MEDIA_ID)),
      ).resolves.toBe(true);
    });

    it('denies a non-owner via custom lookup', async () => {
      mediaLookup.mockResolvedValue('someone-else');

      await expect(
        guard.canActivate(makeContext(userWith(Role.AUTHOR), MEDIA_ID)),
      ).resolves.toBe(false);
    });

    it('throws NotFoundException when custom lookup returns null', async () => {
      mediaLookup.mockResolvedValue(null);

      await expect(
        guard.canActivate(makeContext(userWith(Role.AUTHOR), MEDIA_ID)),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
