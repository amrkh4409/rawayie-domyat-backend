import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Locale, MenuLocation, Prisma } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMenuDto } from './dto/create-menu.dto';
import { UpdateMenuDto } from './dto/update-menu.dto';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { ReorderMenuItemsDto } from './dto/reorder-menu-items.dto';

export interface LocalizedMenuItem {
  id: string;
  url: string;
  target: string;
  icon?: string | null;
  order: number;
  label: string;
  children: LocalizedMenuItem[];
}

export interface LocalizedMenu {
  id: string;
  name: string;
  location: MenuLocation;
  items: LocalizedMenuItem[];
}

@Injectable()
export class MenusService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Helper to pick the matching translation or fall back to the first available.
   */
  private resolveLabel(
    translations: { locale: Locale; label: string }[],
    requestedLocale?: string,
  ): string {
    if (!translations || translations.length === 0) return '';
    const norm = (requestedLocale || 'ar').toUpperCase();
    const match = translations.find((t) => t.locale === norm);
    if (match) return match.label;
    const fallback = translations.find((t) => t.locale === 'AR') || translations[0];
    return fallback ? fallback.label : '';
  }

  /**
   * Builds a 1-level hierarchy tree from a flat list of menu items.
   */
  private buildLocalizedItemTree(
    items: Array<{
      id: string;
      parentId: string | null;
      url: string;
      target: string;
      icon: string | null;
      order: number;
      translations: { locale: Locale; label: string }[];
    }>,
    locale?: string,
  ): LocalizedMenuItem[] {
    const rootItems: LocalizedMenuItem[] = [];
    const childrenMap = new Map<string, LocalizedMenuItem[]>();

    // First collect all children by parentId
    for (const item of items) {
      if (item.parentId) {
        const list = childrenMap.get(item.parentId) || [];
        list.push({
          id: item.id,
          url: item.url,
          target: item.target,
          icon: item.icon,
          order: item.order,
          label: this.resolveLabel(item.translations, locale),
          children: [],
        });
        childrenMap.set(item.parentId, list);
      }
    }

    // Now build root items and attach children
    for (const item of items) {
      if (!item.parentId) {
        const children = childrenMap.get(item.id) || [];
        children.sort((a, b) => a.order - b.order);
        rootItems.push({
          id: item.id,
          url: item.url,
          target: item.target,
          icon: item.icon,
          order: item.order,
          label: this.resolveLabel(item.translations, locale),
          children,
        });
      }
    }

    rootItems.sort((a, b) => a.order - b.order);
    return rootItems;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Public Methods
  // ─────────────────────────────────────────────────────────────────────────

  async getPublicMenuByLocation(
    location: MenuLocation,
    locale?: string,
  ): Promise<LocalizedMenu | null> {
    const menu = await this.prisma.menu.findFirst({
      where: {
        location,
        isPublished: true,
      },
      include: {
        items: {
          include: {
            translations: true,
          },
          orderBy: {
            order: 'asc',
          },
        },
      },
    });

    if (!menu) return null;

    return {
      id: menu.id,
      name: menu.name,
      location: menu.location!,
      items: this.buildLocalizedItemTree(menu.items, locale),
    };
  }

  async getPublicMenus(
    locale?: string,
  ): Promise<Record<string, LocalizedMenu | null>> {
    const locations: MenuLocation[] = [
      MenuLocation.NAVBAR,
      MenuLocation.FOOTER_PRIMARY,
      MenuLocation.FOOTER_SECONDARY,
    ];

    const results: Record<string, LocalizedMenu | null> = {};
    for (const loc of locations) {
      results[loc] = await this.getPublicMenuByLocation(loc, locale);
    }
    return results;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Admin Methods (CRUD)
  // ─────────────────────────────────────────────────────────────────────────

  async listAdmin() {
    return this.prisma.menu.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { items: true },
        },
      },
    });
  }

  async getAdminMenu(id: string) {
    const menu = await this.prisma.menu.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            translations: true,
          },
          orderBy: {
            order: 'asc',
          },
        },
      },
    });

    if (!menu) {
      throw new NotFoundException(`Menu with ID "${id}" was not found`);
    }

    // Build hierarchical tree with translations preserved for admin editing
    const rootItems: any[] = [];
    const childrenMap = new Map<string, any[]>();

    for (const item of menu.items) {
      if (item.parentId) {
        const list = childrenMap.get(item.parentId) || [];
        list.push(item);
        childrenMap.set(item.parentId, list);
      }
    }

    for (const item of menu.items) {
      if (!item.parentId) {
        const children = childrenMap.get(item.id) || [];
        children.sort((a, b) => a.order - b.order);
        rootItems.push({
          ...item,
          children,
        });
      }
    }

    rootItems.sort((a, b) => a.order - b.order);

    return {
      ...menu,
      tree: rootItems,
    };
  }

  async createMenu(dto: CreateMenuDto) {
    if (dto.location) {
      const existing = await this.prisma.menu.findUnique({
        where: { location: dto.location },
      });
      if (existing) {
        throw new ConflictException(
          `Another menu ("${existing.name}") is already assigned to ${dto.location}`,
        );
      }
    }

    return this.prisma.menu.create({
      data: {
        name: dto.name,
        location: dto.location ?? null,
        isPublished: dto.isPublished ?? true,
      },
    });
  }

  async updateMenu(id: string, dto: UpdateMenuDto) {
    const menu = await this.prisma.menu.findUnique({ where: { id } });
    if (!menu) {
      throw new NotFoundException(`Menu with ID "${id}" was not found`);
    }

    if (dto.location && dto.location !== menu.location) {
      const existing = await this.prisma.menu.findUnique({
        where: { location: dto.location },
      });
      if (existing && existing.id !== id) {
        throw new ConflictException(
          `Another menu ("${existing.name}") is already assigned to ${dto.location}`,
        );
      }
    }

    return this.prisma.menu.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.isPublished !== undefined && { isPublished: dto.isPublished }),
      },
    });
  }

  async removeMenu(id: string) {
    const menu = await this.prisma.menu.findUnique({ where: { id } });
    if (!menu) {
      throw new NotFoundException(`Menu with ID "${id}" was not found`);
    }
    await this.prisma.menu.delete({ where: { id } });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Menu Item Methods
  // ─────────────────────────────────────────────────────────────────────────

  async addItem(menuId: string, dto: CreateMenuItemDto) {
    const menu = await this.prisma.menu.findUnique({ where: { id: menuId } });
    if (!menu) {
      throw new NotFoundException(`Menu with ID "${menuId}" was not found`);
    }

    // 1-level limit check: if parentId is supplied, ensure parent exists in this menu and is a root item
    if (dto.parentId) {
      const parent = await this.prisma.menuItem.findUnique({
        where: { id: dto.parentId },
      });
      if (!parent || parent.menuId !== menuId) {
        throw new BadRequestException('Parent menu item not found in this menu');
      }
      if (parent.parentId) {
        throw new BadRequestException(
          'Cannot nest deeper than 1 level of sub-menus',
        );
      }
    }

    return this.prisma.menuItem.create({
      data: {
        menuId,
        parentId: dto.parentId ?? null,
        url: dto.url,
        target: dto.target || '_self',
        icon: dto.icon || null,
        order: dto.order ?? 0,
        translations: {
          create: dto.translations.map((t) => ({
            locale: t.locale,
            label: t.label,
          })),
        },
      },
      include: {
        translations: true,
      },
    });
  }

  async updateItem(menuId: string, itemId: string, dto: UpdateMenuItemDto) {
    const item = await this.prisma.menuItem.findUnique({
      where: { id: itemId },
      include: { children: true },
    });
    if (!item || item.menuId !== menuId) {
      throw new NotFoundException(`Menu item not found in menu "${menuId}"`);
    }

    // Validate parent if updating parentId
    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === itemId) {
        throw new BadRequestException('An item cannot be its own parent');
      }
      const parent = await this.prisma.menuItem.findUnique({
        where: { id: dto.parentId },
      });
      if (!parent || parent.menuId !== menuId) {
        throw new BadRequestException('Parent item not found in this menu');
      }
      if (parent.parentId) {
        throw new BadRequestException(
          'Cannot nest deeper than 1 level of sub-menus',
        );
      }
      // If this item already has children, it cannot become a child (would exceed 1 level)
      if (item.children.length > 0) {
        throw new BadRequestException(
          'An item with existing sub-items cannot be nested under another parent',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.translations && dto.translations.length > 0) {
        // Delete existing translations and recreate
        await tx.menuItemTranslation.deleteMany({
          where: { menuItemId: itemId },
        });
        await tx.menuItemTranslation.createMany({
          data: dto.translations.map((t) => ({
            menuItemId: itemId,
            locale: t.locale,
            label: t.label,
          })),
        });
      }

      return tx.menuItem.update({
        where: { id: itemId },
        data: {
          ...(dto.parentId !== undefined && { parentId: dto.parentId }),
          ...(dto.url !== undefined && { url: dto.url }),
          ...(dto.target !== undefined && { target: dto.target }),
          ...(dto.icon !== undefined && { icon: dto.icon }),
          ...(dto.order !== undefined && { order: dto.order }),
        },
        include: {
          translations: true,
        },
      });
    });
  }

  async removeItem(menuId: string, itemId: string) {
    const item = await this.prisma.menuItem.findUnique({
      where: { id: itemId },
    });
    if (!item || item.menuId !== menuId) {
      throw new NotFoundException(`Menu item not found in menu "${menuId}"`);
    }
    await this.prisma.menuItem.delete({ where: { id: itemId } });
  }

  async reorderItems(menuId: string, dto: ReorderMenuItemsDto) {
    const menu = await this.prisma.menu.findUnique({ where: { id: menuId } });
    if (!menu) {
      throw new NotFoundException(`Menu "${menuId}" was not found`);
    }

    await this.prisma.$transaction(
      dto.items.map((it) =>
        this.prisma.menuItem.update({
          where: { id: it.id },
          data: {
            order: it.order,
            ...(it.parentId !== undefined && { parentId: it.parentId }),
          },
        }),
      ),
    );

    return { success: true };
  }
}

