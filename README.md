# rawayie-domyat-backend
Backend for Rawayie Domyat platform
=======
# Rawayie Domyat — Backend API

Backend for **Rawayie Domyat**, a bilingual (Arabic/English) content platform for Damietta covering articles, categories/tags, moderated community discussion, media uploads, bookmarks, notifications, and admin analytics.

Built as a **modular monolith** on [NestJS](https://docs.nestjs.com) 11 with [Prisma ORM 7](https://www.prisma.io/docs/orm) on PostgreSQL (Supabase), JWT auth over HttpOnly cookies, Redis-backed rate limiting, structured logging, and Swagger docs.

> Companion docs:
> - [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md) — wiring Prisma ORM 7 to Supabase (pooled vs direct connections, migrations, full-text search)
> - [`rawayie-domyat-backend-plan (1).md`](./rawayie-domyat-backend-plan%20(1).md) — the full architecture/security/API plan this codebase implements

---

## Table of Contents

- [rawayie-domyat-backend](#rawayie-domyat-backend)
- [Backend for Rawayie Domyat platform](#backend-for-rawayie-domyat-platform)
- [Rawayie Domyat — Backend API](#rawayie-domyat--backend-api)
  - [Table of Contents](#table-of-contents)
  - [Tech Stack](#tech-stack)
  - [Features](#features)
  - [Architecture](#architecture)
  - [Roles \& Authorization](#roles--authorization)
  - [Getting Started](#getting-started)
    - [Prerequisites](#prerequisites)
    - [Install](#install)
    - [Configure](#configure)
    - [Generate the Prisma client](#generate-the-prisma-client)
  - [Environment Variables](#environment-variables)
    - [Required](#required)
    - [Conditionally required](#conditionally-required)
    - [Optional (defaults shown)](#optional-defaults-shown)
  - [Database \& Migrations](#database--migrations)
  - [Seeding](#seeding)
  - [Running the App](#running-the-app)
  - [API Overview](#api-overview)
    - [Auth — `/auth`](#auth--auth)
    - [Users — `/users`](#users--users)
    - [Articles — `/articles`](#articles--articles)
    - [Categories \& Tags — `/categories`, `/tags`](#categories--tags--categories-tags)
    - [Comments — nested under `/articles/:articleId/comments` plus `/comments`](#comments--nested-under-articlesarticleidcomments-plus-comments)
    - [Media — `/media`](#media--media)
    - [Bookmarks \& Notifications — `/bookmarks`, `/notifications`](#bookmarks--notifications--bookmarks-notifications)
    - [Dashboard — `/dashboard` (Editor+)](#dashboard--dashboard-editor)
  - [Authentication Design](#authentication-design)
  - [Localization (AR/EN)](#localization-aren)
  - [Security](#security)
  - [Testing](#testing)
  - [Deployment (PM2)](#deployment-pm2)
  - [Project Structure](#project-structure)

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | NestJS 11 (Express platform), TypeScript 5.7 |
| Database | PostgreSQL (Supabase) via Prisma ORM 7 + `@prisma/adapter-pg` driver adapter |
| Auth | JWT access + refresh tokens (`@nestjs/jwt`, Passport), HttpOnly cookies, argon2id password hashing |
| Rate limiting | `@nestjs/throttler` backed by Redis (`@nest-lab/throttler-storage-redis`) |
| Validation | `class-validator` + `class-transformer` (global whitelist pipe), Zod available |
| Logging | `nestjs-pino` / pino-http (pretty in dev, JSON in prod, sensitive fields redacted) |
| Email | Resend + Handlebars templates (AR/EN) |
| File storage | Pluggable `StorageService`: local disk (dev) or S3-compatible (Cloudflare R2 / AWS S3) via AWS SDK v3; images processed with `sharp` |
| Docs | `@nestjs/swagger` at `/api/docs` (non-production only) |
| Process manager | PM2 (`ecosystem.config.js`) — no Docker |

---

## Features

- **Public read API** for guests; authenticated write/management API.
- **Editorial workflow** with role separation: `DRAFT → PENDING_REVIEW → PUBLISHED` (+ `REJECTED`, `SCHEDULED`, `ARCHIVED`).
- **Bilingual content**: articles, categories, and tags store translations in dedicated per-locale tables (`ArticleTranslation`, `CategoryTranslation`, `TagTranslation`) with locale resolution + fallback.
- **Full-text search** via Postgres generated `tsvector` column + GIN index on article translations.
- **Threaded comments** with a moderation queue (approve/reject/spam) and soft-delete placeholder logic.
- **Media uploads** with MIME allow-list, size limits, image re-encoding via `sharp`, local or S3/R2 storage.
- **Bookmarks**, **event-driven notifications**, and an **audit log** of sensitive actions.
- **Admin dashboard** endpoints: overview stats, top articles, user stats, audit trail.
- **Hardened by default**: Helmet CSP, strict CORS allow-list, CSRF double-submit cookies, refresh-token rotation with reuse detection, tiered rate limits, boot-time env validation.

---

## Architecture

```
Client (Next.js) → Reverse Proxy (TLS) → Nest API (Node process, PM2-managed)
                                             ├── PostgreSQL (Supabase, pooled via PgBouncer)
                                             ├── Redis (rate-limit storage)
                                             └── Object Storage (R2/S3 media)
```

- **Layered per module**: Controller → Service → Prisma.
- **Stateless API** — auth state lives in signed JWTs, so it scales horizontally behind a load balancer.
- **Async workflows** (emails, notification fan-out) use `@nestjs/event-emitter`; swappable for BullMQ later.
- **Global pipeline**: ThrottlerGuard → JwtAuthGuard (default-deny, `@Public()` opts out) → ValidationPipe → AuditInterceptor → LoggingInterceptor → TransformInterceptor (`{ data, meta }` envelope) → AllExceptionsFilter.

---

## Roles & Authorization

Roles are hierarchical (`USER < AUTHOR < EDITOR < ADMIN < SUPER_ADMIN`, see `src/common/roles/role-levels.ts`). Guests are unauthenticated visitors.

| Role | Capabilities |
|---|---|
| **Guest** | Read published content, search, view categories/tags |
| **User** | Guest rights + bookmark, comment (pending moderation), manage own profile/notifications |
| **Author** | User rights + create/edit own articles, upload media, submit for review |
| **Editor** | Author rights + publish/reject/archive any article, manage categories/tags, moderate comments |
| **Admin** | Editor rights + manage users, dashboard stats, assign roles up to Editor |
| **Super Admin** | Full access: manage Admins, hard-delete users, audit log |

Enforced via global guards and decorators:

- `JwtAuthGuard` — global default-deny; routes opt out with `@Public()`.
- `RolesGuard` — `@Roles()` / `@MinRole()` metadata checks.
- `OwnerOrRolesGuard` — ownership checks (e.g., an Author edits only their own drafts).
- `CsrfGuard` — double-submit token check on cookie-authenticated mutations.

---

## Getting Started

### Prerequisites

- **Node.js 20+** and npm
- **PostgreSQL** (Supabase recommended — see [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md))
- **Redis** (required for throttler storage)

### Install

```bash
npm install
```

### Configure

Create a `.env` file in the project root (see [Environment Variables](#environment-variables)). The app **fails fast at boot** if required variables are missing or malformed (`src/config/env.validation.ts`).

### Generate the Prisma client

```bash
npx prisma generate
```

The client is generated to `generated/prisma/` (CommonJS, per the schema's generator block) — imports look like `from 'generated/prisma/client'`.

---

## Environment Variables

Validated at startup by `src/config/env.validation.ts`. **Never commit real values.**

### Required

| Variable | Description |
|---|---|
| `DATABASE_URL` | Pooled Postgres connection (Supabase port `6543`, `?pgbouncer=true`) — used by the running app via the pg driver adapter |
| `DIRECT_URL` | Direct Postgres connection (port `5432`) — used **only** by the Prisma CLI for migrations (`prisma.config.ts`) |
| `JWT_ACCESS_SECRET` | Secret for short-lived access tokens |
| `JWT_REFRESH_SECRET` | Secret for long-lived refresh tokens |
| `JWT_EMAIL_VERIFY_SECRET` | Separate secret for email-verification tokens |
| `JWT_PASSWORD_RESET_SECRET` | Separate secret for password-reset tokens |
| `CORS_ORIGIN` | Comma-separated allow-list of frontend origins (e.g. `http://localhost:3000,https://app.example.com`) |
| `RESEND_API_KEY` | Resend API key for transactional email |
| `REDIS_URL` | Redis connection URL (throttle storage) |

### Conditionally required

| Variable | Required when |
|---|---|
| `STORAGE_PUBLIC_BASE_URL` | `STORAGE_PROVIDER=local` (public URL prefix served at `/uploads`) |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `STORAGE_PROVIDER=s3` |

### Optional (defaults shown)

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | `development` \| `production` \| `test` |
| `PORT` | `3000` | HTTP port |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Access-token lifetime |
| `JWT_REFRESH_EXPIRES_IN` | `30d` | Refresh-token lifetime |
| `JWT_EMAIL_VERIFY_EXPIRES_IN` | `24h` | Verification-link lifetime |
| `JWT_PASSWORD_RESET_EXPIRES_IN` | `15m` | Reset-link lifetime |
| `DEFAULT_LOCALE` | `AR` | Fallback locale (`AR` \| `EN`) |
| `ARGON2_MEMORY_COST` | `65536` | argon2id memory cost (KiB) |
| `ARGON2_TIME_COST` | `3` | argon2id time cost |
| `ARGON2_PARALLELISM` | `4` | argon2id parallelism |
| `STORAGE_PROVIDER` | `local` | `local` \| `s3` |
| `STORAGE_LOCAL_DIR` | `uploads` | Local upload directory |
| `S3_REGION` | `auto` | S3 region (use `auto` for R2) |
| `S3_PUBLIC_URL` | — | Optional CDN/public origin replacing the bucket URL |
| `MAIL_FROM` | `onboarding@resend.dev` | From address for emails |
| `FRONTEND_URL` | `http://localhost:3000` | Base URL used in email links |

---

## Database & Migrations

The schema lives in [`prisma/schema.prisma`](./prisma/schema.prisma). Under Prisma 7 the connection URL is **not** in the schema — the CLI reads `DIRECT_URL` from `prisma.config.ts`, while the runtime app connects through `DATABASE_URL` via the `PrismaPg` adapter (`src/prisma/prisma.service.ts`).

```bash
# Create/apply a migration in development (uses DIRECT_URL)
npx prisma migrate dev --name <change>

# Generate the client after schema changes
npx prisma generate

# Production/staging deploy step — never `db push` against production
npx prisma migrate deploy
```

Existing migrations:

1. `20260814115845_init` — all tables/enums/indexes
2. `20260814115940_add_article_search` — generated `tsvector` column + GIN index on `article_translations` for per-locale full-text search

---

## Seeding

An idempotent development seed (`prisma/seed.ts`) creates categories (incl. a nested "Tourism > Beaches" hierarchy), tags, users across every role, articles covering every status, a threaded comment matrix (incl. soft-deleted parents), bookmarks, and notifications:

```bash
npx prisma db seed
```

Seeded accounts (email domain `@rawayie.test`): author, editor, admin, super admin, and reader. All share the dev password printed by the seed script (`Rawayie@123`). Re-running never clobbers existing accounts.

---

## Running the App

```bash
# Development (watch mode, pretty logs, Swagger enabled)
npm run start:dev

# Debug mode
npm run start:debug

# Production (build then run compiled output)
npm run build
npm run start:prod
```

Useful endpoints once running:

| Endpoint | Purpose |
|---|---|
| `GET /health` | Liveness probe — verifies DB connectivity (`SELECT 1`); used by PM2/uptime monitors |
| `GET /api/docs` | Swagger UI (**disabled in production**) |

---

## API Overview

Routes are mounted at the root path (no version prefix). All responses pass through a consistent `{ data, meta }` envelope; list endpoints support pagination.

### Auth — `/auth`
`POST /register` · `POST /login` · `POST /refresh` · `POST /logout` · `POST /logout-all` · `POST /verify-email` · `POST /forgot-password` · `POST /reset-password` · `GET /me` · `PATCH /change-password`

### Users — `/users`
`GET /me` · `PATCH /me` · `GET /` (admin) · `GET /:id` (admin) · `PATCH /:id/role` · `PATCH /:id/ban` (admin) · `DELETE /:id` (super admin)

### Articles — `/articles`
`GET /` (published feed; filters: category, tag, search, sort, locale) · `GET /mine` · `GET /:slug` · `POST /` · `PATCH /:id` · `DELETE /:id` (soft delete) · `PATCH /:id/submit` · `PATCH /:id/publish` · `PATCH /:id/reject` · `PATCH /:id/archive`

### Categories & Tags — `/categories`, `/tags`
Categories: `GET /` · `GET /:slug` · `POST /` · `PATCH /:id` · `DELETE /:id`
Tags: `GET /` · `POST /` (create-if-not-exists) · `DELETE /:id`

### Comments — nested under `/articles/:articleId/comments` plus `/comments`
`GET /articles/:articleId/comments` (approved, threaded) · `POST /articles/:articleId/comments` · `PATCH /comments/:id` · `DELETE /comments/:id` · `GET /comments/moderation-queue` · `PATCH /comments/:id/approve` · `PATCH /comments/:id/reject`

### Media — `/media`
`POST /upload` · `GET /:id` · `DELETE /:id`

### Bookmarks & Notifications — `/bookmarks`, `/notifications`
Bookmarks: `GET /` · `POST /` · `DELETE /:id`
Notifications: `GET /` · `GET /unread-count` · `PATCH /:id/read` · `PATCH /read-all`

### Dashboard — `/dashboard` (Editor+)
`GET /overview` · `GET /articles/top` · `GET /users/stats` (admin) · `GET /audit-log` (super admin)

---

## Authentication Design

- **Access token** — short-lived JWT (15m default); accepted from the `Authorization: Bearer` header *or* the HttpOnly `access_token` cookie (browser SSR-friendly).
- **Refresh token** — long-lived (30d default), HttpOnly cookie, **rotated on every use**. Tokens are stored hashed (SHA-256) in the `RefreshToken` table with device/IP metadata; reuse of an already-used token revokes the whole token family (theft detection). `POST /auth/refresh` authenticates via the `refresh_token` cookie through `RefreshJwtGuard`.
- **CSRF** — double-submit pattern: login issues a readable `csrfToken` cookie; mutating requests must echo it in the `X-CSRF-Token` header (checked by `CsrfGuard`). Pure bearer-header requests skip CSRF (no cookie = no risk).
- **Logout** revokes the current refresh token; **logout-all** revokes every session.
- Passwords hashed with **argon2id** (OWASP-recommended defaults, tunable via env).

---

## Localization (AR/EN)

- Translatable entities keep language-independent slugs; names/titles/content live in per-locale translation tables.
- Read endpoints resolve locale from `?locale=ar|en` → `Accept-Language` header → `DEFAULT_LOCALE` (AR), via the shared `@Locale()` decorator (`src/common/i18n/resolve-locale.ts`).
- Responses flatten the resolved translation into the main object; if the requested locale is missing, the other locale is returned with `isFallbackLocale: true` instead of a 404.
- Write endpoints accept a `translations[]` array so each locale can be created/updated independently.
- Adding a third language later means extending the `Locale` enum and seeding rows — no breaking schema/API change.

---

## Security

- **Helmet** globally with a strict CSP (relaxed per-path for dev-only Swagger UI).
- **CORS** explicit origin allow-list, credentials enabled, methods restricted to `GET/POST/PATCH/DELETE`.
- **Rate limiting** (Redis-backed, survives restarts/multi-process):
  - Global default: **100 req/min per IP**
  - Register 5/min · Login 10/min · Refresh 20/min · Forgot-password 3/min · Media upload 10/min · Comment create 5/min (see `src/config/throttle.config.ts`)
- **Input validation**: global `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })`; HTML content sanitized server-side (`sanitize-html`) before persistence.
- **Uploads**: MIME allow-list, extension/size checks, re-encoding via `sharp`.
- **Logging**: pino JSON logs with redaction of authorization headers, cookies, CSRF tokens, and password/token body fields.
- **Errors**: centralized `AllExceptionsFilter` — no stack traces or Prisma internals leak to clients.
- **Audit log**: sensitive actions recorded via `AuditInterceptor` + `AuditLogService` (actor, action, entity, IP, metadata).
- **Env validation**: fail-fast at boot; secrets only ever via environment variables.

---

## Testing

```bash
# Unit tests (Jest, *.spec.ts under src/)
npm run test

# Watch mode
npm run test:watch

# Coverage
npm run test:cov

# E2E tests (Supertest, test/*.e2e-spec.ts)
npm run test:e2e
```

E2E tests self-contained env vars via `test/env-setup.ts` and mock persistence through `test/in-memory-prisma.ts`, covering auth flows, articles/editorial workflow, taxonomy, comments/moderation, media, bookmarks, notifications, dashboard, and the Swagger document.

Lint and format:

```bash
npm run lint      # ESLint (--fix)
npm run format    # Prettier
```

---

## Deployment (PM2)

No Docker — the app runs as a plain Node process behind a TLS-terminating reverse proxy.

```bash
npm run build                 # outputs dist/main.js
pm2 start ecosystem.config.js # starts the rawayie-api process
npx prisma migrate deploy     # explicit migration step before/at deploy
```

`ecosystem.config.js` configures:

- App name `rawayie-api`, fork mode, autorestart, `max_memory_restart: 500M`
- HTTP health monitoring against `GET /health` (restarts on failure)
- Logs to `./logs/rawayie-api-{out,error}.log` with timestamps

Production notes:

- Swagger is **not mounted** when `NODE_ENV=production`.
- Set `NODE_ENV=production` for JSON logs (info level) instead of pretty-printing.
- Use the pooled `DATABASE_URL` for the app; reserve `DIRECT_URL` for CLI migrations only (see [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md)).

---

## Project Structure

```
backend/
├── prisma/
│   ├── schema.prisma            # Models, enums, relations (no connection URL — Prisma 7)
│   ├── seed.ts                  # Idempotent dev seed
│   └── migrations/              # SQL migrations (init + full-text search)
├── prisma.config.ts             # Prisma CLI config (uses DIRECT_URL)
├── generated/prisma/            # Generated client (output of prisma generate)
├── ecosystem.config.js          # PM2 process file
├── test/                        # E2E suite (Supertest + in-memory Prisma)
└── src/
    ├── main.ts                  # Bootstrap: helmet, CORS, cookies, pipes, filters, Swagger
    ├── app.module.ts            # Root module: config, logging, throttling, feature modules
    ├── config/                  # Typed env config + boot-time validation + throttle tiers
    ├── common/
    │   ├── decorators/          # @Public(), @Roles(), @MinRole(), @CurrentUser(), @Locale(), ...
    │   ├── guards/              # JwtAuthGuard, RolesGuard, OwnerOrRolesGuard, CsrfGuard
    │   ├── interceptors/        # Audit, Logging, Transform ({ data, meta } envelope)
    │   ├── filters/             # AllExceptionsFilter
    │   ├── pipes/               # ParseCuidPipe
    │   ├── roles/               # Role hierarchy levels
    │   ├── i18n/                # Locale resolution (?locale= → Accept-Language → default)
    │   ├── utils/               # sanitize-html, slugify
    │   ├── validators/          # Custom class-validator rules
    │   ├── events/              # Domain event definitions
    │   └── swagger.ts           # OpenAPI setup (/api/docs)
    ├── prisma/                  # PrismaModule + PrismaService (driver adapter, lifecycle hooks)
    ├── health/                  # GET /health liveness probe (DB check)
    ├── mail/                    # Resend service + Handlebars templates (AR/EN)
    ├── auth/                    # Register/login/refresh/logout, JWT strategies, cookies, CSRF
    ├── users/                   # Profile + admin user management
    ├── categories/ tags/        # Taxonomy with per-locale translations
    ├── articles/                # CRUD + editorial workflow state machine
    ├── comments/                # Threaded comments + moderation queue
    ├── media/                   # Uploads; storage abstraction (local.storage / s3.storage)
    ├── bookmarks/               # Saved articles
    ├── notifications/           # Event-driven notifications + listeners
    ├── audit-log/               # Sensitive-action trail
    └── dashboard/               # Aggregation/stats endpoints
```
