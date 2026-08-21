import { OnEvent } from '@nestjs/event-emitter';
import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications.service';
import { NotificationType } from 'generated/prisma/client';
import {
  DOMAIN_EVENTS,
  type CommentApprovedEvent,
} from '../../common/events/domain-events';

@Injectable()
export class CommentApprovedListener {
  private readonly logger = new Logger(CommentApprovedListener.name);

  constructor(private readonly notifications: NotificationsService) {}

  @OnEvent(DOMAIN_EVENTS.COMMENT_APPROVED)
  async handle(event: CommentApprovedEvent) {
    if (event.commentAuthorId === event.articleAuthorId) return;

    try {
      await this.notifications.create({
        userId: event.articleAuthorId,
        type: NotificationType.COMMENT_MODERATED,
        payload: {
          commentId: event.commentId,
          articleId: event.articleId,
          action: 'approved',
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create COMMENT_MODERATED notification for user ${event.articleAuthorId}: ${(err as Error).message}`,
      );
    }
  }
}
