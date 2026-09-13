import { OnEvent } from '@nestjs/event-emitter';
import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationType } from 'generated/prisma/client';
import {
  DOMAIN_EVENTS,
  type CommentReplyEvent,
} from '../../common/events/domain-events';

@Injectable()
export class CommentReplyListener {
  private readonly logger = new Logger(CommentReplyListener.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  @OnEvent(DOMAIN_EVENTS.COMMENT_REPLY)
  async handle(event: CommentReplyEvent) {
    if (!event.parentAuthorId) return;
    if (event.parentAuthorId === event.commentAuthorId) return;

    try {
      const [article, commentAuthor] = await Promise.all([
        this.prisma.article.findUnique({
          where: { id: event.articleId },
          select: {
            slug: true,
            translations: {
              select: { title: true },
              take: 1,
            },
          },
        }),
        this.prisma.user.findUnique({
          where: { id: event.commentAuthorId },
          select: { name: true },
        }),
      ]);

      await this.notifications.create({
        userId: event.parentAuthorId,
        type: NotificationType.COMMENT_REPLY,
        payload: {
          commentId: event.commentId,
          parentCommentId: event.parentCommentId,
          articleId: event.articleId,
          slug: article?.slug,
          authorName: commentAuthor?.name,
          title: article?.translations?.[0]?.title,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create COMMENT_REPLY notification for user ${event.parentAuthorId}: ${(err as Error).message}`,
      );
    }
  }
}
