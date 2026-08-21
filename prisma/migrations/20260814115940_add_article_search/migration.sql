-- article_translations full-text search (plan §5.4, M3).
--
-- A generated `search_vector` tsvector column, one per row. Each row already
-- IS a single locale, so the search config is chosen per row: `english` for
-- EN, `simple` for everything else (Postgres ships no Arabic dictionary;
-- `simple` + the GIN index is the "arabic-compatible / unaccented
-- normalization" default from the plan).
--
-- This is SUPABASE_SETUP.md §4, with two deliberate corrections:
--  1. The doc writes the expression with a fixed `simple` config for every
--     row. Here the config follows the row's locale, so EN documents are
--     stemmed and AR documents use the plain tokenizer — the same CASE the
--     runtime query uses, keeping indexed vs query-time configs in sync.
--  2. `excerpt` is indexed too, matching QueryArticleDto's documented search
--     surface (title/excerpt/content).
--
-- The expression is legal in a generated column: to_tsvector(regconfig, text)
-- is IMMUTABLE when the config is a constant, and the CASE over the locale
-- enum folds to a constant per row (verified via pg_proc.provolatile).

ALTER TABLE "article_translations"
  ADD COLUMN "search_vector" tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      CASE "locale" WHEN 'EN' THEN 'english'::regconfig ELSE 'simple'::regconfig END,
      coalesce("title", '') || ' ' || coalesce("excerpt", '') || ' ' || coalesce("content", '')
    )
  ) STORED;

CREATE INDEX "article_translations_search_idx"
  ON "article_translations" USING GIN ("search_vector");
