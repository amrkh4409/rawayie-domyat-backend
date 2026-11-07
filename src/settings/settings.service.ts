import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCommunityGroupDto } from './dto/create-community-group.dto';
import { UpdateCommunityGroupDto } from './dto/update-community-group.dto';
import { UpsertSocialLinksDto } from './dto/upsert-social-links.dto';
import { UpdateSettingsDto } from './dto/update-settings.dto';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────────────────────────────────────────────────────────────────
  // Public
  // ─────────────────────────────────────────────────────────────────────────

  async getPublicSettings() {
    const [communityGroups, socialLinks, rawSettings] = await Promise.all([
      this.prisma.communityGroup.findMany({
        where: { isActive: true },
        orderBy: [{ isPrimary: 'desc' }, { order: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.socialLink.findMany({
        where: { isActive: true },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.siteSetting.findMany(),
    ]);

    const settings: Record<string, any> = {
      community_modal_enabled: true,
    };
    for (const item of rawSettings) {
      settings[item.key] = item.value;
    }

    return {
      communityGroups,
      socialLinks,
      settings,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Admin Read
  // ─────────────────────────────────────────────────────────────────────────

  async getAdminSettings() {
    const [communityGroups, socialLinks, rawSettings] = await Promise.all([
      this.prisma.communityGroup.findMany({
        orderBy: [{ isPrimary: 'desc' }, { order: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.socialLink.findMany({
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.siteSetting.findMany(),
    ]);

    const settings: Record<string, any> = {
      community_modal_enabled: true,
    };
    for (const item of rawSettings) {
      settings[item.key] = item.value;
    }

    return {
      communityGroups,
      socialLinks,
      settings,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Community Groups CRUD
  // ─────────────────────────────────────────────────────────────────────────

  async createCommunityGroup(dto: CreateCommunityGroupDto) {
    if (dto.isPrimary) {
      await this.prisma.communityGroup.updateMany({
        data: { isPrimary: false },
      });
    }

    return this.prisma.communityGroup.create({
      data: {
        name: dto.name,
        description: dto.description,
        platform: dto.platform,
        url: dto.url,
        isPrimary: dto.isPrimary ?? false,
        isActive: dto.isActive ?? true,
        order: dto.order ?? 0,
      },
    });
  }

  async updateCommunityGroup(id: string, dto: UpdateCommunityGroupDto) {
    const existing = await this.prisma.communityGroup.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Community group with ID "${id}" not found`);
    }

    if (dto.isPrimary) {
      await this.prisma.communityGroup.updateMany({
        where: { id: { not: id } },
        data: { isPrimary: false },
      });
    }

    return this.prisma.communityGroup.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        platform: dto.platform,
        url: dto.url,
        isPrimary: dto.isPrimary,
        isActive: dto.isActive,
        order: dto.order,
      },
    });
  }

  async deleteCommunityGroup(id: string) {
    const existing = await this.prisma.communityGroup.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Community group with ID "${id}" not found`);
    }

    await this.prisma.communityGroup.delete({
      where: { id },
    });

    return { success: true };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Social Links
  // ─────────────────────────────────────────────────────────────────────────

  async upsertSocialLinks(dto: UpsertSocialLinksDto) {
    await this.prisma.$transaction(
      dto.links.map((link, idx) =>
        this.prisma.socialLink.upsert({
          where: { platform: link.platform },
          create: {
            platform: link.platform,
            url: link.url,
            isActive: link.isActive ?? true,
            order: link.order ?? idx,
          },
          update: {
            url: link.url,
            isActive: link.isActive ?? true,
            order: link.order ?? idx,
          },
        })
      )
    );

    return this.prisma.socialLink.findMany({
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async deleteSocialLink(id: string) {
    const existing = await this.prisma.socialLink.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Social link with ID "${id}" not found`);
    }

    await this.prisma.socialLink.delete({
      where: { id },
    });

    return { success: true };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Site Settings
  // ─────────────────────────────────────────────────────────────────────────

  async updateSettings(dto: UpdateSettingsDto) {
    const entries = Object.entries(dto.settings);
    if (entries.length > 0) {
      await this.prisma.$transaction(
        entries.map(([key, value]) =>
          this.prisma.siteSetting.upsert({
            where: { key },
            create: { key, value },
            update: { value },
          })
        )
      );
    }

    const all = await this.prisma.siteSetting.findMany();
    const result: Record<string, any> = {
      community_modal_enabled: true,
    };
    for (const item of all) {
      result[item.key] = item.value;
    }
    return result;
  }
}

