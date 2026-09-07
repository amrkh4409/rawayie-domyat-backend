import { OnEvent } from '@nestjs/event-emitter';
import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications.service';
import { NotificationType } from 'generated/prisma/client';
import {
  DOMAIN_EVENTS,
  type CommentRejectedEvent,
} from '../../common/events/domain-events';

@Injectable()
export class CommentRejectedListener {
  private readonly logger = new Logger(CommentRejectedListener.name);

  constructor(private readonly notifications: NotificationsService) {}

  @OnEvent(DOMAIN_EVENTS.COMMENT_REJECTED)
  async handle(event: CommentRejectedEvent) {
    try {
      await this.notifications.create({
        userId: event.commentAuthorId,
        type: NotificationType.COMMENT_REJECTED,
        payload: {
          commentId: event.commentId,
          articleId: event.articleId,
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
