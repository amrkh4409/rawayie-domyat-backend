// categories/categories.service.ts
//
// Everything under /categories (plan §6.4). Categories are the translatable
// taxonomy rows: a locale-independent `slug` (stable URL across languages), a
// self-referencing parentId for the "Tourism > Beaches" hierarchy (children
// are SetNull'd on delete — the DB handles that, §5.2), an ordering integer,
// and per-locale name/description in CategoryTranslation.
//
// Locale behavior (§6): GET endpoints resolve the requested locale (via the
// @Locale() decorator) and flatten the matching translation into the response
// — the frontend never unwraps a translations[] array for normal reads. A
// missing translation falls back to the other locale and sets
// `isFallbackLocale: true` instead of 404ing. `?locale=all` (admin manage
// view) returns the full translations[] + an `isComplete` flag so editors can
// see per-language coverage at a glance.
//
// Slugs are auto-generated from the EN (else first) translation name via
// slugify() and uniquified against the DB; an explicitly supplied slug that
// collides is a 409, never silently rewritten.

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Locale } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  LOCALE_ALL,
  SUPPORTED_LOCALES,
  type ResolvedLocale,
} from '../common/i18n/locale.constants';
import { ensureUniqueSlug, slugify } from '../common/utils/slugify';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { QueryCategoryDto } from './dto/query-category.dto';

const CATEGORY_INCLUDE = {
  translations: true,
} as const;

// findAll/list also fetch each category's direct children so the client can
// assemble the hierarchy without a second query (plan §6.4 "tree/list").
const CATEGORY_LIST_INCLUDE = {
  translations: true,
  children: true,
} as const;

const CATEGORY_DETAIL_INCLUDE = {
  translations: true,
  _count: { select: { articles: true } },
} as const;

type CategoryRow = Prisma.CategoryGetPayload<{
  include: typeof CATEGORY_INCLUDE;
}>;

// The minimal shape toView needs — every include variant satisfies it.
type CategoryRowBase = Pick<
  CategoryRow,
  'id' | 'slug' | 'parentId' | 'order' | 'translations'
>;

export interface CategoryTranslationView {
  locale: Locale;
  name: string;
  description: string | null;
}

export interface CategoryFlatView {
  id: string;
  slug: string;
  parentId: string | null;
  order: number;
  name: string | null;
  description: string | null;
  isFallbackLocale: boolean;
}

export interface CategoryAdminView {
  id: string;
  slug: string;
  parentId: string | null;
  order: number;
  translations: CategoryTranslationView[];
  isComplete: boolean;
}

export type CategoryView = CategoryFlatView | CategoryAdminView;

export type CategoryDetailView = CategoryView & { articleCount: number };

export type CategoryTreeNode = CategoryView & {
  children: CategoryTreeNode[];
};

export interface PaginatedCategories {
  items: CategoryView[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GET /categories — public tree/list, resolved to `locale`. Returns a flat,
   * paginated list ordered by `order` then creation time; each item carries
   * its parentId so the client can assemble the hierarchy. No filters in the
   * plan's §6.4 surface beyond locale + pagination.
   */
  async list(
    query: QueryCategoryDto,
    locale: ResolvedLocale,
  ): Promise<PaginatedCategories> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.category.findMany({
        include: CATEGORY_LIST_INCLUDE,
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.category.count(),
    ]);

    return {
      items: rows.map((row) => this.toView(row, locale)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /**
   * Flat category list, each item carrying its parentId (and its children
   * fetched for hierarchy assembly). Optional parentId narrows to one node's
   * direct children. Same per-locale flattening + fallback as list().
   */
  async findAll(
    locale: ResolvedLocale,
    parentId?: string,
  ): Promise<CategoryView[]> {
    const rows = await this.prisma.category.findMany({
      where: parentId === undefined ? undefined : { parentId },
      include: CATEGORY_LIST_INCLUDE,
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => this.toView(row, locale));
  }

  /**
   * Nested category tree, resolved to `locale`: root categories (parentId:
   * null) with their descendants recursively flattened at every level.
   * Built from a single flat fetch + in-memory assembly so it supports
   * arbitrary depth without N+1 queries or a brittle fixed-depth include.
   */
  async buildTree(locale: ResolvedLocale): Promise<CategoryTreeNode[]> {
    const rows = await this.prisma.category.findMany({
      include: CATEGORY_LIST_INCLUDE,
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });

    const nodes = new Map<string, CategoryTreeNode>();
    for (const row of rows) {
      nodes.set(row.id, { ...this.toView(row, locale), children: [] });
    }

    const tree: CategoryTreeNode[] = [];
    for (const row of rows) {
      const node = nodes.get(row.id);
      if (node === undefined) {
        continue; // unreachable; keeps the loop total
      }
      if (row.parentId !== null) {
        const parent = nodes.get(row.parentId);
        if (parent !== undefined) {
          parent.children.push(node);
          continue;
        }
      }
      tree.push(node);
    }
    return tree;
  }

  /**
   * GET /categories/:slug — public detail + article count, resolved to
   * `locale`. Same flattening/fallback as list(), single record.
   */
  async findBySlug(
    slug: string,
    locale: ResolvedLocale,
  ): Promise<CategoryDetailView> {
    const row = await this.prisma.category.findUnique({
      where: { slug },
      include: CATEGORY_DETAIL_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Category not found');
    }
    return { ...this.toView(row, locale), articleCount: row._count.articles };
  }

  /**
   * POST /categories — EDITOR+. Creates the parent row + all translation rows
   * in one transaction. Returns the admin view (full translations[]) so the
   * editor immediately sees what was saved in every locale.
   */
  async create(dto: CreateCategoryDto): Promise<CategoryAdminView> {
    const base = slugify(this.primaryName(dto.translations)) || 'category';
    const slug = await ensureUniqueSlug(base, (candidate) =>
      this.slugExists(candidate),
    );

    if (dto.parentId) {
      await this.assertParentExists(dto.parentId);
    }

    const row = await this.prisma.category.create({
      data: {
        slug,
        parentId: dto.parentId ?? null,
        order: dto.order ?? 0,
        translations: {
          create: dto.translations.map((t) => ({
            locale: t.locale,
            name: t.name,
            description: t.description ?? null,
          })),
        },
      },
      include: CATEGORY_INCLUDE,
    });
    return this.toAdminView(row);
  }

  /**
   * PATCH /categories/:id — EDITOR+. Partial update: only the fields present
   * in the body are touched. Translation entries are per-locale partial edits
   * (upsert by (categoryId, locale)) so editors can fix one language without
   * resending the other. parentId: null detaches from the hierarchy.
   */
  async update(id: string, dto: UpdateCategoryDto): Promise<CategoryAdminView> {
    const existing = await this.prisma.category.findUnique({
      where: { id },
      include: CATEGORY_INCLUDE,
    });
    if (!existing) {
      throw new NotFoundException('Category not found');
    }

    const data: Prisma.CategoryUncheckedUpdateInput = {};
    if (dto.slug !== undefined && dto.slug !== existing.slug) {
      if (await this.slugExists(dto.slug, id)) {
        throw new ConflictException(`Slug '${dto.slug}' is already in use`);
      }
      data.slug = dto.slug;
    }
    if (dto.parentId !== undefined) {
      if (dto.parentId === id) {
        throw new BadRequestException('A category cannot be its own parent');
      }
      if (dto.parentId !== null) {
        await this.assertParentExists(dto.parentId);
      }
      data.parentId = dto.parentId;
    }
    if (dto.order !== undefined) {
      data.order = dto.order;
    }

    const existingLocales = new Set(existing.translations.map((t) => t.locale));
    const upserts = (dto.translations ?? []).map((t) => {
      if (!existingLocales.has(t.locale) && t.name === undefined) {
        throw new BadRequestException(
          `name is required when adding a new ${t.locale} translation`,
        );
      }
      return this.prisma.categoryTranslation.upsert({
        where: { categoryId_locale: { categoryId: id, locale: t.locale } },
        update: {
          ...(t.name !== undefined ? { name: t.name } : {}),
          ...(t.description !== undefined
            ? { description: t.description }
            : {}),
        },
        create: {
          categoryId: id,
          locale: t.locale,
          name: t.name ?? '',
          description: t.description ?? null,
        },
      });
    });

    if (Object.keys(data).length > 0) {
      await this.prisma.category.update({ where: { id }, data });
    }
    if (upserts.length > 0) {
      await this.prisma.$transaction(upserts);
    }

    const updated = await this.prisma.category.findUnique({
      where: { id },
      include: CATEGORY_INCLUDE,
    });
    if (!updated) {
      throw new NotFoundException('Category not found');
    }
    return this.toAdminView(updated);
  }

  /**
   * DELETE /categories/:id — ADMIN+. Hard delete: translations cascade, and
   * child categories are reassigned via the parentId SetNull relation (§5.2)
   * — the DB does the cleanup, this method just maps the not-found case.
   */
  async remove(id: string): Promise<void> {
    try {
      await this.prisma.category.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Category not found');
      }
      throw error;
    }
  }

  private async assertParentExists(parentId: string): Promise<void> {
    const parent = await this.prisma.category.findUnique({
      where: { id: parentId },
      select: { id: true },
    });
    if (!parent) {
      throw new NotFoundException('Parent category not found');
    }
  }

  private primaryName(
    translations: Array<{ locale: Locale; name: string }>,
  ): string {
    const en = translations.find((t) => t.locale === Locale.EN);
    const chosen = en ?? translations[0];
    return chosen?.name ?? '';
  }

  private async slugExists(slug: string, excludeId?: string): Promise<boolean> {
    const clash = await this.prisma.category.findFirst({
      where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    return clash !== null;
  }

  private toView(row: CategoryRowBase, locale: ResolvedLocale): CategoryView {
    if (locale === LOCALE_ALL) {
      return this.toAdminView(row);
    }
    const exact = row.translations.find((t) => t.locale === locale);
    const used = exact ?? row.translations[0];
    return {
      id: row.id,
      slug: row.slug,
      parentId: row.parentId,
      order: row.order,
      name: used?.name ?? null,
      description: used?.description ?? null,
      isFallbackLocale: !exact,
    };
  }

  private toAdminView(row: CategoryRowBase): CategoryAdminView {
    return {
      id: row.id,
      slug: row.slug,
      parentId: row.parentId,
      order: row.order,
      translations: row.translations.map((t) => ({
        locale: t.locale,
        name: t.name,
        description: t.description,
      })),
      isComplete: SUPPORTED_LOCALES.every((l) =>
        row.translations.some((t) => t.locale === l),
      ),
    };
  }
}
