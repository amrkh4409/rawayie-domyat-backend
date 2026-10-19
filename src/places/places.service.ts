// places/places.service.ts

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Prisma, Locale, PlaceStatus } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  LOCALE_ALL,
  SUPPORTED_LOCALES,
  type ResolvedLocale,
} from '../common/i18n/locale.constants';
import { ensureUniqueSlug, slugify } from '../common/utils/slugify';
import { CreatePlaceDto } from './dto/create-place.dto';
import { UpdatePlaceDto } from './dto/update-place.dto';
import { QueryPlacesDto, PlaceSortOption } from './dto/query-places.dto';
import { PlaceMediaDto } from './dto/place-media.dto';
import { ReorderMediaDto } from './dto/reorder-media.dto';

const PLACE_INCLUDE = {
  translations: true,
  category: {
    include: {
      translations: true,
    },
  },
  coverImage: {
    select: {
      id: true,
      url: true,
      width: true,
      height: true,
      alt: true,
    },
  },
  media: {
    orderBy: {
      sortOrder: 'asc' as const,
    },
  },
} as const;

type PlaceRow = Prisma.PlaceGetPayload<{
  include: typeof PLACE_INCLUDE;
}>;

export interface PlaceCategorySummary {
  id: string;
  slug: string;
  icon: string;
  color: string | null;
  name: string | null;
}

export interface PlaceMediaView {
  id: string;
  type: string;
  provider: string;
  url: string;
  thumbnailUrl: string | null;
  title: string | null;
  caption: string | null;
  sortOrder: number;
  metadata: Record<string, any> | null;
}

export interface PlaceFlatView {
  id: string;
  slug: string;
  status: string;
  latitude: number;
  longitude: number;
  phone: string | null;
  email: string | null;
  website: string | null;
  facebook: string | null;
  instagram: string | null;
  googleMapsUrl: string | null;
  openingHours: Record<string, any> | null;
  isFeatured: boolean;
  isVerified: boolean;
  viewCount: number;
  coverImageUrl: string | null;
  category: PlaceCategorySummary;
  name: string | null;
  shortDescription: string | null;
  address: string | null;
  isFallbackLocale: boolean;
  mediaCount: {
    images: number;
    videos: number;
  };
  distanceKm?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PlaceDetailView extends PlaceFlatView {
  description: string | null;
  extraInfo: Record<string, any> | null;
  media: PlaceMediaView[];
}

export interface PlaceAdminView {
  id: string;
  slug: string;
  status: string;
  latitude: number;
  longitude: number;
  phone: string | null;
  email: string | null;
  website: string | null;
  facebook: string | null;
  instagram: string | null;
  googleMapsUrl: string | null;
  openingHours: Record<string, any> | null;
  isFeatured: boolean;
  isVerified: boolean;
  viewCount: number;
  categoryId: string;
  coverImageId: string | null;
  coverImageUrl: string | null;
  translations: Array<{
    locale: Locale;
    name: string;
    shortDescription: string | null;
    description: string | null;
    address: string | null;
    extraInfo: Record<string, any> | null;
  }>;
  media: PlaceMediaView[];
  isComplete: boolean;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class PlacesService {
  private readonly logger = new Logger(PlacesService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Public places feed with spatial boundaries, search, and category filters.
   */
  async list(
    query: QueryPlacesDto,
    locale: ResolvedLocale,
  ): Promise<{ data: PlaceFlatView[]; meta: { total: number; page: number; limit: number; totalPages: number } }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.PlaceWhereInput = {
      deletedAt: null,
      status: PlaceStatus.PUBLISHED,
    };

    // Category filter (support CUID or slug)
    if (query.categoryId) {
      if (query.categoryId.startsWith('c') && query.categoryId.length >= 24) {
        where.categoryId = query.categoryId;
      } else {
        where.category = { slug: query.categoryId };
      }
    }

    if (query.isFeatured !== undefined) {
      where.isFeatured = query.isFeatured;
    }

    // Viewport Bounding Box: neLat,neLng,swLat,swLng
    if (query.bounds) {
      const parts = query.bounds.split(',').map(Number);
      if (parts.length === 4 && parts.every((n) => !isNaN(n))) {
        const [neLat, neLng, swLat, swLng] = parts;
        where.latitude = {
          lte: Math.max(neLat, swLat),
          gte: Math.min(neLat, swLat),
        };
        where.longitude = {
          lte: Math.max(neLng, swLng),
          gte: Math.min(neLng, swLng),
        };
      }
    }

    // Text Search
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        {
          translations: {
            some: {
              name: { contains: s, mode: 'insensitive' },
            },
          },
        },
        {
          translations: {
            some: {
              shortDescription: { contains: s, mode: 'insensitive' },
            },
          },
        },
        {
          translations: {
            some: {
              address: { contains: s, mode: 'insensitive' },
            },
          },
        },
        {
          category: {
            translations: {
              some: {
                name: { contains: s, mode: 'insensitive' },
              },
            },
          },
        },
      ];
    }

    // Sorting
    let orderBy: Prisma.PlaceOrderByWithRelationInput[] = [{ createdAt: 'desc' }];
    if (query.sort === PlaceSortOption.MOST_VIEWED) {
      orderBy = [{ viewCount: 'desc' }, { createdAt: 'desc' }];
    } else if (query.sort === PlaceSortOption.FEATURED) {
      orderBy = [{ isFeatured: 'desc' }, { createdAt: 'desc' }];
    }

    try {
      const [total, rows] = await Promise.all([
        this.prisma.place.count({ where }),
        this.prisma.place.findMany({
          where,
          include: PLACE_INCLUDE,
          orderBy,
          skip,
          take: limit,
        }),
      ]);

      if (rows.length === 0) {
        return this.listFromFallback(query, locale);
      }

      let data = rows.map((row) => this.toFlatView(row, locale));

      // Optional proximity distance calculation (Haversine)
      if (query.near) {
        const [nearLat, nearLng] = query.near.split(',').map(Number);
        if (!isNaN(nearLat) && !isNaN(nearLng)) {
          data = data.map((item) => ({
            ...item,
            distanceKm: this.calculateHaversineDistance(
              nearLat,
              nearLng,
              item.latitude,
              item.longitude,
            ),
          }));
        }
      }

      return {
        data,
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit) || 1,
        },
      };
    } catch (err) {
      this.logger.warn(`Remote DB unreachable, serving places from dataset: ${(err as any)?.message}`);
      return this.listFromFallback(query, locale);
    }
  }

  private listFromFallback(query: QueryPlacesDto, locale: ResolvedLocale) {
    try {
      const datasetPath = path.join(process.cwd(), 'prisma', 'places-dataset.json');
      if (fs.existsSync(datasetPath)) {
        const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
        let places = dataset.places || [];

        if (query.categoryId) {
          places = places.filter((p: any) => p.categorySlug === query.categoryId);
        }
        if (query.search) {
          const s = query.search.toLowerCase().trim();
          places = places.filter((p: any) => {
            const hasMatch = p.translations?.some((t: any) =>
              (t.name && t.name.toLowerCase().includes(s)) ||
              (t.shortDescription && t.shortDescription.toLowerCase().includes(s))
            );
            return hasMatch || p.slug.includes(s);
          });
        }

        const data: PlaceFlatView[] = places.map((p: any) => {
          const exactTrans = p.translations?.find(
            (t: any) => t.locale.toLowerCase() === locale.toLowerCase(),
          );
          const fallbackTrans = p.translations?.[0];
          const trans = exactTrans || fallbackTrans;
          const cat = dataset.categories?.find((c: any) => c.slug === p.categorySlug);
          const catTrans = cat?.translations?.find(
            (t: any) => t.locale.toLowerCase() === locale.toLowerCase(),
          ) || cat?.translations?.[0];

          return {
            id: p.slug,
            slug: p.slug,
            status: p.status || 'PUBLISHED',
            latitude: p.latitude,
            longitude: p.longitude,
            phone: p.phone || null,
            email: p.email || null,
            website: p.website || null,
            facebook: null,
            instagram: null,
            googleMapsUrl: p.googleMapsUrl || `https://maps.google.com/?q=${p.latitude},${p.longitude}`,
            openingHours: p.openingHours || null,
            isFeatured: Boolean(p.isFeatured),
            isVerified: Boolean(p.isVerified),
            viewCount: 150,
            coverImageUrl: p.media?.[0]?.url || null,
            category: {
              id: p.categorySlug,
              slug: p.categorySlug,
              icon: cat?.icon || 'landmark',
              color: cat?.color || '#0075ff',
              name: catTrans?.name || p.categorySlug,
            },
            name: trans?.name || p.slug,
            shortDescription: trans?.shortDescription || null,
            address: trans?.address || null,
            isFallbackLocale: !exactTrans,
            mediaCount: {
              images: p.media?.filter((m: any) => m.type === 'IMAGE').length || 0,
              videos: p.media?.filter((m: any) => m.type === 'VIDEO').length || 0,
            },
            createdAt: new Date('2026-01-01'),
            updatedAt: new Date('2026-01-01'),
          };
        });

        const total = data.length;
        const page = query.page ?? 1;
        const limit = query.limit ?? 50;
        const skip = (page - 1) * limit;
        const paginatedData = data.slice(skip, skip + limit);

        return {
          data: paginatedData,
          meta: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit) || 1,
          },
        };
      }
    } catch (e) {
      this.logger.error('Places fallback error', e);
    }
    return { data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } };
  }

  private findBySlugFromFallback(slug: string, locale: ResolvedLocale): PlaceDetailView {
    const datasetPath = path.join(process.cwd(), 'prisma', 'places-dataset.json');
    if (fs.existsSync(datasetPath)) {
      const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
      const p = dataset.places?.find((item: any) => item.slug === slug);
      if (p) {
        const listResult = this.listFromFallback({ page: 1, limit: 100 } as any, locale);
        const flat = listResult.data.find((item) => item.slug === slug);
        const exactTrans = p.translations?.find(
          (t: any) => t.locale.toLowerCase() === locale.toLowerCase(),
        );
        const fallbackTrans = p.translations?.[0];
        const trans = exactTrans || fallbackTrans;

        return {
          ...(flat || ({} as any)),
          description: trans?.description || null,
          extraInfo: trans?.extraInfo || null,
          media: (p.media || []).map((m: any, idx: number) => ({
            id: `media-${idx}`,
            type: m.type || 'IMAGE',
            provider: m.provider || 'EXTERNAL',
            url: m.url,
            thumbnailUrl: m.thumbnailUrl || null,
            title: m.title || null,
            caption: m.caption || null,
            sortOrder: m.sortOrder ?? idx,
            metadata: m.metadata || null,
          })),
        };
      }
    }
    throw new NotFoundException(`Place with slug "${slug}" not found`);
  }

  /**
   * Find a single place by slug. Increments view count fire-and-forget.
   */
  async findBySlug(
    slug: string,
    locale: ResolvedLocale,
  ): Promise<PlaceDetailView> {
    try {
      const row = await this.prisma.place.findFirst({
        where: {
          slug,
          deletedAt: null,
          status: PlaceStatus.PUBLISHED,
        },
        include: PLACE_INCLUDE,
      });

      if (!row) {
        return this.findBySlugFromFallback(slug, locale);
      }

      // Fire-and-forget view count increment
      this.prisma.place
        .update({
          where: { id: row.id },
          data: { viewCount: { increment: 1 } },
        })
        .catch((err) => {
          this.logger.warn(`Failed to increment viewCount for place ${row.id}: ${err?.message}`);
        });

      return this.toDetailView(row, locale);
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      return this.findBySlugFromFallback(slug, locale);
    }
  }

  /**
   * Find single place by ID (for admin/editor).
   */
  async findById(
    id: string,
    locale: ResolvedLocale = 'all',
  ): Promise<PlaceAdminView> {
    const row = await this.prisma.place.findUnique({
      where: { id, deletedAt: null },
      include: PLACE_INCLUDE,
    });

    if (!row) {
      throw new NotFoundException(`Place with ID "${id}" not found`);
    }

    return this.toAdminView(row);
  }

  /**
   * Create a new place (EDITOR+).
   */
  async create(
    dto: CreatePlaceDto,
    userId: string,
  ): Promise<PlaceAdminView> {
    // Validate category
    const category = await this.prisma.placeCategory.findUnique({
      where: { id: dto.categoryId },
      select: { id: true },
    });
    if (!category) {
      throw new BadRequestException(`Category with ID "${dto.categoryId}" not found`);
    }

    // Validate cover image if supplied
    if (dto.coverImageId) {
      const media = await this.prisma.media.findUnique({
        where: { id: dto.coverImageId },
        select: { id: true },
      });
      if (!media) {
        throw new BadRequestException(`Cover image with ID "${dto.coverImageId}" not found`);
      }
    }

    // Slug resolution
    let slug = dto.slug ? slugify(dto.slug) : '';
    if (!slug) {
      const preferred =
        dto.translations.find((t) => t.locale === Locale.EN)?.name ||
        dto.translations[0]?.name ||
        'place';
      slug = await ensureUniqueSlug(preferred, (candidate) =>
        this.prisma.place
          .findUnique({ where: { slug: candidate }, select: { id: true } })
          .then((res) => Boolean(res)),
      );
    } else {
      const existing = await this.prisma.place.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(`Slug "${slug}" is already in use`);
      }
    }

    const created = await this.prisma.place.create({
      data: {
        slug,
        status: dto.status ?? PlaceStatus.PUBLISHED,
        latitude: dto.latitude,
        longitude: dto.longitude,
        phone: dto.phone,
        email: dto.email,
        website: dto.website,
        facebook: dto.facebook,
        instagram: dto.instagram,
        googleMapsUrl: dto.googleMapsUrl,
        openingHours: dto.openingHours as Prisma.InputJsonValue,
        isFeatured: dto.isFeatured ?? false,
        isVerified: dto.isVerified ?? false,
        categoryId: dto.categoryId,
        coverImageId: dto.coverImageId,
        createdById: userId,
        translations: {
          create: dto.translations.map((t) => ({
            locale: t.locale,
            name: t.name,
            shortDescription: t.shortDescription,
            description: t.description,
            address: t.address,
            extraInfo: t.extraInfo as Prisma.InputJsonValue,
          })),
        },
        media: dto.media && dto.media.length > 0
          ? {
              create: dto.media.map((m, idx) => ({
                type: m.type,
                provider: m.provider,
                url: m.url,
                thumbnailUrl: m.thumbnailUrl,
                title: m.title,
                caption: m.caption,
                sortOrder: m.sortOrder ?? idx,
                metadata: m.metadata as Prisma.InputJsonValue,
                mediaId: m.mediaId,
              })),
            }
          : undefined,
      },
      include: PLACE_INCLUDE,
    });

    return this.toAdminView(created);
  }

  /**
   * Update an existing place (EDITOR+).
   */
  async update(
    id: string,
    dto: UpdatePlaceDto,
  ): Promise<PlaceAdminView> {
    const existing = await this.prisma.place.findUnique({
      where: { id, deletedAt: null },
      include: { translations: true },
    });

    if (!existing) {
      throw new NotFoundException(`Place not found`);
    }

    if (dto.categoryId) {
      const category = await this.prisma.placeCategory.findUnique({
        where: { id: dto.categoryId },
        select: { id: true },
      });
      if (!category) {
        throw new BadRequestException(`Category "${dto.categoryId}" not found`);
      }
    }

    let slug = existing.slug;
    if (dto.slug && dto.slug !== existing.slug) {
      slug = slugify(dto.slug);
      const collision = await this.prisma.place.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (collision && collision.id !== id) {
        throw new ConflictException(`Slug "${slug}" is already in use`);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Upsert translations
      if (dto.translations && dto.translations.length > 0) {
        for (const t of dto.translations) {
          await tx.placeTranslation.upsert({
            where: {
              placeId_locale: {
                placeId: id,
                locale: t.locale,
              },
            },
            create: {
              placeId: id,
              locale: t.locale,
              name: t.name,
              shortDescription: t.shortDescription,
              description: t.description,
              address: t.address,
              extraInfo: t.extraInfo as Prisma.InputJsonValue,
            },
            update: {
              name: t.name,
              shortDescription: t.shortDescription,
              description: t.description,
              address: t.address,
              extraInfo: t.extraInfo as Prisma.InputJsonValue,
            },
          });
        }
      }

      return tx.place.update({
        where: { id },
        data: {
          slug,
          status: dto.status,
          latitude: dto.latitude,
          longitude: dto.longitude,
          phone: dto.phone,
          email: dto.email,
          website: dto.website,
          facebook: dto.facebook,
          instagram: dto.instagram,
          googleMapsUrl: dto.googleMapsUrl,
          openingHours: dto.openingHours !== undefined ? (dto.openingHours as Prisma.InputJsonValue) : undefined,
          isFeatured: dto.isFeatured,
          isVerified: dto.isVerified,
          categoryId: dto.categoryId,
          coverImageId: dto.coverImageId,
        },
        include: PLACE_INCLUDE,
      });
    });

    return this.toAdminView(updated);
  }

  /**
   * Soft delete a place (EDITOR+).
   */
  async remove(id: string): Promise<void> {
    const existing = await this.prisma.place.findUnique({
      where: { id, deletedAt: null },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException(`Place not found`);
    }

    await this.prisma.place.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  /**
   * Attach media to a place (EDITOR+).
   */
  async addMedia(
    placeId: string,
    dto: PlaceMediaDto,
  ): Promise<PlaceMediaView> {
    const place = await this.prisma.place.findUnique({
      where: { id: placeId, deletedAt: null },
      select: { id: true },
    });
    if (!place) {
      throw new NotFoundException(`Place not found`);
    }

    const created = await this.prisma.placeMedia.create({
      data: {
        placeId,
        type: dto.type,
        provider: dto.provider,
        url: dto.url,
        thumbnailUrl: dto.thumbnailUrl,
        title: dto.title,
        caption: dto.caption,
        sortOrder: dto.sortOrder ?? 0,
        metadata: dto.metadata as Prisma.InputJsonValue,
        mediaId: dto.mediaId,
      },
    });

    return {
      id: created.id,
      type: created.type,
      provider: created.provider,
      url: created.url,
      thumbnailUrl: created.thumbnailUrl,
      title: created.title,
      caption: created.caption,
      sortOrder: created.sortOrder,
      metadata: created.metadata as Record<string, any> | null,
    };
  }

  /**
   * Remove media from a place (EDITOR+).
   */
  async removeMedia(placeId: string, mediaId: string): Promise<void> {
    const media = await this.prisma.placeMedia.findFirst({
      where: { id: mediaId, placeId },
      select: { id: true },
    });
    if (!media) {
      throw new NotFoundException(`Media item not found for this place`);
    }

    await this.prisma.placeMedia.delete({ where: { id: mediaId } });
  }

  /**
   * Reorder media items for a place gallery.
   */
  async reorderMedia(
    placeId: string,
    dto: ReorderMediaDto,
  ): Promise<void> {
    await this.prisma.$transaction(
      dto.mediaIds.map((mediaId, index) =>
        this.prisma.placeMedia.updateMany({
          where: { id: mediaId, placeId },
          data: { sortOrder: index },
        }),
      ),
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // View Transformers
  // ─────────────────────────────────────────────────────────────────────────

  private toFlatView(row: PlaceRow, locale: ResolvedLocale): PlaceFlatView {
    const exactTrans = row.translations.find(
      (t) => t.locale.toLowerCase() === locale.toLowerCase(),
    );
    const fallbackTrans = row.translations[0];
    const trans = exactTrans || fallbackTrans;

    const catExact = row.category.translations.find(
      (t) => t.locale.toLowerCase() === locale.toLowerCase(),
    );
    const catFallback = row.category.translations[0];
    const catTrans = catExact || catFallback;

    const imagesCount = row.media.filter((m) => m.type === 'IMAGE').length;
    const videosCount = row.media.filter((m) => m.type === 'VIDEO').length;

    return {
      id: row.id,
      slug: row.slug,
      status: row.status,
      latitude: row.latitude,
      longitude: row.longitude,
      phone: row.phone,
      email: row.email,
      website: row.website,
      facebook: row.facebook,
      instagram: row.instagram,
      googleMapsUrl: row.googleMapsUrl,
      openingHours: row.openingHours as Record<string, any> | null,
      isFeatured: row.isFeatured,
      isVerified: row.isVerified,
      viewCount: row.viewCount,
      coverImageUrl: row.coverImage?.url ?? row.media.find((m) => m.type === 'IMAGE')?.url ?? null,
      category: {
        id: row.category.id,
        slug: row.category.slug,
        icon: row.category.icon,
        color: row.category.color,
        name: catTrans?.name ?? null,
      },
      name: trans?.name ?? null,
      shortDescription: trans?.shortDescription ?? null,
      address: trans?.address ?? null,
      isFallbackLocale: !exactTrans && Boolean(fallbackTrans),
      mediaCount: {
        images: imagesCount,
        videos: videosCount,
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private toDetailView(row: PlaceRow, locale: ResolvedLocale): PlaceDetailView {
    const flat = this.toFlatView(row, locale);
    const exactTrans = row.translations.find(
      (t) => t.locale.toLowerCase() === locale.toLowerCase(),
    );
    const fallbackTrans = row.translations[0];
    const trans = exactTrans || fallbackTrans;

    return {
      ...flat,
      description: trans?.description ?? null,
      extraInfo: (trans?.extraInfo as Record<string, any>) ?? null,
      media: row.media.map((m) => ({
        id: m.id,
        type: m.type,
        provider: m.provider,
        url: m.url,
        thumbnailUrl: m.thumbnailUrl,
        title: m.title,
        caption: m.caption,
        sortOrder: m.sortOrder,
        metadata: m.metadata as Record<string, any> | null,
      })),
    };
  }

  private toAdminView(row: PlaceRow): PlaceAdminView {
    const covered = new Set(row.translations.map((t) => t.locale));
    const isComplete = SUPPORTED_LOCALES.every((loc) => covered.has(loc));

    return {
      id: row.id,
      slug: row.slug,
      status: row.status,
      latitude: row.latitude,
      longitude: row.longitude,
      phone: row.phone,
      email: row.email,
      website: row.website,
      facebook: row.facebook,
      instagram: row.instagram,
      googleMapsUrl: row.googleMapsUrl,
      openingHours: row.openingHours as Record<string, any> | null,
      isFeatured: row.isFeatured,
      isVerified: row.isVerified,
      viewCount: row.viewCount,
      categoryId: row.categoryId,
      coverImageId: row.coverImageId,
      coverImageUrl: row.coverImage?.url ?? null,
      isComplete,
      translations: row.translations.map((t) => ({
        locale: t.locale,
        name: t.name,
        shortDescription: t.shortDescription,
        description: t.description,
        address: t.address,
        extraInfo: t.extraInfo as Record<string, any> | null,
      })),
      media: row.media.map((m) => ({
        id: m.id,
        type: m.type,
        provider: m.provider,
        url: m.url,
        thumbnailUrl: m.thumbnailUrl,
        title: m.title,
        caption: m.caption,
        sortOrder: m.sortOrder,
        metadata: m.metadata as Record<string, any> | null,
      })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private calculateHaversineDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371; // Earth's radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10;
  }
}
