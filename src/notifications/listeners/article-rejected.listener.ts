import { OnEvent } from '@nestjs/event-emitter';
import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications.service';
import { NotificationType } from 'generated/prisma/client';
import {
  DOMAIN_EVENTS,
  type ArticleRejectedEvent,
} from '../../common/events/domain-events';

@Injectable()
export class ArticleRejectedListener {
  private readonly logger = new Logger(ArticleRejectedListener.name);

  constructor(private readonly notifications: NotificationsService) {}

  @OnEvent(DOMAIN_EVENTS.ARTICLE_REJECTED)
  async handle(event: ArticleRejectedEvent) {
    try {
      await this.notifications.create({
        userId: event.authorId,
        type: NotificationType.ARTICLE_REJECTED,
        payload: {
          articleId: event.articleId,
          slug: event.slug,
          ...(event.reason ? { reason: event.reason } : {}),
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create ARTICLE_REJECTED notification for user ${event.authorId}: ${(err as Error).message}`,
      );
    }
  }
}
