import { OnEvent } from '@nestjs/event-emitter';
import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationType } from 'generated/prisma/client';
import {
  DOMAIN_EVENTS,
  type CommentRejectedEvent,
} from '../../common/events/domain-events';

@Injectable()
export class CommentRejectedListener {
  private readonly logger = new Logger(CommentRejectedListener.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  @OnEvent(DOMAIN_EVENTS.COMMENT_REJECTED)
  async handle(event: CommentRejectedEvent) {
    try {
      const article = await this.prisma.article.findUnique({
        where: { id: event.articleId },
        select: {
          slug: true,
          translations: {
            select: { title: true },
            take: 1,
          },
        },
      });

      await this.notifications.create({
        userId: event.commentAuthorId,
        type: NotificationType.COMMENT_REJECTED,
        payload: {
          commentId: event.commentId,
          articleId: event.articleId,
          slug: article?.slug,
          title: article?.translations?.[0]?.title,
          ...(event.reason ? { reason: event.reason } : {}),
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create COMMENT_REJECTED notification for user ${event.commentAuthorId}: ${(err as Error).message}`,
      );
    }
  }
}
