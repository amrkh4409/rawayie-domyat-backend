// users/users.service.spec.ts
//
// Unit tests for the /users business rules (§6.2): profile self-service,
// paginated admin list/search, and the permission matrix —
//   - role change: ADMIN may assign ≤ EDITOR; only SUPER_ADMIN assigns
//     ADMIN/SUPER_ADMIN; nobody changes their own role
//   - ban: ADMIN+ but ADMIN cannot ban a SUPER_ADMIN; nobody bans themselves
//   - delete: SUPER_ADMIN only; nobody deletes themselves; anonymize + soft
//     delete
// plus the audit-log writes and refresh-token revocation that accompany
// privileged changes.

import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Role } from 'generated/prisma/client';
import { UsersService } from './users.service';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';

const ID = 'c' + '0'.repeat(24);

const detail = {
  id: ID,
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

const actor = (role: Role): JwtPayload => ({
  sub: 'actor-1',
  email: 'actor@example.com',
  role,
  tokenType: 'access',
});

describe('UsersService', () => {
  let service: UsersService;

  const prismaMock = {
    user: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    refreshToken: { updateMany: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.$transaction.mockImplementation((actions: Promise<unknown>[]) =>
      Promise.all(actions),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('getMe', () => {
    it('returns the caller profile', async () => {
      prismaMock.user.findFirst.mockResolvedValue(detail);
      await expect(service.getMe(ID)).resolves.toEqual(detail);
    });

    it('401s when the account is missing or deleted', async () => {
      await expect(service.getMe(ID)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('updateMe', () => {
    it('updates only the fields present in the body', async () => {
      prismaMock.user.findFirst.mockResolvedValue(detail);
      prismaMock.user.update.mockResolvedValue({ ...detail, name: 'New Name' });

      await service.updateMe(ID, { name: 'New Name' });

      expect(prismaMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: ID },
          data: { name: 'New Name' },
        }),
      );
      expect(prismaMock.user.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            bio: expect.anything() as unknown,
          }) as Record<string, unknown>,
        }),
      );
    });

    it('passes null through to clear bio/avatarUrl', async () => {
      prismaMock.user.findFirst.mockResolvedValue(detail);
      prismaMock.user.update.mockResolvedValue({ ...detail, bio: null });

      await service.updateMe(ID, { bio: null });

      expect(prismaMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { bio: null } }),
      );
    });

    it('401s for a missing/deleted account', async () => {
      await expect(service.updateMe(ID, { name: 'X' })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('paginates and counts in one transaction', async () => {
      prismaMock.user.findMany.mockResolvedValue([detail]);
      prismaMock.user.count.mockResolvedValue(23);

      const result = await service.list({ page: 2, limit: 10 });

      expect(prismaMock.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { deletedAt: null },
          skip: 10,
          take: 10,
        }),
      );
      expect(result).toEqual({
        items: [detail],
        total: 23,
        page: 2,
        limit: 10,
        totalPages: 3,
      });
    });

    it('filters by case-insensitive email/name search and role', async () => {
      prismaMock.user.findMany.mockResolvedValue([]);
      prismaMock.user.count.mockResolvedValue(0);

      await service.list({ search: 'Reader', role: Role.AUTHOR });

      expect(prismaMock.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            deletedAt: null,
            OR: [
              { email: { contains: 'Reader', mode: 'insensitive' } },
              { name: { contains: 'Reader', mode: 'insensitive' } },
            ],
            role: Role.AUTHOR,
          },
        }),
      );
    });
  });

  describe('getDetail', () => {
    it('returns the admin detail view', async () => {
      prismaMock.user.findFirst.mockResolvedValue(detail);
      await expect(service.getDetail(ID)).resolves.toEqual(detail);
    });

    it('404s for a missing/deleted account', async () => {
      await expect(service.getDetail(ID)).rejects.toThrow(NotFoundException);
    });
  });

  describe('changeRole', () => {
    it('blocks changing your own role', async () => {
      const self = { ...actor(Role.ADMIN), sub: ID };
      await expect(
        service.changeRole(self, ID, { role: Role.EDITOR }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks an ADMIN from assigning ADMIN', async () => {
      await expect(
        service.changeRole(actor(Role.ADMIN), ID, { role: Role.ADMIN }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks an ADMIN from assigning SUPER_ADMIN', async () => {
      await expect(
        service.changeRole(actor(Role.ADMIN), ID, { role: Role.SUPER_ADMIN }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lets an ADMIN assign up to EDITOR', async () => {
      // First findFirst resolves the target (role USER); the one after the
      // transaction feeds the getDetail() return value (role EDITOR).
      prismaMock.user.findFirst
        .mockResolvedValueOnce({ ...detail, role: Role.USER })
        .mockResolvedValue({ ...detail, role: Role.EDITOR });
      prismaMock.user.update.mockResolvedValue({
        ...detail,
        role: Role.EDITOR,
      });

      const result = await service.changeRole(actor(Role.ADMIN), ID, {
        role: Role.EDITOR,
      });

      expect(result.role).toBe(Role.EDITOR);
      expect(prismaMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { role: Role.EDITOR } }),
      );
      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: ID, revokedAt: null },
        data: { revokedAt: expect.any(Date) as Date },
      });
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorId: 'actor-1',
          action: 'user_role_changed',
          entityType: 'user',
          entityId: ID,
          metadata: { from: Role.USER, to: Role.EDITOR },
        }) as Record<string, unknown>,
      });
    });

    it('lets a SUPER_ADMIN assign ADMIN (and SUPER_ADMIN)', async () => {
      prismaMock.user.findFirst
        .mockResolvedValueOnce({ ...detail, role: Role.EDITOR })
        .mockResolvedValue({ ...detail, role: Role.ADMIN });
      prismaMock.user.update.mockResolvedValue({ ...detail, role: Role.ADMIN });

      const result = await service.changeRole(actor(Role.SUPER_ADMIN), ID, {
        role: Role.ADMIN,
      });

      expect(result.role).toBe(Role.ADMIN);
    });

    it('is a no-op when the role is unchanged (no audit)', async () => {
      prismaMock.user.findFirst.mockResolvedValue({
        ...detail,
        role: Role.AUTHOR,
      });

      await service.changeRole(actor(Role.ADMIN), ID, { role: Role.AUTHOR });

      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
    });

    it('404s for a missing/deleted target', async () => {
      await expect(
        service.changeRole(actor(Role.ADMIN), ID, { role: Role.USER }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('setBan', () => {
    it('blocks banning yourself', async () => {
      const self = { ...actor(Role.SUPER_ADMIN), sub: ID };
      await expect(
        service.setBan(self, ID, { isBanned: true }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks an ADMIN from banning a SUPER_ADMIN', async () => {
      prismaMock.user.findFirst.mockResolvedValue({
        id: ID,
        role: Role.SUPER_ADMIN,
        isBanned: false,
      });

      await expect(
        service.setBan(actor(Role.ADMIN), ID, { isBanned: true }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('bans: updates, revokes sessions, writes the audit row', async () => {
      prismaMock.user.findFirst
        .mockResolvedValueOnce({ id: ID, role: Role.USER, isBanned: false })
        .mockResolvedValue({ ...detail, isBanned: true });
      prismaMock.user.update.mockResolvedValue({ ...detail, isBanned: true });

      const result = await service.setBan(actor(Role.ADMIN), ID, {
        isBanned: true,
      });

      expect(result.isBanned).toBe(true);
      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalled();
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'user_banned',
        }) as Record<string, unknown>,
      });
    });

    it('unbans without revoking sessions', async () => {
      prismaMock.user.findFirst.mockResolvedValue({
        id: ID,
        role: Role.USER,
        isBanned: true,
      });
      prismaMock.user.update.mockResolvedValue({ ...detail, isBanned: false });

      await service.setBan(actor(Role.ADMIN), ID, { isBanned: false });

      expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'user_unbanned',
        }) as Record<string, unknown>,
      });
    });

    it('is a no-op when the ban state is unchanged (no audit)', async () => {
      prismaMock.user.findFirst.mockResolvedValue({
        id: ID,
        role: Role.USER,
        isBanned: true,
      });

      await service.setBan(actor(Role.ADMIN), ID, { isBanned: true });

      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
    });

    it('404s for a missing/deleted target', async () => {
      await expect(
        service.setBan(actor(Role.ADMIN), ID, { isBanned: true }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('blocks deleting yourself', async () => {
      const self = { ...actor(Role.SUPER_ADMIN), sub: ID };
      await expect(service.remove(self, ID)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('404s for a missing/deleted target', async () => {
      await expect(service.remove(actor(Role.SUPER_ADMIN), ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('anonymizes, revokes sessions and writes the audit row', async () => {
      prismaMock.user.findFirst.mockResolvedValue({ id: ID });
      prismaMock.user.update.mockResolvedValue(detail);

      await service.remove(actor(Role.SUPER_ADMIN), ID);

      expect(prismaMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: ID },
          data: expect.objectContaining({
            deletedAt: expect.any(Date) as Date,
            isActive: false,
            isBanned: true,
            name: 'Deleted User',
            avatarUrl: null,
            bio: null,
          }) as Record<string, unknown>,
        }),
      );
      expect(prismaMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: `deleted_${ID}@anon.invalid`,
          }) as Record<string, unknown>,
        }),
      );
      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalled();
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'user_deleted',
          entityId: ID,
        }) as Record<string, unknown>,
      });
    });
  });
});
