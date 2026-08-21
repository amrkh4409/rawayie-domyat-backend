import { OnEvent } from '@nestjs/event-emitter';
import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications.service';
import { NotificationType } from 'generated/prisma/client';
import {
  DOMAIN_EVENTS,
  type CommentReplyEvent,
} from '../../common/events/domain-events';

@Injectable()
export class CommentReplyListener {
  private readonly logger = new Logger(CommentReplyListener.name);

  constructor(private readonly notifications: NotificationsService) {}

  @OnEvent(DOMAIN_EVENTS.COMMENT_REPLY)
  async handle(event: CommentReplyEvent) {
    if (!event.parentAuthorId) return;
    if (event.parentAuthorId === event.commentAuthorId) return;

    try {
      await this.notifications.create({
        userId: event.parentAuthorId,
        type: NotificationType.COMMENT_REPLY,
        payload: {
          commentId: event.commentId,
          parentCommentId: event.parentCommentId,
          articleId: event.articleId,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create COMMENT_REPLY notification for user ${event.parentAuthorId}: ${(err as Error).message}`,
      );
    }
  }
}
