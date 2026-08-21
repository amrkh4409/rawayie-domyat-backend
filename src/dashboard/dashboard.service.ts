// dashboard/dashboard.service.ts
//
// Read-only service for the admin dashboard. Three widgets:
//   - overview: article counts by status, pending comments, total users
//   - top-articles: most-read articles by view count or bookmark count
//   - audit-log: paginated activity feed from the audit_logs table
//
// No mutations happen here — all writes go through AuditLogService.

import { Injectable } from '@nestjs/common';
import { Locale, Prisma } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueryTopArticlesDto } from './dto/query-top-articles.dto';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';
import type { ResolvedLocale } from '../common/i18n/locale.constants';

// ── Helpers ─────────────────────────────────────────────────────────────

function rangeToDate(range: 'week' | 'month' | 'all'): Date | null {
  if (range === 'all') return null;
  const now = new Date();
  if (range === 'week') now.setDate(now.getDate() - 7);
  if (range === 'month') now.setMonth(now.getMonth() - 1);
  return now;
}

function rangeToInterval(range: 'week' | 'month' | 'year'): string {
  if (range === 'week') return '7 days';
  if (range === 'month') return '30 days';
  return '365 days';
}

// ── Types ───────────────────────────────────────────────────────────────

export interface TopArticleView {
  id: string;
  slug: string;
  viewCount: number;
  bookmarkCount: number;
  title: string | null;
}

export interface AuditLogView {
  id: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Prisma.JsonValue | null;
  ip: string | null;
  createdAt: Date;
  actor: {
    id: string;
    name: string;
    email: string;
    role: string;
  } | null;
}

export interface DashboardOverview {
  articlesByStatus: { status: string; _count: number }[];
  pendingComments: number;
  totalUsers: number;
}

export interface UserStats {
  registrations: { day: Date; count: number }[];
  activeAuthors: number;
}

// ── Service ─────────────────────────────────────────────────────────────

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(): Promise<DashboardOverview> {
    const [articlesByStatus, pendingComments, totalUsers] = await Promise.all([
      this.prisma.article.groupBy({
        by: ['status'],
        _count: true,
        where: { deletedAt: null },
      }),
      this.prisma.comment.count({
        where: { status: 'PENDING', deletedAt: null },
      }),
      this.prisma.user.count({ where: { deletedAt: null } }),
    ]);
    return { articlesByStatus, pendingComments, totalUsers };
  }

  async getTopArticles(
    query: QueryTopArticlesDto,
    resolvedLocale: ResolvedLocale,
  ): Promise<TopArticleView[]> {
    const since = rangeToDate(query.range ?? 'all');
    const locale: Locale =
      resolvedLocale === ('all' as const) ? Locale.EN : resolvedLocale;

    const articles = await this.prisma.article.findMany({
      where: {
        status: 'PUBLISHED',
        deletedAt: null,
        ...(since && { publishedAt: { gte: since } }),
      },
      orderBy:
        query.sortBy === 'bookmarks'
          ? { bookmarks: { _count: 'desc' } }
          : { viewCount: 'desc' },
      take: query.limit ?? 10,
      include: {
        translations: { where: { locale }, select: { title: true } },
        _count: { select: { bookmarks: true } },
      },
    });

    return articles.map((a) => {
      const title = a.translations[0]?.title ?? null;
      return {
        id: a.id,
        slug: a.slug,
        viewCount: a.viewCount,
        bookmarkCount: a._count.bookmarks,
        title,
      };
    });
  }

  async getAuditLog(query: QueryAuditLogDto): Promise<AuditLogView[]> {
    const { page = 1, limit = 20, entityType, actorId, from, to } = query;

    return this.prisma.auditLog.findMany({
      where: {
        ...(entityType && { entityType }),
        ...(actorId && { actorId }),
        ...((from || to) && {
          createdAt: {
            ...(from && { gte: new Date(from) }),
            ...(to && { lte: new Date(to) }),
          },
        }),
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        actor: { select: { id: true, name: true, email: true, role: true } },
      },
    });
  }

  async getUserStats(range: 'week' | 'month' | 'year'): Promise<UserStats> {
    const registrations = await this.prisma.$queryRaw<
      { day: Date; count: bigint }[]
    >`
        SELECT date_trunc('day', "created_at") AS day, COUNT(*) AS count
        FROM "users"
        WHERE "created_at" >= NOW() - ${rangeToInterval(range)}::interval
        GROUP BY day ORDER BY day ASC
      `;

    const activeAuthors = await this.prisma.user.count({
      where: {
        role: { in: ['AUTHOR', 'EDITOR', 'ADMIN', 'SUPER_ADMIN'] },
        isActive: true,
      },
    });

    return {
      registrations: registrations.map((r) => ({
        day: r.day,
        count: Number(r.count),
      })),
      activeAuthors,
    };
  }
}
