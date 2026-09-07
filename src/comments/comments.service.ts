// comments/comments.service.ts
//
// Everything under /comments (plan §6.6). Comments are threaded (parentId
// self-relation), moderated (CommentStatus state machine: PENDING →
// APPROVED / REJECTED / SPAM), and scoped to an article.
//
// Public reads return only APPROVED, non-deleted comments for a given
// article, assembled into a threaded tree in-memory. The moderation queue
// is EDITOR+-only and returns PENDING comments across all articles.
//
// Ownership is enforced at the controller/guard level; the service trusts
// the caller context and focuses on data access + business rules (edit
// window, status transitions, content sanitization, edit-after-approval
// policy — approved comments can only be edited within 15 min, then reset
// to PENDING for re-review).

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ArticleStatus,
  CommentStatus,
  Role,
} from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { UpdateCommentDto } from './dto/update-comment.dto';
import { RejectCommentDto } from './dto/reject-comment.dto';
import { QueryModerationDto } from './dto/query-moderation.dto';
import { sanitizePlainish } from '../common/utils/sanitize-html.util';
import { roleLevel } from '../common/roles/role-levels';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  DOMAIN_EVENTS,
  type CommentApprovedEvent,
  type CommentReplyEvent,
  type CommentRejectedEvent,
} from '../common/events/domain-events';

// Edit window for approved comments (15 minutes). After this, editing is
// blocked — the author must delete and repost. See the update() doc block.
const EDIT_WINDOW_MS = 15 * 60 * 1000;

// The fields the public API returns for each comment. Includes deletedAt
// so the rendering layer can detect soft-deleted comments and replace their
// content with a placeholder (real content is never overwritten in the DB).
const COMMENT_PUBLIC_SELECT = {
  id: true,
  content: true,
  authorId: true,
  articleId: true,
  parentId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  author: { select: { id: true, name: true, avatarUrl: true } },
} as const;

// Moderation queue needs the author + article title for context.
const COMMENT_MODERATION_SELECT = {
  id: true,
  content: true,
  authorId: true,
  articleId: true,
  parentId: true,
  status: true,
  moderatedById: true,
  moderatedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  author: { select: { id: true, name: true, avatarUrl: true } },
  article: {
    select: {
      id: true,
      slug: true,
      translations: { select: { locale: true, title: true }, take: 1 },
    },
  },
} as const;

type CommentPublicRow = Prisma.CommentGetPayload<{
  select: typeof COMMENT_PUBLIC_SELECT;
}>;

type CommentModerationRow = Prisma.CommentGetPayload<{
  select: typeof COMMENT_MODERATION_SELECT;
}>;

export interface CommentView {
  id: string;
  content: string;
  author: { id: string; name: string; avatarUrl: string | null };
  articleId: string;
  parentId: string | null;
  status: CommentStatus;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  replies?: CommentView[];
}

export interface ModerationCommentView extends CommentView {
  moderatedById: string | null;
  moderatedAt: Date | null;
  article: {
    id: string;
    slug: string;
    title: string | null;
  };
}

export interface PaginatedCommentsMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedComments {
  data: CommentView[];
  meta: PaginatedCommentsMeta;
}

export interface PaginatedModerationComments {
  data: ModerationCommentView[];
  meta: PaginatedCommentsMeta;
}

@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * GET /articles/:articleId/comments — public. Returns APPROVED comments
   * for the article, assembled into a threaded tree.
   *
   * Top-level comments (parentId === null) are ordered newest-first;
   * replies are ordered oldest-first within each parent.
   *
   * Soft-deleted comments are not dropped from the tree if they have live
   * replies underneath — a deleted parent with an active reply thread
   * renders as a placeholder (content: '[deleted]', real content never
   * overwritten in the DB) so the conversation stays coherent. Deleted
   * branches with no live descendants are pruned entirely.
   */
  async findByArticle(articleId: string): Promise<CommentView[]> {
    // Fetch ALL approved comments (including soft-deleted ones) so we can
    // preserve deleted parents that have live reply threads beneath them.
    const rows = await this.prisma.comment.findMany({
      where: {
        articleId,
        status: CommentStatus.APPROVED,
      },
      select: COMMENT_PUBLIC_SELECT,
      orderBy: [{ createdAt: 'desc' }],
    });

    return this.buildThread(rows);
  }

  /**
   * POST /articles/:articleId/comments — USER+. Creates a new comment.
   *
   * ── Auto-approve policy (plan §12 open decision #1) ──────────────
   * Product decision: EDITOR+ comments are auto-approved; USER/AUTHOR
   * comments stay PENDING until a moderator reviews them. Rationale:
   * staff don't need to self-moderate, and this lets Editors reply
   * directly in a thread without an approval round-trip. This is a
   * real product decision, not a technical default — flip the threshold
   * (or remove the branch entirely) if you'd rather moderate everyone
   * including staff.
   * ─────────────────────────────────────────────────────────────────
   */
  async create(
    articleId: string,
    dto: CreateCommentDto,
    authorId: string,
    role: Role,
  ): Promise<CommentView> {
    const content = sanitizePlainish(dto.content);
    if (!content) {
      throw new BadRequestException('Comment content cannot be empty');
    }

    // Verify the article exists and is published (commenting on drafts
    // makes no sense). Also grab authorId for the approval event payload.
    const article = await this.prisma.article.findFirst({
      where: {
        id: articleId,
        status: ArticleStatus.PUBLISHED,
        deletedAt: null,
      },
      select: { id: true, authorId: true },
    });
    if (!article) {
      throw new NotFoundException('Article not found or not published');
    }

    // Verify parentId if provided, and that it belongs to the same article.
    // Also grab parentAuthorId for the reply notification event.
    let parentAuthorId: string | null = null;
    if (dto.parentId) {
      const parent = await this.prisma.comment.findFirst({
        where: {
          id: dto.parentId,
          articleId,
          deletedAt: null,
        },
        select: { id: true, authorId: true },
      });
      if (!parent) {
        throw new BadRequestException(
          'Parent comment not found or belongs to a different article',
        );
      }
      parentAuthorId = parent.authorId;
    }

    try {
      const row = await this.prisma.comment.create({
        data: {
          content,
          authorId,
          articleId,
          parentId: dto.parentId ?? null,
          // Auto-approve for EDITOR+; everyone else goes through moderation.
          status:
            roleLevel(role) >= roleLevel(Role.EDITOR)
              ? CommentStatus.APPROVED
              : CommentStatus.PENDING,
        },
        select: COMMENT_PUBLIC_SELECT,
      });

      // Emit events for auto-approved comments (EDITOR+). PENDING comments
      // will emit the same events later via approve().
      if (row.status === CommentStatus.APPROVED) {
        this.events.emit(DOMAIN_EVENTS.COMMENT_APPROVED, {
          commentId: row.id,
          articleId: row.articleId,
          articleAuthorId: article.authorId,
          commentAuthorId: row.authorId,
        } satisfies CommentApprovedEvent);

        if (row.parentId) {
          this.events.emit(DOMAIN_EVENTS.COMMENT_REPLY, {
            commentId: row.id,
            parentCommentId: row.parentId,
            articleId: row.articleId,
            parentAuthorId,
            commentAuthorId: row.authorId,
          } satisfies CommentReplyEvent);
        }
      }

      return this.toView(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2003') {
          throw new BadRequestException('Invalid parentId');
        }
      }
      throw error;
    }
  }

  /**
   * PATCH /comments/:id — owner (OwnerGuard). Edits the comment content.
   * Content is sanitized server-side.
   *
   * ── Edit-after-approval policy (plan §12 open decision) ────────────
   * Product decision: editing an already-APPROVED comment resets its
   * status to PENDING (re-review required), but only within a 15-minute
   * window from createdAt. This lets authors fix typos while preventing
   * the moderation bypass of posting something innocuous, getting it
   * approved, then editing it into something that was never reviewed.
   *
   * Full rules:
   *   PENDING  → edit allowed, stays PENDING (not yet approved anyway)
   *   APPROVED + within 15 min → edit allowed, reset to PENDING
   *   APPROVED + older than 15 min → blocked (Forbid)
   *   REJECTED / SPAM → blocked (delete-and-repost instead)
   *
   * This is a real product decision, not a technical default — change
   * the EDIT_WINDOW_MS constant or remove the branch if you'd rather
   * allow free editing of approved comments.
   * ─────────────────────────────────────────────────────────────────
   */
  async update(id: string, dto: UpdateCommentDto): Promise<CommentView> {
    const existing = await this.prisma.comment.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, status: true, createdAt: true },
    });
    if (!existing) {
      throw new NotFoundException('Comment not found');
    }

    const content = sanitizePlainish(dto.content);
    if (!content) {
      throw new BadRequestException('Comment content cannot be empty');
    }

    // Determine the new status based on the edit-after-approval policy.
    let newStatus: CommentStatus = existing.status;
    if (existing.status === CommentStatus.APPROVED) {
      const elapsed = Date.now() - existing.createdAt.getTime();
      if (elapsed > EDIT_WINDOW_MS) {
        throw new ConflictException(
          'Cannot edit an approved comment after the edit window (15 minutes). Delete and repost instead.',
        );
      }
      // Within the edit window — allow the edit but reset to PENDING.
      newStatus = CommentStatus.PENDING;
    } else if (
      existing.status === CommentStatus.REJECTED ||
      existing.status === CommentStatus.SPAM
    ) {
      throw new ForbiddenException(
        'Cannot edit a rejected or spam comment. Delete and repost instead.',
      );
    }
    // PENDING: no status change needed.

    const row = await this.prisma.comment.update({
      where: { id },
      data: { content, status: newStatus },
      select: COMMENT_PUBLIC_SELECT,
    });
    return this.toView(row);
  }

  /**
   * DELETE /comments/:id — owner or EDITOR+. Soft-delete (sets deletedAt).
   * The owner may delete their own comment; EDITOR+ may delete any.
   */
  async remove(id: string): Promise<void> {
    const existing = await this.prisma.comment.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Comment not found');
    }

    await this.prisma.comment.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  /**
   * GET /comments/moderation-queue — EDITOR+. Paginated list of PENDING
   * comments across all articles, ordered oldest-first.
   */
  async moderationQueue(
    query: QueryModerationDto,
  ): Promise<PaginatedModerationComments> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.CommentWhereInput = {
      status: CommentStatus.PENDING,
      deletedAt: null,
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.comment.findMany({
        where,
        select: COMMENT_MODERATION_SELECT,
        orderBy: [{ createdAt: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.comment.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toModerationView(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * PATCH /comments/:id/approve — EDITOR+. Transitions PENDING → APPROVED.
   */
  async approve(id: string, moderatorId: string): Promise<CommentView> {
    return this.transition(id, CommentStatus.APPROVED, 'approve', moderatorId);
  }

  /**
   * PATCH /comments/:id/reject — EDITOR+. Transitions PENDING → REJECTED
   * (or PENDING → SPAM if dto.markAsSpam is set). The optional reason is
   * forwarded to the rejected notification so the commenter sees why.
   */
  async reject(
    id: string,
    dto: RejectCommentDto,
    moderatorId: string,
  ): Promise<CommentView> {
    const target = dto.markAsSpam ? CommentStatus.SPAM : CommentStatus.REJECTED;
    return this.transition(id, target, 'reject', moderatorId, dto.reason);
  }

  // ── Private helpers ──────────────────────────────────────────────────

  /**
   * Shared state-machine step for moderation transitions. Only PENDING
   * comments can be approved or rejected; anything else is a 409.
   *
   * When transitioning to APPROVED, emits comment.approved (and
   * comment.reply if it's a reply) so M6's NotificationsModule can
   * notify the relevant users.
   */
  private async transition(
    id: string,
    target: CommentStatus,
    action: string,
    moderatorId: string,
    reason?: string,
  ): Promise<CommentView> {
    const existing = await this.prisma.comment.findFirst({
      where: { id, deletedAt: null },
      select: { status: true, authorId: true, articleId: true, parentId: true },
    });
    if (!existing) {
      throw new NotFoundException('Comment not found');
    }

    if (existing.status !== CommentStatus.PENDING) {
      throw new ConflictException(
        `Cannot ${action} a comment in ${existing.status} status`,
      );
    }

    const row = await this.prisma.comment.update({
      where: { id },
      data: {
        status: target,
        moderatedById: moderatorId,
        moderatedAt: new Date(),
      },
      select: COMMENT_PUBLIC_SELECT,
    });

    // Emit approval events so M6's NotificationsModule can act on them.
    // Both COMMENT_APPROVED (notifies article author) and COMMENT_REPLY
    // (notifies parent comment author) can fire for the same approved reply —
    // they notify two different people.
    if (target === CommentStatus.APPROVED) {
      const article = await this.prisma.article.findUnique({
        where: { id: existing.articleId },
        select: { authorId: true },
      });

      this.events.emit(DOMAIN_EVENTS.COMMENT_APPROVED, {
        commentId: row.id,
        articleId: existing.articleId,
        articleAuthorId: article!.authorId,
        commentAuthorId: existing.authorId,
      } satisfies CommentApprovedEvent);

      if (existing.parentId) {
        const parent = await this.prisma.comment.findUnique({
          where: { id: existing.parentId },
          select: { authorId: true },
        });

        this.events.emit(DOMAIN_EVENTS.COMMENT_REPLY, {
          commentId: row.id,
          parentCommentId: existing.parentId,
          articleId: existing.articleId,
          parentAuthorId: parent?.authorId ?? null,
          commentAuthorId: existing.authorId,
        } satisfies CommentReplyEvent);
      }
    }

    // Emit comment.rejected so the commenter is notified their comment was
    // rejected or flagged as spam (M10). Notifies the comment's author, not
    // the article's — unlike the approval path which goes to the article author.
    if (target === CommentStatus.REJECTED || target === CommentStatus.SPAM) {
      this.events.emit(DOMAIN_EVENTS.COMMENT_REJECTED, {
        commentId: row.id,
        articleId: existing.articleId,
        commentAuthorId: existing.authorId,
        reason,
      } satisfies CommentRejectedEvent);
    }

    return this.toView(row);
  }

  /**
   * Build a threaded comment tree from a flat list. Top-level comments
   * (parentId === null) are roots; replies are nested under their parent.
   * Ordering: roots newest-first, replies oldest-first within each parent.
   *
   * After building, deleted branches with no live descendants are pruned.
   * A soft-deleted parent that has live replies renders as a placeholder
   * (content: '[deleted]') so the conversation stays coherent.
   */
  private buildThread(rows: CommentPublicRow[]): CommentView[] {
    const views = rows.map((r) => this.toView(r));
    const byId = new Map<string, CommentView & { replies: CommentView[] }>();
    for (const v of views) {
      byId.set(v.id, { ...v, replies: [] });
    }
    const roots: (CommentView & { replies: CommentView[] })[] = [];

    for (const view of byId.values()) {
      if (view.parentId && byId.has(view.parentId)) {
        byId.get(view.parentId)!.replies.push(view);
      } else {
        roots.push(view);
      }
    }

    // Prune deleted branches with no live descendants. Process bottom-up
    // (post-order) so children are pruned before parents are evaluated.
    type TreeNode = CommentView & { replies: TreeNode[] };
    const prune = (nodes: TreeNode[]): TreeNode[] => {
      return nodes
        .map((node) => ({
          ...node,
          replies: prune(node.replies),
        }))
        .filter((node) => !node.deletedAt || node.replies.length > 0);
    };

    return prune(roots as TreeNode[]);
  }

  private toView(row: CommentPublicRow): CommentView {
    // Soft-deleted comments render as a placeholder so the conversation
    // stays coherent. Real content is never overwritten in the DB.
    const isDeleted = row.deletedAt !== null;
    return {
      id: row.id,
      content: isDeleted ? '[deleted]' : row.content,
      author: isDeleted
        ? { id: '', name: '[deleted]', avatarUrl: null }
        : {
            id: row.author.id,
            name: row.author.name,
            avatarUrl: row.author.avatarUrl,
          },
      articleId: row.articleId,
      parentId: row.parentId,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    };
  }

  private toModerationView(row: CommentModerationRow): ModerationCommentView {
    return {
      ...this.toView(row),
      moderatedById: row.moderatedById,
      moderatedAt: row.moderatedAt,
      article: {
        id: row.article.id,
        slug: row.article.slug,
        title: row.article.translations[0]?.title ?? null,
      },
    };
  }
}
