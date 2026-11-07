import { Test, TestingModule } from '@nestjs/testing';
import { MenusService } from './menus.service';
import { PrismaService } from '../prisma/prisma.service';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Locale, MenuLocation } from 'generated/prisma/client';

describe('MenusService', () => {
  let service: MenusService;
  let prisma: any;

  const mockMenu = {
    id: 'menu-1',
    name: 'Navbar Menu',
    location: MenuLocation.NAVBAR,
    isPublished: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    items: [
      {
        id: 'item-1',
        menuId: 'menu-1',
        parentId: null,
        url: '/articles',
        target: '_self',
        icon: 'BookOpen',
        order: 1,
        translations: [
          { id: 't1', menuItemId: 'item-1', locale: Locale.AR, label: 'المقالات' },
          { id: 't2', menuItemId: 'item-1', locale: Locale.EN, label: 'Articles' },
        ],
      },
      {
        id: 'item-2',
        menuId: 'menu-1',
        parentId: 'item-1',
        url: '/articles/crafts',
        target: '_self',
        icon: null,
        order: 1,
        translations: [
          { id: 't3', menuItemId: 'item-2', locale: Locale.AR, label: 'حرف يدوية' },
          { id: 't4', menuItemId: 'item-2', locale: Locale.EN, label: 'Handicrafts' },
        ],
      },
    ],
  };

  beforeEach(async () => {
    prisma = {
      menu: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      menuItem: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      $transaction: jest.fn(async (cbOrPromises) => {
        if (typeof cbOrPromises === 'function') {
          return cbOrPromises(prisma);
        }
        return Promise.all(cbOrPromises);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MenusService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<MenusService>(MenusService);
  });

  describe('getPublicMenuByLocation', () => {
    it('returns localized hierarchical tree for published menu', async () => {
      prisma.menu.findFirst.mockResolvedValue(mockMenu);

      const result = await service.getPublicMenuByLocation(MenuLocation.NAVBAR, 'ar');
      expect(result).toBeDefined();
      expect(result?.name).toBe('Navbar Menu');
      expect(result?.items.length).toBe(1);

      const rootItem = result!.items[0];
      expect(rootItem.label).toBe('المقالات');
      expect(rootItem.children.length).toBe(1);
      expect(rootItem.children[0].label).toBe('حرف يدوية');
    });

    it('returns null if no published menu exists for location', async () => {
      prisma.menu.findFirst.mockResolvedValue(null);

      const result = await service.getPublicMenuByLocation(MenuLocation.FOOTER_PRIMARY, 'ar');
      expect(result).toBeNull();
    });
  });

  describe('createMenu', () => {
    it('throws ConflictException if location is already taken', async () => {
      prisma.menu.findUnique.mockResolvedValue({ id: 'existing', name: 'Existing', location: MenuLocation.NAVBAR });

      await expect(
        service.createMenu({ name: 'New Navbar', location: MenuLocation.NAVBAR }),
      ).rejects.toThrow(ConflictException);
    });

    it('creates menu successfully when location is free', async () => {
      prisma.menu.findUnique.mockResolvedValue(null);
      prisma.menu.create.mockResolvedValue({
        id: 'new-menu',
        name: 'Footer Menu',
        location: MenuLocation.FOOTER_PRIMARY,
        isPublished: true,
      });

      const created = await service.createMenu({
        name: 'Footer Menu',
        location: MenuLocation.FOOTER_PRIMARY,
      });

      expect(created.id).toBe('new-menu');
      expect(prisma.menu.create).toHaveBeenCalled();
    });
  });

  describe('addItem', () => {
    it('enforces 1-level sub-menu nesting rule', async () => {
      prisma.menu.findUnique.mockResolvedValue({ id: 'menu-1' });
      // Parent is already a sub-item (has parentId)
      prisma.menuItem.findUnique.mockResolvedValue({
        id: 'item-2',
        menuId: 'menu-1',
        parentId: 'item-1',
      });

      await expect(
        service.addItem('menu-1', {
          parentId: 'item-2',
          url: '/deep',
          translations: [{ locale: Locale.AR, label: 'عميق' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('reorderItems', () => {
    it('successfully reorders items within menu', async () => {
      prisma.menu.findUnique.mockResolvedValue({ id: 'menu-1' });
      prisma.menuItem.update.mockResolvedValue({ id: 'item-1', order: 0 });

      const result = await service.reorderItems('menu-1', {
        items: [
          { id: 'item-1', order: 0, parentId: null },
          { id: 'item-2', order: 1, parentId: 'item-1' },
        ],
      });

      expect(result).toEqual({ success: true });
      expect(prisma.$transaction).toHaveBeenCalled();
    });
  });
});
