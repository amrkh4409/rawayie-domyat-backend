// articles/articles.service.ts
//
// Everything under /articles (plan §6.3). Articles are the core content rows:
// a locale-independent `slug`, a language-agnostic `status` state machine
// (DRAFT → PENDING_REVIEW → PUBLISHED, with REJECTED/ARCHIVED/SCHEDULED), an
// owning author, and per-locale title/excerpt/content in ArticleTranslation.
//
// The route surface and view contracts are fixed here. create()/update(),
// findMine(), the public list() and findBySlug() are implemented (M3 steps —
// they follow the CategoriesService patterns from M2); the remaining methods
// still throw NotImplementedException until their workflow steps land.
//
// Rich-text content is sanitized server-side (allow-list HTML, §4.6) before
// it is ever persisted — see sanitizeRichText() below.
//
// Status transitions are strictly validated (a REJECTED article cannot be
// published, a PUBLISHED article cannot be submitted again, etc.). Reads
// resolve the requested locale via @Locale() and flatten the matching
// translation; a missing translation falls back with `isFallbackLocale: true`
// (§6), and `?locale=all` returns the full translations[] + `isComplete`.

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotImplementedException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ArticleStatus, Locale } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  DOMAIN_EVENTS,
  type ArticlePublishedEvent,
  type ArticleRejectedEvent,
} from '../common/events/domain-events';
import {
  LOCALE_ALL,
  SUPPORTED_LOCALES,
  type ResolvedLocale,
} from '../common/i18n/locale.constants';
import { ensureUniqueSlug, slugify } from '../common/utils/slugify';
import { sanitizeRichText } from '../common/utils/sanitize-html.util';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { CreateArticleDto } from './dto/create-article.dto';
import { UpdateArticleDto } from './dto/update-article.dto';
import { QueryArticleDto, type ArticleSort } from './dto/query-article.dto';
import { RejectArticleDto } from './dto/reject-article.dto';
import { ALLOWED_TRANSITIONS } from './article-status.transitions';

// Everything create/update must return to build the admin view: all
// translations (for per-locale flattening + isComplete), the tag ids, and the
// resolved cover media fields (`cover` — §11.6).
const ARTICLE_ADMIN_INCLUDE = {
  translations: true,
  tags: { select: { tagId: true } },
  coverImage: { select: { id: true, url: true, alt: true } },
} as const;

// The full rows the public feed needs: every translation (flattening + admin
// view), the author (flat view name), the tag ids (admin view), and the
// resolved cover media fields so ArticleFlatView can expose `cover` without an
// N+1 lookup (§39.15).
const ARTICLE_LIST_INCLUDE = {
  translations: true,
  author: { select: { id: true, name: true } },
  tags: { select: { tagId: true } },
  coverImage: { select: { id: true, url: true, alt: true } },
} as const;

type ArticleListRow = Prisma.ArticleGetPayload<{
  include: typeof ARTICLE_LIST_INCLUDE;
}>;

// The minimal shape update() needs to diff tags and translations without
// pulling the (potentially large) content bodies.
const ARTICLE_EXISTING_INCLUDE = {
  translations: { select: { locale: true } },
  tags: { select: { tagId: true } },
} as const;

type ArticleAdminRow = Prisma.ArticleGetPayload<{
  include: typeof ARTICLE_ADMIN_INCLUDE;
}>;

export interface ArticleTranslationView {
  locale: Locale;
  title: string;
  excerpt: string | null;
  content: string;
  readingTimeMinutes: number | null;
}

/** Resolved cover media fields on the article views (§11.6 / §39.15). */
export interface CoverImageView {
  id: string;
  url: string;
  alt: string | null;
}

export interface ArticleFlatView {
  id: string;
  slug: string;
  status: ArticleStatus;
  author: { id: string; name: string };
  categoryId: string | null;
  cover: CoverImageView | null;
  title: string | null;
  excerpt: string | null;
  publishedAt: Date | null;
  scheduledAt: Date | null;
  viewCount: number;
  isFallbackLocale: boolean;
}

export interface ArticleAdminView {
  id: string;
  slug: string;
  status: ArticleStatus;
  authorId: string;
  categoryId: string | null;
  coverImageId: string | null;
  cover: CoverImageView | null;
  translations: ArticleTranslationView[];
  tagIds: string[];
  isComplete: boolean;
  publishedAt: Date | null;
  scheduledAt: Date | null;
  isFeatured: boolean;
}

export type ArticleView = ArticleFlatView | ArticleAdminView;

export type ArticleDetailView =
  | (ArticleFlatView & {
      content: string | null;
      readingTimeMinutes: number | null;
    })
  | ArticleAdminView;

export interface PaginatedArticlesMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedArticles {
  data: ArticleView[];
  meta: PaginatedArticlesMeta;
}

@Injectable()
export class ArticlesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * GET /articles — public feed of PUBLISHED articles, resolved to `locale`,
   * filtered by categoryId/tagId + search, sorted and paginated (§6.3). The
   * base status/deletedAt filter is unconditional — no query param can widen
   * it, so a draft never leaks. Search runs through the generated tsvector
   * column via $queryRaw (the one query in this module that skips the Prisma
   * builder), matched against the requested locale's translation row. Returns
   * the { data, meta } envelope: data is the per-locale flattened view list
   * (admin view for ?locale=all); meta carries the pagination bookkeeping.
   */
  async list(
    query: QueryArticleDto,
    locale: ResolvedLocale,
  ): Promise<PaginatedArticles> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.ArticleWhereInput = {
      status: ArticleStatus.PUBLISHED,
      deletedAt: null,
    };
    if (query.categoryId !== undefined) {
      where.categoryId = query.categoryId;
    }
    if (query.tagId !== undefined) {
      where.tags = { some: { tagId: query.tagId } };
    }
    const search = query.search?.trim();
    if (search) {
      const searchLocales =
        locale === LOCALE_ALL ? [...SUPPORTED_LOCALES] : [locale];
      where.id = {
        in: await this.searchPublishedArticleIds(searchLocales, search),
      };
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.article.findMany({
        where,
        include: ARTICLE_LIST_INCLUDE,
        orderBy: this.orderByFor(query.sort ?? 'newest'),
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.article.count({ where }),
    ]);

    return {
      data: rows.map((row) =>
        locale === LOCALE_ALL
          ? this.toAdminView(row)
          : this.toFlatView(row, locale),
      ),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * GET /articles/mine — AUTHOR+. The requester's own articles across ALL
   * statuses (drafts, in-review, published, rejected…). `?locale=all` returns
   * the admin view with per-language completeness (§6.3) — the author
   * dashboard needs to see which languages each article still lacks, which a
   * single flattened object cannot express.
   */
  async findMine(
    user: JwtPayload,
    query: QueryArticleDto,
    locale: ResolvedLocale,
  ): Promise<PaginatedArticles> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    // Own articles across EVERY status — no status clause here (unlike
    // list(), which pins PUBLISHED), so drafts/in-review/rejected rows all
    // show up. Soft-deleted rows are still excluded.
    const where: Prisma.ArticleWhereInput = {
      authorId: user.sub,
      deletedAt: null,
    };
    if (query.categoryId !== undefined) {
      where.categoryId = query.categoryId;
    }
    if (query.tagId !== undefined) {
      where.tags = { some: { tagId: query.tagId } };
    }
    // query.search is intentionally NOT wired here: searchPublishedArticleIds()
    // only matches PUBLISHED rows, which would contradict the all-statuses
    // contract of this endpoint.

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.article.findMany({
        where,
        include: ARTICLE_LIST_INCLUDE,
        orderBy: this.orderByFor(query.sort ?? 'newest'),
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.article.count({ where }),
    ]);

    return {
      data: rows.map((row) =>
        locale === LOCALE_ALL
          ? this.toAdminView(row)
          : this.toFlatView(row, locale),
      ),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * GET /articles/admin — EDITOR+. Every author's articles across ALL statuses
   * (DRAFT/PENDING_REVIEW/PUBLISHED/SCHEDULED/REJECTED/ARCHIVED), not just the
   * caller's own. This is findMine() with the `authorId: user.sub` filter
   * removed — closing the §39.1 admin-listing gap that forced the frontend to
   * fall back on /articles/mine. Soft-deleted rows are still excluded. Same
   * { data, meta } envelope; ?locale=all returns the full admin view.
   */
  async findAllAdmin(
    query: QueryArticleDto,
    locale: ResolvedLocale,
  ): Promise<PaginatedArticles> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.ArticleWhereInput = {
      deletedAt: null,
    };
    if (query.categoryId !== undefined) {
      where.categoryId = query.categoryId;
    }
    if (query.tagId !== undefined) {
      where.tags = { some: { tagId: query.tagId } };
    }
    // query.search intentionally not wired here for the same reason as
    // findMine(): searchPublishedArticleIds() only matches PUBLISHED rows,
    // which would contradict this endpoint's all-statuses contract.

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.article.findMany({
        where,
        include: ARTICLE_LIST_INCLUDE,
        orderBy: this.orderByFor(query.sort ?? 'newest'),
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.article.count({ where }),
    ]);

    return {
      data: rows.map((row) =>
        locale === LOCALE_ALL
          ? this.toAdminView(row)
          : this.toFlatView(row, locale),
      ),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * GET /articles/:slug — public PUBLISHED detail, resolved to `locale`.
   * Same base filter as list(): only PUBLISHED, non-deleted rows are visible
   * here, so a draft or in-review article is a 404 even if its slug is known —
   * authors/editors reading their own drafts go through the guarded admin
   * path instead of this public route. Flattening/fallback mirrors
   * toFlatView (exact locale else first translation + isFallbackLocale), with
   * content + readingTimeMinutes from the same translation; ?locale=all
   * returns the admin view like list(). The viewCount is bumped
   * fire-and-forget: the write is not awaited and its failure is swallowed,
   * so a metrics increment can never 500 the article being read (§6.3).
   */
  async findBySlug(
    slug: string,
    locale: ResolvedLocale,
  ): Promise<ArticleDetailView> {
    const row = await this.prisma.article.findFirst({
      where: { OR: [{ slug }, { id: slug }], status: ArticleStatus.PUBLISHED, deletedAt: null },
      include: ARTICLE_LIST_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Article not found');
    }

    // Fire-and-forget counter bump — never await it, never let it error the
    // response. The .catch swallows write failures entirely.
    void this.prisma.article
      .update({
        where: { id: row.id },
        data: { viewCount: { increment: 1 } },
      })
      .catch(() => undefined);

    return locale === LOCALE_ALL
      ? this.toAdminView(row)
      : this.toDetailView(row, locale);
  }

  /**
   * POST /articles — AUTHOR+. Creates a DRAFT + all translation rows in one
   * Prisma call (nested writes), with the slug auto-generated from the EN
   * (else first) translation title via slugify() + ensureUniqueSlug(). Returns
   * the admin view so the author sees every saved locale.
   */
  async create(
    dto: CreateArticleDto,
    authorId: string,
  ): Promise<ArticleAdminView> {
    const base = slugify(this.primaryTitle(dto.translations)) || 'article';
    const slug = await ensureUniqueSlug(base, (candidate) =>
      this.slugExists(candidate),
    );

    try {
      const row = await this.prisma.article.create({
        data: {
          slug,
          authorId,
          status: ArticleStatus.DRAFT,
          categoryId: dto.categoryId ?? null,
          coverImageId: dto.coverImageId ?? null,
          isFeatured: dto.isFeatured ?? false,
          translations: {
            create: dto.translations.map((t) => ({
              locale: t.locale,
              title: t.title,
              excerpt: t.excerpt ?? null,
              content: sanitizeRichText(t.content),
              readingTimeMinutes: t.readingTimeMinutes ?? null,
            })),
          },
          // Fresh article: no ArticleTag rows can exist for its new id, so a
          // plain nested create is the safe form of "connect or create by
          // tagId" — each row links an existing tag by id.
          tags: {
            create: (dto.tagIds ?? []).map((tagId) => ({
              tag: { connect: { id: tagId } },
            })),
          },
        },
        include: ARTICLE_ADMIN_INCLUDE,
      });
      return this.toAdminView(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') {
          throw new BadRequestException('One or more tagIds do not exist');
        }
        if (error.code === 'P2003') {
          throw new BadRequestException(
            'categoryId or coverImageId does not reference an existing record',
          );
        }
      }
      throw error;
    }
  }

  /**
   * PATCH /articles/:id — owner or EDITOR+. Partial update: only the fields
   * present in the body are touched. Translation entries upsert by
   * (articleId, locale) — @@unique([articleId, locale]) makes the race-free
   * upsert safe — so fixing one language never touches the others (§6.3).
   * When tagIds are present they are diffed against the existing ArticleTag
   * rows (removed deleted, added created) instead of delete-all-then-recreate,
   * so the article never shows zero tags mid-request.
   */
  async update(id: string, dto: UpdateArticleDto): Promise<ArticleAdminView> {
    const existing = await this.prisma.article.findFirst({
      where: { id, deletedAt: null },
      include: ARTICLE_EXISTING_INCLUDE,
    });
    if (!existing) {
      throw new NotFoundException('Article not found');
    }

    const data: Prisma.ArticleUncheckedUpdateInput = {};
    if (dto.categoryId !== undefined) {
      data.categoryId = dto.categoryId;
    }
    if (dto.coverImageId !== undefined) {
      data.coverImageId = dto.coverImageId;
    }
    if (dto.isFeatured !== undefined) {
      data.isFeatured = dto.isFeatured;
    }

    if (dto.tagIds !== undefined) {
      const current = new Set(existing.tags.map((t) => t.tagId));
      const incoming = new Set(dto.tagIds);
      data.tags = {
        deleteMany: [...current]
          .filter((tagId) => !incoming.has(tagId))
          .map((tagId) => ({ tagId })),
        create: dto.tagIds
          .filter((tagId) => !current.has(tagId))
          .map((tagId) => ({ tag: { connect: { id: tagId } } })),
      };
    }

    // Every translation entry carries the full ArticleTranslationDto shape
    // (title + content are required), so update == create here. Content is
    // sanitized once per entry and the same value is reused in both the
    // update and create branches of the upsert.
    const upserts = (dto.translations ?? []).map((t) => {
      const content = sanitizeRichText(t.content);
      return this.prisma.articleTranslation.upsert({
        where: { articleId_locale: { articleId: id, locale: t.locale } },
        update: {
          title: t.title,
          excerpt: t.excerpt ?? null,
          content,
          readingTimeMinutes: t.readingTimeMinutes ?? null,
        },
        create: {
          articleId: id,
          locale: t.locale,
          title: t.title,
          excerpt: t.excerpt ?? null,
          content,
          readingTimeMinutes: t.readingTimeMinutes ?? null,
        },
      });
    });

    if (Object.keys(data).length > 0) {
      try {
        await this.prisma.article.update({ where: { id }, data });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
          if (error.code === 'P2025') {
            throw new BadRequestException('One or more tagIds do not exist');
          }
          if (error.code === 'P2003') {
            throw new BadRequestException(
              'categoryId or coverImageId does not reference an existing record',
            );
          }
        }
        throw error;
      }
    }
    if (upserts.length > 0) {
      await this.prisma.$transaction(upserts);
    }

    const updated = await this.prisma.article.findFirst({
      where: { id, deletedAt: null },
      include: ARTICLE_ADMIN_INCLUDE,
    });
    if (!updated) {
      throw new NotFoundException('Article not found');
    }
    return this.toAdminView(updated);
  }

  /**
   * DELETE /articles/:id — owner or EDITOR+. Soft delete (sets deletedAt;
   * translations cascade physically, the row stays for audit).
   */
  remove(_id: string, _user: JwtPayload): Promise<void> {
    throw new NotImplementedException('ArticlesService.remove');
  }

  /**
   * PATCH /articles/:id/submit — owner. DRAFT → PENDING_REVIEW per
   * ALLOWED_TRANSITIONS; anything else is a 409. Ownership is enforced by
   * OwnerOrRolesGuard, so no user parameter is needed here.
   */
  submit(id: string): Promise<ArticleAdminView> {
    return this.transition(id, ArticleStatus.PENDING_REVIEW, 'submit');
  }

  /**
   * PATCH /articles/:id/publish — EDITOR+. PENDING_REVIEW/SCHEDULED →
   * PUBLISHED per ALLOWED_TRANSITIONS; 409 on any other status. publishedAt is
   * set on the first publish and preserved afterwards (there is no
   * ARCHIVED→PUBLISHED re-publish path today, but the guard keeps the original
   * date safe if one is ever added).
   */
  publish(id: string): Promise<ArticleAdminView> {
    return this.transition(id, ArticleStatus.PUBLISHED, 'publish');
  }

  /**
   * PATCH /articles/:id/reject — EDITOR+. PENDING_REVIEW → REJECTED per
   * ALLOWED_TRANSITIONS; 409 on any other status. The mandatory reason
   * (RejectArticleDto) is NOT persisted yet — that decision (schema column vs
   * audit log) is still open. It IS forwarded to the rejected notification so
   * the author sees why.
   */
  reject(id: string, dto: RejectArticleDto): Promise<ArticleAdminView> {
    return this.transition(id, ArticleStatus.REJECTED, 'reject', dto.reason);
  }

  /**
   * PATCH /articles/:id/archive — EDITOR+. PUBLISHED/SCHEDULED → ARCHIVED per
   * ALLOWED_TRANSITIONS; 409 on any other status.
   */
  archive(id: string): Promise<ArticleAdminView> {
    return this.transition(id, ArticleStatus.ARCHIVED, 'archive');
  }

  /**
   * Shared state-machine step: loads the article (soft-deleted rows are
   * invisible), rejects any transition the ALLOWED_TRANSITIONS map does not
   * permit (ConflictException/409), applies it, and returns the admin view.
   * publishedAt is only written on the first publish — the existing value is
   * preserved on any future path that republishes.
   */
  private async transition(
    id: string,
    target: ArticleStatus,
    action: string,
    reason?: string,
  ): Promise<ArticleAdminView> {
    const existing = await this.prisma.article.findFirst({
      where: { id, deletedAt: null },
      select: { status: true, publishedAt: true, authorId: true, slug: true },
    });
    if (!existing) {
      throw new NotFoundException('Article not found');
    }

    if (!ALLOWED_TRANSITIONS[existing.status].includes(target)) {
      throw new ConflictException(
        `Cannot ${action} an article in ${existing.status} status`,
      );
    }

    const data: Prisma.ArticleUncheckedUpdateInput = { status: target };
    if (target === ArticleStatus.PUBLISHED && existing.publishedAt === null) {
      data.publishedAt = new Date();
    }

    const updated = await this.prisma.article.update({
      where: { id },
      data,
      include: ARTICLE_ADMIN_INCLUDE,
    });

    // Emit article.published on first publish so NotificationsModule can act.
    if (target === ArticleStatus.PUBLISHED) {
      this.events.emit(DOMAIN_EVENTS.ARTICLE_PUBLISHED, {
        articleId: id,
        authorId: existing.authorId,
        slug: existing.slug,
      } satisfies ArticlePublishedEvent);
    }

    // Emit article.rejected so the author is notified (M10).
    if (target === ArticleStatus.REJECTED) {
      this.events.emit(DOMAIN_EVENTS.ARTICLE_REJECTED, {
        articleId: id,
        authorId: existing.authorId,
        slug: existing.slug,
        reason,
      } satisfies ArticleRejectedEvent);
    }

    return this.toAdminView(updated);
  }

  private primaryTitle(
    translations: Array<{ locale: Locale; title: string }>,
  ): string {
    const en = translations.find((t) => t.locale === Locale.EN);
    const chosen = en ?? translations[0];
    return chosen?.title ?? '';
  }

  private async slugExists(slug: string, excludeId?: string): Promise<boolean> {
    const clash = await this.prisma.article.findFirst({
      where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    return clash !== null;
  }

  private toFlatView(row: ArticleListRow, locale: Locale): ArticleFlatView {
    const exact = row.translations.find((t) => t.locale === locale);
    const used = exact ?? row.translations[0];
    return {
      id: row.id,
      slug: row.slug,
      status: row.status,
      author: { id: row.author.id, name: row.author.name },
      categoryId: row.categoryId,
      cover: this.toCoverView(row.coverImage),
      title: used?.title ?? null,
      excerpt: used?.excerpt ?? null,
      publishedAt: row.publishedAt,
      scheduledAt: row.scheduledAt,
      viewCount: row.viewCount,
      isFallbackLocale: !exact,
    };
  }

  private toDetailView(row: ArticleListRow, locale: Locale): ArticleDetailView {
    const exact = row.translations.find((t) => t.locale === locale);
    const used = exact ?? row.translations[0];
    return {
      ...this.toFlatView(row, locale),
      content: used?.content ?? null,
      readingTimeMinutes: used?.readingTimeMinutes ?? null,
    };
  }

  private orderByFor(
    sort: ArticleSort,
  ): Prisma.ArticleOrderByWithRelationInput[] {
    switch (sort) {
      case 'oldest':
        return [{ publishedAt: 'asc' }];
      case 'mostViewed':
        return [{ viewCount: 'desc' }, { publishedAt: 'desc' }];
      case 'newest':
      default:
        return [{ publishedAt: 'desc' }, { createdAt: 'desc' }];
    }
  }

  /**
   * tsvector match for the public feed: published, non-deleted articles whose
   * `locale` translation row matches the term. One query per requested locale
   * (at most SUPPORTED_LOCALES.length = 2), each with a plan-time constant
   * search config — the GIN index on `search_vector` is only usable when the
   * tsquery is not row-dependent, so a `CASE WHEN locale = 'EN' ...` folded
   * into websearch_to_tsquery() would force a sequential scan. The ids are
   * deduped across locales. websearch_to_tsquery parses user input safely
   * (phrases / AND / OR) without risking a tsquery syntax error.
   */
  private async searchPublishedArticleIds(
    locales: readonly Locale[],
    term: string,
  ): Promise<string[]> {
    const found = new Set<string>();
    for (const locale of locales) {
      const config = locale === Locale.EN ? 'english' : 'simple';
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT at."article_id" AS "id"
        FROM "article_translations" AS at
        INNER JOIN "articles" AS a ON a."id" = at."article_id"
        WHERE at."locale"::text = ${locale}
          AND at."search_vector" @@ websearch_to_tsquery(
            ${config}::regconfig,
            ${term}
          )
          AND a."status" = 'PUBLISHED'
          AND a."deleted_at" IS NULL
      `;
      for (const row of rows) {
        found.add(row.id);
      }
    }
    return [...found];
  }

  private toAdminView(row: ArticleAdminRow): ArticleAdminView {
    return {
      id: row.id,
      slug: row.slug,
      status: row.status,
      authorId: row.authorId,
      categoryId: row.categoryId,
      coverImageId: row.coverImageId,
      cover: this.toCoverView(row.coverImage),
      translations: row.translations.map((t) => ({
        locale: t.locale,
        title: t.title,
        excerpt: t.excerpt,
        content: t.content,
        readingTimeMinutes: t.readingTimeMinutes,
      })),
      tagIds: row.tags.map((t) => t.tagId),
      isComplete: SUPPORTED_LOCALES.every((l) =>
        row.translations.some((t) => t.locale === l),
      ),
      publishedAt: row.publishedAt,
      scheduledAt: row.scheduledAt,
      isFeatured: row.isFeatured,
    };
  }

  /**
   * Maps the (already selected) `coverImage` relation to the public
   * `{ id, url, alt }` shape, or null when no cover is attached. The select in
   * ARTICLE_LIST_INCLUDE/ARTICLE_ADMIN_INCLUDE already limits the JOIN to
   * these three columns, so building the flat view never triggers an extra
   * query per row (§39.15).
   */
  private toCoverView(
    image: ArticleListRow['coverImage'],
  ): CoverImageView | null {
    return image ? { id: image.id, url: image.url, alt: image.alt } : null;
  }
}
