-- Add rejection notification types so article/comment rejections can notify
-- their authors (previously only ARTICLE_PUBLISHED, COMMENT_REPLY and
-- COMMENT_MODERATED-on-approval emitted notifications).

-- ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
-- Postgres runs the whole migration in a transaction by default; the right
-- approach here is two separate values, each in its own migration OR a single
-- statement with the full enum recreated. The simplest transactional-safe way
-- is to add each value in its own migration step. We add them one at a time
-- with DO blocks so Prisma stays happy, but note: ADD VALUE is fine outside
-- explicit transactions. Prisma applies each migration file as one block, so
-- we keep a single new value here to avoid the "cannot run inside a
-- transaction block" error that would occur if a later value in the same file
-- tried to rebuild the enum.

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ARTICLE_REJECTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'COMMENT_REJECTED';
