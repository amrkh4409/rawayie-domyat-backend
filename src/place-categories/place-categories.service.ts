// place-categories/place-categories.service.ts

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Prisma, Locale } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  LOCALE_ALL,
  SUPPORTED_LOCALES,
  type ResolvedLocale,
} from '../common/i18n/locale.constants';
import { ensureUniqueSlug, slugify } from '../common/utils/slugify';
import { CreatePlaceCategoryDto } from './dto/create-place-category.dto';
import { UpdatePlaceCategoryDto } from './dto/update-place-category.dto';
import { QueryPlaceCategoryDto } from './dto/query-place-category.dto';

const PLACE_CATEGORY_INCLUDE = {
  translations: true,
  _count: {
    select: {
      places: {
        where: { deletedAt: null, status: 'PUBLISHED' as const },
      },
    },
  },
} as const;

type PlaceCategoryRow = Prisma.PlaceCategoryGetPayload<{
  include: typeof PLACE_CATEGORY_INCLUDE;
}>;

export interface PlaceCategoryTranslationView {
  locale: Locale;
  name: string;
  description: string | null;
}

export interface PlaceCategoryFlatView {
  id: string;
  slug: string;
  icon: string;
  color: string | null;
  parentId: string | null;
  order: number;
  name: string | null;
  description: string | null;
  isFallbackLocale: boolean;
  placeCount: number;
  translations?: PlaceCategoryTranslationView[];
}

export interface PlaceCategoryAdminView {
  id: string;
  slug: string;
  icon: string;
  color: string | null;
  parentId: string | null;
  order: number;
  translations: PlaceCategoryTranslationView[];
  isComplete: boolean;
  placeCount: number;
}

export type PlaceCategoryView = PlaceCategoryFlatView | PlaceCategoryAdminView;

@Injectable()
export class PlaceCategoriesService {
  private readonly logger = new Logger(PlaceCategoriesService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Public /place-categories listing.
   * Resolves to the requested locale, returning flat views by default, or
   * admin view with all translations if locale='all'.
   */
  async list(
    query: QueryPlaceCategoryDto,
    locale: ResolvedLocale,
  ): Promise<{
    data: PlaceCategoryView[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;

    const where: Prisma.PlaceCategoryWhereInput = {};
    if (query.parentId === 'root') {
      where.parentId = null;
    } else if (query.parentId) {
      where.parentId = query.parentId;
    }

    try {
      const [total, rows] = await Promise.all([
        this.prisma.placeCategory.count({ where }),
        this.prisma.placeCategory.findMany({
          where,
          include: PLACE_CATEGORY_INCLUDE,
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          skip,
          take: limit,
        }),
      ]);

      if (rows.length === 0) {
        return this.listFromFallback(locale);
      }

      const data = rows.map((row) => this.toView(row, locale));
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
      this.logger.warn(
        `Database unreachable, falling back to places-dataset.json: ${(err as any)?.message}`,
      );
      return this.listFromFallback(locale);
    }
  }

  private listFromFallback(locale: ResolvedLocale) {
    try {
      const datasetPath = path.join(
        process.cwd(),
        'prisma',
        'places-dataset.json',
      );
      if (fs.existsSync(datasetPath)) {
        const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
        const categories = dataset.categories || [];
        const data = categories.map((cat: any) => {
          const exact = cat.translations?.find(
            (t: any) => t.locale.toLowerCase() === locale.toLowerCase(),
          );
          const fallback = cat.translations?.[0];
          return {
            id: cat.slug,
            slug: cat.slug,
            icon: cat.icon,
            color: cat.color,
            parentId: null,
            order: cat.order,
            name: exact?.name || fallback?.name || cat.slug,
            description: exact?.description || fallback?.description || null,
            isFallbackLocale: !exact,
            placeCount:
              dataset.places?.filter((p: any) => p.categorySlug === cat.slug)
                .length || 0,
            translations: cat.translations || [],
          };
        });
        return {
          data,
          meta: {
            total: data.length,
            page: 1,
            limit: 50,
            totalPages: 1,
          },
        };
      }
    } catch (e) {
      this.logger.error(
        'Fallback dataset read error in PlaceCategoriesService',
        e,
      );
    }
    return { data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } };
  }

  /**
   * Find a single category by slug.
   */
  async findBySlug(
    slug: string,
    locale: ResolvedLocale,
  ): Promise<PlaceCategoryView> {
    try {
      const row = await this.prisma.placeCategory.findUnique({
        where: { slug },
        include: PLACE_CATEGORY_INCLUDE,
      });

      if (!row) {
        throw new NotFoundException(
          `Place category with slug "${slug}" not found`,
        );
      }

      return this.toView(row, locale);
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      const fallbackList = this.listFromFallback(locale);
      const found = fallbackList.data.find((c: any) => c.slug === slug);
      if (found) return found;
      throw new NotFoundException(
        `Place category with slug "${slug}" not found`,
      );
    }
  }

  /**
   * Find a single category by id (for internal checks / updates).
   */
  async findById(
    id: string,
    locale: ResolvedLocale = 'all',
  ): Promise<PlaceCategoryView> {
    const row = await this.prisma.placeCategory.findUnique({
      where: { id },
      include: PLACE_CATEGORY_INCLUDE,
    });

    if (!row) {
      throw new NotFoundException(`Place category not found`);
    }

    return this.toView(row, locale);
  }

  /**
   * Create a new place category (EDITOR+).
   */
  async create(dto: CreatePlaceCategoryDto): Promise<PlaceCategoryAdminView> {
    // Validate parent if specified
    if (dto.parentId) {
      const parent = await this.prisma.placeCategory.findUnique({
        where: { id: dto.parentId },
        select: { id: true },
      });
      if (!parent) {
        throw new BadRequestException(
          `Parent category "${dto.parentId}" not found`,
        );
      }
    }

    // Resolve or generate slug
    let slug = dto.slug ? slugify(dto.slug) : '';
    if (!slug) {
      const preferred =
        dto.translations.find((t) => t.locale === Locale.EN)?.name ||
        dto.translations[0]?.name ||
        'place-category';
      slug = await ensureUniqueSlug(preferred, (candidate) =>
        this.prisma.placeCategory
          .findUnique({ where: { slug: candidate }, select: { id: true } })
          .then((res) => Boolean(res)),
      );
    } else {
      const existing = await this.prisma.placeCategory.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(`Slug "${slug}" is already in use`);
      }
    }

    const created = await this.prisma.placeCategory.create({
      data: {
        slug,
        icon: dto.icon,
        color: dto.color,
        parentId: dto.parentId,
        order: dto.order ?? 0,
        translations: {
          create: dto.translations.map((t) => ({
            locale: t.locale,
            name: t.name,
            description: t.description,
          })),
        },
      },
      include: PLACE_CATEGORY_INCLUDE,
    });

    return this.toView(created, 'all') as PlaceCategoryAdminView;
  }

  /**
   * Update an existing place category (EDITOR+).
   */
  async update(
    id: string,
    dto: UpdatePlaceCategoryDto,
  ): Promise<PlaceCategoryAdminView> {
    const existing = await this.prisma.placeCategory.findUnique({
      where: { id },
      include: { translations: true },
    });

    if (!existing) {
      throw new NotFoundException(`Place category not found`);
    }

    if (dto.parentId !== undefined) {
      if (dto.parentId === id) {
        throw new BadRequestException('A category cannot be its own parent');
      }
      if (dto.parentId !== null) {
        const parent = await this.prisma.placeCategory.findUnique({
          where: { id: dto.parentId },
          select: { id: true },
        });
        if (!parent) {
          throw new BadRequestException(
            `Parent category "${dto.parentId}" not found`,
          );
        }
      }
    }

    let slug = existing.slug;
    if (dto.slug && dto.slug !== existing.slug) {
      slug = slugify(dto.slug);
      const collision = await this.prisma.placeCategory.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (collision && collision.id !== id) {
        throw new ConflictException(`Slug "${slug}" is already in use`);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.translations && dto.translations.length > 0) {
        for (const t of dto.translations) {
          await tx.placeCategoryTranslation.upsert({
            where: {
              categoryId_locale: {
                categoryId: id,
                locale: t.locale,
              },
            },
            create: {
              categoryId: id,
              locale: t.locale,
              name: t.name,
              description: t.description,
            },
            update: {
              name: t.name,
              description: t.description,
            },
          });
        }
      }

      return tx.placeCategory.update({
        where: { id },
        data: {
          slug,
          icon: dto.icon !== undefined ? dto.icon : undefined,
          color: dto.color !== undefined ? dto.color : undefined,
          parentId: dto.parentId !== undefined ? dto.parentId : undefined,
          order: dto.order !== undefined ? dto.order : undefined,
        },
        include: PLACE_CATEGORY_INCLUDE,
      });
    });

    return this.toView(updated, 'all') as PlaceCategoryAdminView;
  }

  /**
   * Delete a place category (ADMIN+).
   */
  async remove(id: string): Promise<void> {
    const existing = await this.prisma.placeCategory.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException(`Place category not found`);
    }

    await this.prisma.placeCategory.delete({ where: { id } });
  }

  /**
   * Shape helper resolving requested locale.
   */
  private toView(
    row: PlaceCategoryRow,
    locale: ResolvedLocale,
  ): PlaceCategoryView {
    const placeCount = row._count?.places ?? 0;

    if (locale === LOCALE_ALL) {
      const covered = new Set(row.translations.map((t) => t.locale));
      const isComplete = SUPPORTED_LOCALES.every((loc) => covered.has(loc));

      return {
        id: row.id,
        slug: row.slug,
        icon: row.icon,
        color: row.color,
        parentId: row.parentId,
        order: row.order,
        placeCount,
        isComplete,
        translations: row.translations.map((t) => ({
          locale: t.locale,
          name: t.name,
          description: t.description,
        })),
      };
    }

    const translations = row.translations.map((t) => ({
      locale: t.locale,
      name: t.name,
      description: t.description,
    }));

    const exact = row.translations.find(
      (t) => t.locale.toLowerCase() === locale.toLowerCase(),
    );
    if (exact) {
      return {
        id: row.id,
        slug: row.slug,
        icon: row.icon,
        color: row.color,
        parentId: row.parentId,
        order: row.order,
        name: exact.name,
        description: exact.description,
        isFallbackLocale: false,
        placeCount,
        translations,
      };
    }

    const fallback = row.translations[0];
    return {
      id: row.id,
      slug: row.slug,
      icon: row.icon,
      color: row.color,
      parentId: row.parentId,
      order: row.order,
      name: fallback?.name ?? null,
      description: fallback?.description ?? null,
      isFallbackLocale: Boolean(fallback),
      placeCount,
      translations,
    };
  }
}
