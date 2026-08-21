// articles/article-status.transitions.ts
//
// Single source of truth for the Article status state machine (§6.3). Every
// transition method in ArticlesService consults this map before writing: an
// edge not listed here is an invalid jump and surfaces as a 409
// (ConflictException) instead of silently corrupting the workflow.
//
//   DRAFT            → PENDING_REVIEW        (author submits for review)
//   PENDING_REVIEW   → PUBLISHED / REJECTED  (editor decides) / DRAFT (withdraw)
//   PUBLISHED        → ARCHIVED              (editor unpublishes)
//   SCHEDULED        → PUBLISHED / ARCHIVED  (early publish / cancel)
//   REJECTED         → DRAFT                 (author revises, then re-submits)
//
// Note the map deliberately has NO path back from ARCHIVED to PUBLISHED, so a
// re-publish can never occur today — which is why publish() preserves the
// original publishedAt (see ArticlesService.transition).

import { ArticleStatus } from 'generated/prisma/client';

export const ALLOWED_TRANSITIONS: Record<ArticleStatus, ArticleStatus[]> = {
  [ArticleStatus.DRAFT]: [ArticleStatus.PENDING_REVIEW],
  [ArticleStatus.PENDING_REVIEW]: [
    ArticleStatus.PUBLISHED,
    ArticleStatus.REJECTED,
    ArticleStatus.DRAFT,
  ],
  [ArticleStatus.PUBLISHED]: [ArticleStatus.ARCHIVED],
  [ArticleStatus.SCHEDULED]: [ArticleStatus.PUBLISHED, ArticleStatus.ARCHIVED],
  [ArticleStatus.ARCHIVED]: [],
  [ArticleStatus.REJECTED]: [ArticleStatus.DRAFT],
};
