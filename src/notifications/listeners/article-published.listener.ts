import { OnEvent } from '@nestjs/event-emitter';
import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications.service';
import { NotificationType } from 'generated/prisma/client';
import {
  DOMAIN_EVENTS,
  type ArticlePublishedEvent,
} from '../../common/events/domain-events';

@Injectable()
export class ArticlePublishedListener {
  private readonly logger = new Logger(ArticlePublishedListener.name);

  constructor(private readonly notifications: NotificationsService) {}

  @OnEvent(DOMAIN_EVENTS.ARTICLE_PUBLISHED)
  async handle(event: ArticlePublishedEvent) {
    try {
      await this.notifications.create({
        userId: event.authorId,
        type: NotificationType.ARTICLE_PUBLISHED,
        payload: {
          articleId: event.articleId,
          slug: event.slug,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create ARTICLE_PUBLISHED notification for user ${event.authorId}: ${(err as Error).message}`,
      );
    }
  }
}
