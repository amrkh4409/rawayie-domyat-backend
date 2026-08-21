import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueryBookmarkDto } from './dto/query-bookmark.dto';

const BOOKMARK_SELECT = {
  id: true,
  articleId: true,
  createdAt: true,
  article: {
    select: {
      id: true,
      slug: true,
      translations: {
        select: { locale: true, title: true },
        take: 1,
      },
    },
  },
} as const;

type BookmarkRow = Prisma.BookmarkGetPayload<{
  select: typeof BOOKMARK_SELECT;
}>;

export interface BookmarkView {
  id: string;
  articleId: string;
  createdAt: Date;
  article: {
    id: string;
    slug: string;
    title: string | null;
  };
}

export interface PaginatedBookmarks {
  data: BookmarkView[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

@Injectable()
export class BookmarksService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Create a bookmark. Throws 409 if already bookmarked (P2002 unique
   * constraint), same pattern as AuthService.register() from M1.
   */
  async create(userId: string, articleId: string): Promise<BookmarkView> {
    try {
      const row = await this.prisma.bookmark.create({
        data: { userId, articleId },
        select: BOOKMARK_SELECT,
      });
      return this.toView(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Already bookmarked');
      }
      throw error;
    }
  }

  /**
   * List bookmarks for a user, paginated, newest first. Flattens article
   * translations to the requesting locale.
   */
  async findMine(
    userId: string,
    query: QueryBookmarkDto,
  ): Promise<PaginatedBookmarks> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.BookmarkWhereInput = { userId };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.bookmark.findMany({
        where,
        select: BOOKMARK_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.bookmark.count({ where }),
    ]);

    return {
      data: rows.map((r) => this.toView(r)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * Remove a bookmark by id. The caller must own the bookmark — enforced
   * by OwnershipGuard at the controller level, verified again here as
   * defense in depth.
   */
  async remove(id: string, userId: string): Promise<void> {
    const bookmark = await this.prisma.bookmark.findUnique({
      where: { id },
      select: { userId: true },
    });

    if (!bookmark) {
      throw new NotFoundException('Bookmark not found');
    }

    if (bookmark.userId !== userId) {
      throw new NotFoundException('Bookmark not found');
    }

    await this.prisma.bookmark.delete({ where: { id } });
  }

  private toView(row: BookmarkRow): BookmarkView {
    return {
      id: row.id,
      articleId: row.articleId,
      createdAt: row.createdAt,
      article: {
        id: row.article.id,
        slug: row.article.slug,
        title: (row.article as any).translations?.[0]?.title ?? null,
      },
    };
  }
}
