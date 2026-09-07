// common/events/domain-events.ts
//
// Shared event contracts so emitters (ArticlesService, CommentsService) and
// listeners (NotificationsModule) agree on payload shapes. Placing these in
// common/events/ avoids circular imports — listeners don't need to import
// the producing module just for a type.

export const DOMAIN_EVENTS = {
  ARTICLE_PUBLISHED: 'article.published',
  ARTICLE_REJECTED: 'article.rejected',
  COMMENT_APPROVED: 'comment.approved',
  COMMENT_REJECTED: 'comment.rejected',
  COMMENT_REPLY: 'comment.reply',
} as const;

export interface ArticlePublishedEvent {
  articleId: string;
  authorId: string;
  slug: string;
}

export interface ArticleRejectedEvent {
  articleId: string;
  authorId: string;
  slug: string;
  reason?: string;
}

export interface CommentApprovedEvent {
  commentId: string;
  articleId: string;
  articleAuthorId: string;
  commentAuthorId: string;
}

export interface CommentRejectedEvent {
  commentId: string;
  articleId: string;
  commentAuthorId: string;
  reason?: string;
}

export interface CommentReplyEvent {
  commentId: string;
  parentCommentId: string;
  parentAuthorId: string | null;
  commentAuthorId: string;
  articleId: string;
}
