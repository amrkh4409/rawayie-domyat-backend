import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { CommentApprovedListener } from './listeners/comment-approved.listener';
import { CommentReplyListener } from './listeners/comment-reply.listener';
import { ArticlePublishedListener } from './listeners/article-published.listener';
import { ArticleRejectedListener } from './listeners/article-rejected.listener';
import { CommentRejectedListener } from './listeners/comment-rejected.listener';

@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    CommentApprovedListener,
    CommentReplyListener,
    ArticlePublishedListener,
    ArticleRejectedListener,
    CommentRejectedListener,
  ],
})
export class NotificationsModule {}
