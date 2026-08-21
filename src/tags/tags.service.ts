// tags/tags.service.ts
//
// Everything under /tags (plan §6.5). Tags are the lightweight taxonomy rows:
// a locale-independent `slug` and a per-locale `name` in TagTranslation (no
// description — tags are just labels). They're attached to articles via the
// ArticleTag join table (§5.2), which this module doesn't touch yet.
//
// POST /tags is "create-if-not-exists": an author tagging their own article
// sends the name, the service derives the slug, and returns the existing tag
// if one already has that slug — no duplicate rows, no 409 to fight in the
// tagging flow. Locale behavior is identical to categories (§6): reads resolve
// the requested locale and flatten the matching translation, falling back to
// the other locale with `isFallbackLocale: true`; `?locale=all` returns the
// full translations[] + `isComplete`.

import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Locale } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  LOCALE_ALL,
  SUPPORTED_LOCALES,
  type ResolvedLocale,
} from '../common/i18n/locale.constants';
import { slugify } from '../common/utils/slugify';
import { CreateTagDto } from './dto/create-tag.dto';
import { QueryTagDto } from './dto/query-tag.dto';

const TAG_INCLUDE = {
  translations: true,
} as const;

type TagRow = Prisma.TagGetPayload<{ include: typeof TAG_INCLUDE }>;

export interface TagTranslationView {
  locale: Locale;
  name: string;
}

export interface TagFlatView {
  id: string;
  slug: string;
  name: string | null;
  isFallbackLocale: boolean;
}

export interface TagAdminView {
  id: string;
  slug: string;
  translations: TagTranslationView[];
  isComplete: boolean;
}

export type TagView = TagFlatView | TagAdminView;

export interface PaginatedTags {
  items: TagView[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

@Injectable()
export class TagsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GET /tags — public list with optional name search, resolved to `locale`.
   * Search matches any translation row case-insensitively (a tag exists once,
   * so this is an OR-over-locales match, not a per-locale filter).
   */
  async list(
    query: QueryTagDto,
    locale: ResolvedLocale,
  ): Promise<PaginatedTags> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.TagWhereInput = {};
    if (query.search) {
      where.translations = {
        some: { name: { contains: query.search, mode: 'insensitive' } },
      };
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.tag.findMany({
        where,
        include: TAG_INCLUDE,
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.tag.count({ where }),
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
   * POST /tags — AUTHOR+. Create-if-not-exists: derive the slug from the EN
   * (else first) name; if a tag already has that slug, return it untouched.
   * Otherwise create the tag + its translation rows. Returns the admin view so
   * the caller immediately gets a usable tag id to attach to an article.
   */
  async create(dto: CreateTagDto): Promise<TagAdminView> {
    const base = slugify(this.primaryName(dto.translations)) || 'tag';

    const existing = await this.prisma.tag.findFirst({
      where: { slug: base },
      include: TAG_INCLUDE,
    });
    if (existing) {
      return this.toAdminView(existing);
    }

    const row = await this.prisma.tag.create({
      data: {
        slug: base,
        translations: {
          create: dto.translations.map((t) => ({
            locale: t.locale,
            name: t.name,
          })),
        },
      },
      include: TAG_INCLUDE,
    });
    return this.toAdminView(row);
  }

  /**
   * DELETE /tags/:id — EDITOR+. Hard delete; TagTranslation rows cascade and
   * the ArticleTag join rows cascade too (§5.2). Maps the not-found case.
   */
  async remove(id: string): Promise<void> {
    try {
      await this.prisma.tag.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Tag not found');
      }
      throw error;
    }
  }

  private primaryName(
    translations: Array<{ locale: Locale; name: string }>,
  ): string {
    const en = translations.find((t) => t.locale === Locale.EN);
    const chosen = en ?? translations[0];
    return chosen?.name ?? '';
  }

  private toView(row: TagRow, locale: ResolvedLocale): TagView {
    if (locale === LOCALE_ALL) {
      return this.toAdminView(row);
    }
    const exact = row.translations.find((t) => t.locale === locale);
    const used = exact ?? row.translations[0];
    return {
      id: row.id,
      slug: row.slug,
      name: used?.name ?? null,
      isFallbackLocale: !exact,
    };
  }

  private toAdminView(row: TagRow): TagAdminView {
    return {
      id: row.id,
      slug: row.slug,
      translations: row.translations.map((t) => ({
        locale: t.locale,
        name: t.name,
      })),
      isComplete: SUPPORTED_LOCALES.every((l) =>
        row.translations.some((t) => t.locale === l),
      ),
    };
  }
}
