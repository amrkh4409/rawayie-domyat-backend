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
    try {
      await this.notifications.create({
        // Notify the commenter, not the article author — "your comment was
        // approved" reads to the person who wrote the comment (the AR copy
        // "تحديث حالة تعليقك" also addresses the commenter).
        userId: event.commentAuthorId,
        type: NotificationType.COMMENT_MODERATED,
        payload: {
          commentId: event.commentId,
          articleId: event.articleId,
          action: 'approved',
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create COMMENT_MODERATED notification for user ${event.commentAuthorId}: ${(err as Error).message}`,
      );
    }
  }
}
