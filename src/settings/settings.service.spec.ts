import { Test, TestingModule } from '@nestjs/testing';
import { SettingsService } from './settings.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotFoundException } from '@nestjs/common';

describe('SettingsService', () => {
  let service: SettingsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      communityGroup: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      socialLink: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        upsert: jest.fn(),
        delete: jest.fn(),
      },
      siteSetting: {
        findMany: jest.fn(),
        upsert: jest.fn(),
      },
      $transaction: jest.fn((callbackOrPromises) => {
        if (typeof callbackOrPromises === 'function') {
          return callbackOrPromises(prisma);
        }
        return Promise.all(callbackOrPromises);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SettingsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<SettingsService>(SettingsService);
  });

  describe('getPublicSettings', () => {
    it('returns only active community groups and social links', async () => {
      prisma.communityGroup.findMany.mockResolvedValue([
        { id: 'cg-1', name: 'Facebook Group', platform: 'FACEBOOK', isActive: true, isPrimary: true },
      ]);
      prisma.socialLink.findMany.mockResolvedValue([
        { id: 'sl-1', platform: 'FACEBOOK', url: 'https://facebook.com/page', isActive: true },
      ]);
      prisma.siteSetting.findMany.mockResolvedValue([
        { key: 'community_modal_enabled', value: true },
      ]);

      const result = await service.getPublicSettings();

      expect(prisma.communityGroup.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        orderBy: [{ isPrimary: 'desc' }, { order: 'asc' }, { createdAt: 'asc' }],
      });
      expect(prisma.socialLink.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      });
      expect(result.communityGroups).toHaveLength(1);
      expect(result.socialLinks).toHaveLength(1);
      expect(result.settings.community_modal_enabled).toBe(true);
    });
  });

  describe('createCommunityGroup', () => {
    it('unsets other primary groups if isPrimary is true', async () => {
      prisma.communityGroup.updateMany.mockResolvedValue({ count: 1 });
      prisma.communityGroup.create.mockResolvedValue({
        id: 'cg-new',
        name: 'New Group',
        platform: 'FACEBOOK',
        url: 'https://facebook.com/groups/new',
        isPrimary: true,
      });

      const result = await service.createCommunityGroup({
        name: 'New Group',
        platform: 'FACEBOOK',
        url: 'https://facebook.com/groups/new',
        isPrimary: true,
      });

      expect(prisma.communityGroup.updateMany).toHaveBeenCalledWith({
        data: { isPrimary: false },
      });
      expect(prisma.communityGroup.create).toHaveBeenCalled();
      expect(result.id).toBe('cg-new');
    });
  });

  describe('updateCommunityGroup', () => {
    it('throws NotFoundException if group does not exist', async () => {
      prisma.communityGroup.findUnique.mockResolvedValue(null);

      await expect(
        service.updateCommunityGroup('cg-unknown', { name: 'Updated' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('unsets other primary groups if isPrimary is set to true', async () => {
      prisma.communityGroup.findUnique.mockResolvedValue({
        id: 'cg-1',
        name: 'Old Group',
        isPrimary: false,
      });
      prisma.communityGroup.updateMany.mockResolvedValue({ count: 1 });
      prisma.communityGroup.update.mockResolvedValue({
        id: 'cg-1',
        name: 'Updated Group',
        isPrimary: true,
      });

      const result = await service.updateCommunityGroup('cg-1', {
        name: 'Updated Group',
        isPrimary: true,
      });

      expect(prisma.communityGroup.updateMany).toHaveBeenCalledWith({
        where: { id: { not: 'cg-1' } },
        data: { isPrimary: false },
      });
      expect(result.isPrimary).toBe(true);
    });
  });

  describe('deleteCommunityGroup', () => {
    it('deletes an existing group', async () => {
      prisma.communityGroup.findUnique.mockResolvedValue({ id: 'cg-1' });
      prisma.communityGroup.delete.mockResolvedValue({ id: 'cg-1' });

      const result = await service.deleteCommunityGroup('cg-1');
      expect(result).toEqual({ success: true });
      expect(prisma.communityGroup.delete).toHaveBeenCalledWith({ where: { id: 'cg-1' } });
    });
  });

  describe('upsertSocialLinks', () => {
    it('upserts items in a transaction', async () => {
      prisma.socialLink.upsert.mockResolvedValue({});
      prisma.socialLink.findMany.mockResolvedValue([
        { id: 'sl-1', platform: 'FACEBOOK', url: 'https://facebook.com' },
      ]);

      const result = await service.upsertSocialLinks({
        links: [{ platform: 'FACEBOOK', url: 'https://facebook.com', isActive: true }],
      });

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(result).toHaveLength(1);
    });
  });

  describe('updateSettings', () => {
    it('saves key-value settings in transaction and returns dictionary', async () => {
      prisma.siteSetting.upsert.mockResolvedValue({});
      prisma.siteSetting.findMany.mockResolvedValue([
        { key: 'community_modal_enabled', value: false },
      ]);

      const result = await service.updateSettings({
        settings: { community_modal_enabled: false },
      });

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(result.community_modal_enabled).toBe(false);
    });
  });
});

