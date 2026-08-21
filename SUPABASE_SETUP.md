# Wiring Prisma ORM 7 to Supabase

Prisma 7 changed the connection model significantly from earlier versions:
the connection URL no longer lives in `schema.prisma`, and **driver
adapters are now mandatory** for every database, including Postgres. This
guide reflects that.

## 1. Get your connection strings
In the Supabase dashboard: **Project → Connect** (or **Settings → Database**).
You need **two** connection strings:

| Variable | Port | Mode | Used by |
|---|---|---|---|
| `DATABASE_URL` | 6543 | Supavisor/PgBouncer (Transaction pooling), `?pgbouncer=true` | The running app, via `@prisma/adapter-pg` |
| `DIRECT_URL` | 5432 | Direct (no pooler) | Prisma CLI (`prisma migrate ...`), via `prisma.config.ts` |

Copy both into `.env` (see `.env.example`). Prisma 7 does **not** load
`.env` automatically — that's why both `prisma.config.ts` and `lib/prisma.ts`
in this deliverable start with `import "dotenv/config"`.

Why two URLs: migrations need a direct, session-based connection to run DDL
reliably — PgBouncer's transaction-pooling mode doesn't support the
prepared statements migrations use. The running app should use the pooled
connection so you don't exhaust Postgres's connection limit as you scale
beyond one process.

## 2. Install dependencies
```bash
npm install prisma --save-dev
npm install @prisma/client @prisma/adapter-pg pg dotenv
```
Note: this project's `schema.prisma` sets `moduleFormat = "cjs"` on the
generator, so the client is generated as CommonJS — matching NestJS's
default runtime. You do **not** need `"type": "module"` in `package.json`
or an ESM migration of the Nest app; that's only required if you leave
Prisma's client generator at its ESM-first default.

## 3. Project files (all provided in this deliverable)
- **`prisma/schema.prisma`** — models only; no connection URL. The
  `datasource` block just declares `provider = "postgresql"`.
- **`prisma.config.ts`** (project root) — tells the **CLI** which URL to
  use for migrations (`DIRECT_URL`).
- **`lib/prisma.ts`** — builds the actual `PrismaClient` the **app** uses
  at runtime, via `PrismaPg` pointed at `DATABASE_URL` (pooled). This is
  what your NestJS `PrismaService` should wrap — see the commented example
  at the bottom of that file.

Generated client output goes to `generated/prisma/` (per the `output` path
in the schema's `generator` block) rather than `node_modules/@prisma/client`
— import it from there, e.g. `from "../generated/prisma/client"`.

## 4. Run the first migration
```bash
npx prisma migrate dev --name init
npx prisma generate
```
This creates all tables in Supabase via the **direct** connection
(`prisma.config.ts` → `DIRECT_URL`), and generates the typed client at
`generated/prisma/`.

For later environments (staging/production):
```bash
npx prisma migrate deploy
```
as an explicit deploy step — never `prisma db push` against production.

## 5. Full-text search (per-locale)
Prisma's schema language still can't express a generated `tsvector`
column, so add it with a raw SQL migration after the initial one:

```bash
npx prisma migrate dev --create-only --name add_article_search
```
Edit the generated migration file (adjust the text-search config to what
your Postgres build supports for Arabic):

```sql
ALTER TABLE "article_translations"
  ADD COLUMN "search_vector" tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("content", ''))) STORED;

CREATE INDEX "article_translations_search_idx"
  ON "article_translations" USING GIN ("search_vector");
```
Then `npx prisma migrate dev` again to apply it. Query it with
`$queryRaw` from Prisma Client, or add an `Unsupported("tsvector")` field
to the model if you want Prisma to be schema-aware of the column.

## 6. Is Row Level Security (RLS) relevant here?
No, as long as all database access goes through the NestJS API using this
Prisma connection — RLS applies to requests made via Supabase's PostgREST/
client-side SDK, which this architecture doesn't use (auth, roles, and
authorization are all enforced in NestJS, per the backend plan's Guards).

If you later add a feature that talks to Supabase directly from the
browser (e.g. Supabase Storage or Realtime), enable RLS on just those
specific tables/buckets at that time — it isn't needed for the tables in
this schema.

## 7. Supabase Auth vs this project's own auth
This schema defines its own `users` table and the backend plan uses
self-issued JWTs (access + refresh, HttpOnly cookies) rather than Supabase
Auth. Supabase is being used purely as managed Postgres here — no
`auth.users` linkage required.

## 8. Connection pool defaults changed too
Driver adapters use the underlying Node driver's own pool defaults, not
Prisma 6's old defaults — under `pg`, connection timeout is `0` (no
timeout, vs 5s before) and idle timeout is `10s` (vs 300s before). If you
see connections closing sooner than expected under load, tune these via
`PrismaPg`'s constructor options rather than assuming Prisma 6 behavior.

## 9. Connection limits
Supabase's smaller tiers cap direct Postgres connections. Since the app
uses the **pooled** URL (`DATABASE_URL`) for all runtime traffic, this is
generally fine — just make sure `DIRECT_URL` is only ever used by the CLI
commands above, never by the running app.
