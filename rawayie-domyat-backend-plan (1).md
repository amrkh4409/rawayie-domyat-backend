# Rawayie Domyat — Backend Implementation Plan

**Stack:** NestJS · Prisma · PostgreSQL · JWT (access + refresh) · HttpOnly Cookies · RBAC · Swagger
**Frontend (consumer, not built here):** Next.js · TypeScript · Tailwind · shadcn/ui

---

## 1. Goals & Scope

Rawayie Domyat is a content platform for Damietta covering articles, categories/tags, and moderated community discussion. The backend must:

- Serve a public read API (guests) and an authenticated write/management API.
- Support editorial workflow (draft → review → published) with role separation.
- Support moderated comments, media uploads, bookmarks, notifications, and admin analytics.
- Be secure by default, horizontally scalable, and observable.
- Ship in independently testable milestones rather than one big-bang release.
- Run without Docker — deployed as a standard Node.js process (e.g., via PM2 or the hosting platform's process manager), connecting to a provisioned/managed PostgreSQL instance.
- Support multi-language content — **Arabic and English at launch**, structured so additional locales can be added later without schema or API breaking changes.

---

## 2. Roles & Authorization Model

| Role | Description | Key Capabilities |
|---|---|---|
| **Guest** | Unauthenticated visitor | Read published content, search, view categories/tags, submit comment (if allowed) pending moderation |
| **User** | Registered member | Guest rights + bookmark, comment under own identity, follow categories, manage own profile/notifications |
| **Author** | Content creator | User rights + create/edit own articles (draft/pending), upload media, submit for review |
| **Editor** | Content reviewer | Author rights + edit/publish/unpublish/schedule **any** author's articles, manage categories/tags, moderate comments |
| **Admin** | Platform operator | Editor rights + manage users (except super admin), view dashboard stats, manage roles up to Editor |
| **Super Admin** | Owner-level | Full access: manage Admins, system configuration, feature flags, irreversible/destructive operations, audit log access |

### Authorization Strategy

- **RBAC via `@Roles()` decorator + `RolesGuard`**, roles stored as an enum on the `User` model (`GUEST` is implicit/unauthenticated, not stored).
- **Ownership checks** for Author-level actions via a custom `OwnerOrRolesGuard` (e.g., an Author can edit only `article.authorId === user.id` unless role ≥ Editor).
- **Resource-state guards**: e.g., only Editor+ can transition `status: PENDING_REVIEW → PUBLISHED`.
- Roles are hierarchical for convenience (`SUPER_ADMIN > ADMIN > EDITOR > AUTHOR > USER`), implemented as a numeric level so `RolesGuard` can check `>=` a minimum level as well as exact-role lists.

---

## 3. High-Level Architecture

- **Modular monolith** in NestJS (not microservices at launch — team size and domain don't justify the operational cost yet). Modules are decoupled enough to extract later if needed.
- **Layered per module**: Controller → Service → Repository (Prisma) → Database.
- **Stateless API** — auth state lives in signed JWTs, not server sessions, so the API can scale horizontally behind a load balancer if you later run multiple instances.
- **Async workflows** (email sending, image processing, notification fan-out) handled via an internal event emitter (`@nestjs/event-emitter`) at first; documented as swappable for a real queue (BullMQ/Redis) as load grows (see §11 Future Improvements).
- **File storage** abstracted behind a `StorageService` interface — local disk in dev, S3-compatible object storage (e.g., Cloudflare R2 / AWS S3 / DigitalOcean Spaces) in production.
- **Process management** — no Docker for this project. The Nest app runs as a plain Node process, managed via PM2 (or the host platform's native process supervisor, e.g. Railway/Render/systemd) with `.env`-based configuration per environment. A reverse proxy (nginx or platform-managed) handles TLS termination in front of it.

```
Client (Next.js) → Reverse Proxy (TLS) → Nest API (Node process, PM2-managed)
                                             ├── PostgreSQL (managed or self-hosted)
                                             ├── Redis (cache + rate limiting + future queue)
                                             └── Object Storage (media)
```

---

## 4. Security Plan

### 4.1 Password & Credential Security
- Hash with **argon2id** (preferred over bcrypt for modern resistance to GPU cracking); bcrypt is an acceptable fallback if ops constraints require it. Configurable cost params via env.
- Never log or return password hashes; `password` field always excluded via Prisma `select` allow-lists, never `exclude`-after-the-fact.
- Enforce minimum password policy at DTO level (length, not-common-password check optional future addition).
- Account lockout / exponential backoff after repeated failed logins (tracked per user + per IP in Redis).

### 4.2 JWT Strategy
- **Access token**: short-lived (10–15 min), JWT, sent as `Authorization: Bearer` **or** read from HttpOnly cookie (support both for API clients and browser SSR) — but for the Next.js app, prefer **HttpOnly, Secure, SameSite=Lax/Strict cookies** exclusively so tokens are inaccessible to JS (XSS mitigation).
- **Refresh token**: long-lived (7–30 days), HttpOnly cookie, **rotated on every use** (rotation + reuse detection): each refresh token is a DB-backed record (hashed) with `usedAt`; reuse of an already-used token revokes the entire token family (signals possible theft).
- Refresh tokens stored hashed (SHA-256) in `RefreshToken` table, tied to `userId`, `deviceInfo`/`userAgent`, `ip`, `expiresAt`, `revokedAt`.
- Logout revokes the specific refresh token; "logout everywhere" revokes all tokens for the user.
- Access token payload: `sub`, `role`, `roleLevel`, `tokenVersion` (bump `tokenVersion` on role change or forced logout to instantly invalidate all outstanding access tokens without waiting for expiry).

### 4.3 CSRF Strategy
Since auth relies on cookies, CSRF must be addressed explicitly:
- **Double-submit cookie pattern**: on login, also issue a non-HttpOnly `csrfToken` cookie; the frontend reads it and sends it back as an `X-CSRF-Token` header on all mutating requests (POST/PUT/PATCH/DELETE). A `CsrfGuard` compares header vs cookie.
- `SameSite=Lax` on auth cookies as a baseline defense, `Strict` where UX allows.
- CSRF guard is skipped for pure `Authorization: Bearer` requests (no cookie involved → no CSRF risk), useful for future mobile/third-party API clients.

### 4.4 Transport & Headers
- **Helmet** enabled globally (`helmet()` via `app.use`) with a tuned CSP appropriate for the Next.js frontend domain(s).
- **CORS**: explicit allow-list of origins (frontend domain(s) per environment) via env var, `credentials: true`, restricted methods/headers — never `origin: '*'` since cookies are in play.
- Force HTTPS in production (redirect at proxy level); `Strict-Transport-Security` header via Helmet.

### 4.5 Rate Limiting & Abuse Prevention
- **`@nestjs/throttler`** globally, backed by Redis storage for multi-instance consistency.
- Tiered limits: stricter on `/auth/login`, `/auth/register`, `/auth/refresh`, `/comments` (write); looser on public GET endpoints.
- IP + user-based composite keys where authenticated.
- Captcha hook point (e.g., hCaptcha/Turnstile) reserved for register/comment endpoints as a future toggle.

### 4.6 Input Validation & Sanitization
- **`class-validator` + `class-transformer`** with a global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` — strips unknown fields, rejects extras, coerces types.
- Rich-text/comment/article body content sanitized server-side (allow-list HTML sanitizer, e.g. `sanitize-html`) before persistence to prevent stored XSS, regardless of frontend editor trust.
- File upload validation: MIME-type allow-list, extension check, max size, and (for images) re-encoding via `sharp` to strip EXIF/malicious payloads and normalize format.

### 4.7 Other
- Centralized `AllExceptionsFilter` — never leak stack traces or Prisma errors to clients in production.
- Audit log table for sensitive actions (role changes, deletions, publish/unpublish, ban) — who did what, when, to what entity.
- Secrets via environment variables only, `.env` excluded from VCS, validated at boot with a `zod`/`class-validator`-based config schema (fail fast on missing/invalid env).
- Dependency vulnerability scanning (`npm audit` / Dependabot) as a CI gate.

---

## 5. Database Schema Design (Prisma / PostgreSQL)

### 5.1 Design Principles
- Use `cuid()` or `uuid()` primary keys (not sequential ints) to avoid enumeration and ease future multi-region/merge scenarios.
- `createdAt`/`updatedAt` on every table via `@default(now())` / `@updatedAt`.
- Soft-delete (`deletedAt DateTime?`) on user-facing content (articles, comments) to support moderation/undo and audit; hard-delete only for truly ephemeral data (refresh tokens, sessions).
- Explicit join tables for many-to-many relations (article↔tag) to allow future metadata on the relation.
- Enums for fixed vocab (`Role`, `ArticleStatus`, `CommentStatus`, `NotificationType`, `Locale`) — cheap integrity, cheap validation.
- Every foreign key gets an explicit `onDelete`/`onUpdate` policy — nothing left to Prisma/Postgres defaults.
- **Translatable content lives in dedicated per-locale tables** (`ArticleTranslation`, `CategoryTranslation`, `TagTranslation`), not parallel columns (`titleAr`/`titleEn`). A `Locale` enum (`AR`, `EN` today) keeps the door open to adding a third language later by inserting rows, not migrating columns or touching application code beyond a locale allow-list.

### 5.2 Core Entities (conceptual)

**User**
- id, email (unique), passwordHash, name, avatarUrl, bio, role (enum), roleLevel (int, denormalized for fast guard checks), tokenVersion (int), isActive, isBanned, emailVerifiedAt, createdAt, updatedAt, deletedAt
- Relations: articles (as author), comments, bookmarks, notifications, refreshTokens, auditLogs (as actor)

**RefreshToken**
- id, userId → User (`onDelete: Cascade`), tokenHash (unique), userAgent, ip, expiresAt, usedAt, revokedAt, replacedByTokenId (self-relation, nullable), createdAt

**Category**
- id, slug (unique, locale-independent — used in URLs so it stays stable across languages), parentId → Category (self-relation, `onDelete: SetNull`, nullable — supports subcategories e.g. "Tourism > Beaches"), order, createdAt, updatedAt
- Index on `slug`, `parentId`
- Translatable fields (`name`, `description`) live in `CategoryTranslation`, not on this table

**CategoryTranslation**
- id, categoryId → Category (`onDelete: Cascade`), locale (enum: `AR`, `EN`), name, description
- Unique composite `(categoryId, locale)` — exactly one translation row per language per category
- Index: `(categoryId, locale)`

**Tag**
- id, slug (unique, locale-independent), createdAt
- Translatable field (`name`) lives in `TagTranslation`

**TagTranslation**
- id, tagId → Tag (`onDelete: Cascade`), locale (enum), name
- Unique composite `(tagId, locale)`

**Article**
- id, slug (unique, locale-independent), coverImageId → Media (nullable), authorId → User (`onDelete: Restrict` — preserve content even if author removed; ownership transferable by admin instead), categoryId → Category (`onDelete: SetNull`), status (enum: `DRAFT, PENDING_REVIEW, PUBLISHED, SCHEDULED, ARCHIVED, REJECTED`), publishedAt, scheduledAt, viewCount (int, default 0), isFeatured, createdAt, updatedAt, deletedAt
- Relations: translations (`ArticleTranslation`), tags (m2m via `ArticleTag`), comments, bookmarks, media (gallery, m2m or 1-to-many via `ArticleMedia`)
- Indexes: `slug`, `status`, `(status, publishedAt)` composite for feed queries, `categoryId`, `authorId`
- Note: the article's editorial **status and workflow are language-agnostic** — one Article row moves through DRAFT → PUBLISHED regardless of how many locales have content filled in, avoiding duplicated moderation/publish logic per language

**ArticleTranslation**
- id, articleId → Article (`onDelete: Cascade`), locale (enum), title, excerpt, content (sanitized HTML/markdown), readingTimeMinutes
- Unique composite `(articleId, locale)`
- Indexes: `(articleId, locale)`, full-text index on `title`/`content` per locale (Postgres `tsvector` generated column, one search config per language — `simple`/`english` for EN, `arabic`-compatible config or unaccented normalization for AR) for language-aware search

**ArticleTag** (join table)
- articleId, tagId — composite PK, both `onDelete: Cascade` (tags themselves are translated via `TagTranslation`, so the join stays language-agnostic)

**Comment**
- id, content, authorId → User (`onDelete: Cascade`), articleId → Article (`onDelete: Cascade`), parentId → Comment (self-relation, nullable, for threaded replies, `onDelete: Cascade`), status (enum: `PENDING, APPROVED, REJECTED, SPAM`), moderatedById → User (nullable), moderatedAt, createdAt, updatedAt, deletedAt
- Indexes: `(articleId, status)`, `parentId`, `authorId`

**Media**
- id, url, storageKey, mimeType, size, width, height, alt, uploadedById → User, createdAt
- Index: `uploadedById`

**Bookmark**
- id, userId → User (`onDelete: Cascade`), articleId → Article (`onDelete: Cascade`)
- Unique composite `(userId, articleId)` to prevent duplicates

**Notification**
- id, userId → User (`onDelete: Cascade`), type (enum: `COMMENT_REPLY, ARTICLE_PUBLISHED, COMMENT_MODERATED, ARTICLE_APPROVED, SYSTEM`), payload (JSON), isRead, createdAt
- Index: `(userId, isRead)`

**AuditLog**
- id, actorId → User (nullable, `onDelete: SetNull` — keep log even if actor deleted), action (string/enum), entityType, entityId, metadata (JSON), ip, createdAt
- Index: `(entityType, entityId)`, `actorId`

### 5.3 Cascade Rule Summary

| Relation | On Delete | Rationale |
|---|---|---|
| RefreshToken.userId → User | Cascade | Tokens are meaningless without the user |
| Comment.authorId → User | Cascade | Simplify GDPR-style user deletion (or switch to anonymize-in-place if history matters) |
| Comment.articleId → Article | Cascade | Comments have no meaning without the article |
| Comment.parentId → Comment | Cascade | Delete reply thread with parent |
| Article.authorId → User | Restrict | Prevent accidental loss of published content; require reassignment first |
| Article.categoryId → Category | SetNull | Article survives category deletion, becomes uncategorized |
| Bookmark.userId / articleId | Cascade | Bookmark is a pure junction, meaningless orphaned |
| AuditLog.actorId → User | SetNull | Preserve audit trail even if actor account removed |
| ArticleTranslation.articleId → Article | Cascade | A translation has no meaning without its parent article |
| CategoryTranslation.categoryId → Category | Cascade | Same — translation is a dependent row, not a standalone entity |
| TagTranslation.tagId → Tag | Cascade | Same |

### 5.4 Indexing Strategy
- All foreign keys indexed (Prisma does this by default for relations, verified explicitly).
- Composite indexes matching actual query patterns: `(status, publishedAt DESC)` on Article for the public feed; `(articleId, status)` on Comment for "approved comments per article"; `(articleId, locale)` / `(categoryId, locale)` / `(tagId, locale)` as unique indexes on the translation tables, since every locale lookup is scoped by parent + language.
- Postgres full-text search via generated `tsvector` column + GIN index **per locale** on `ArticleTranslation` (`title`/`content`), rather than `ILIKE` scans, from day one — search relevance and stemming differ meaningfully between Arabic and English, so a single shared index would degrade both.
- Unique constraints double as indexes: `slug` fields (locale-independent, one canonical URL per article regardless of viewing language), `(userId, articleId)` on Bookmark, `(articleId|categoryId|tagId, locale)` on the translation tables.

---

## 6. Module Breakdown & REST API Design

Base path: `/api/v1`. All responses JSON; list endpoints paginated (`?page=&limit=`, cursor-based option documented for high-traffic feeds later).

**Locale handling (applies across all content endpoints):**
- Every GET endpoint that returns translatable content (Articles, Categories, Tags) accepts a `?locale=ar|en` query param; if omitted, it falls back to an `Accept-Language` header, then a configured default (`AR`, matching the site's primary audience).
- A shared `LocaleParamDto`/`@Locale()` param decorator (in `common/`) resolves and validates the requested locale once per request, so every controller reads it the same way instead of re-implementing fallback logic.
- Responses return only the resolved-locale translation flattened into the main object (e.g., `{ id, slug, title, excerpt, content, ... }`) — the frontend never has to unwrap a `translations[]` array for normal reads. If a translation is missing for the requested locale, the API falls back to the other configured locale and marks the response with `isFallbackLocale: true`, rather than 404ing on a partially-translated item.
- Write endpoints (`POST`/`PATCH` on Article/Category/Tag) accept a `translations` array in the body (one entry per locale being created/updated: `{ locale, title, excerpt, content }` etc.), validated so each entry only contains fields relevant to its entity and at least one locale is required to save.
- Admin/editor "manage content" list views can request `?locale=all` to see completion status across both languages at once (useful for a translation-progress dashboard later).

### 6.1 Auth Module (`/auth`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| POST | `/auth/register` | Throttle | Create USER account, send verification email |
| POST | `/auth/login` | Throttle | Validate credentials, issue access+refresh cookies |
| POST | `/auth/refresh` | RefreshTokenGuard | Rotate refresh token, issue new access token |
| POST | `/auth/logout` | JwtAuthGuard | Revoke current refresh token |
| POST | `/auth/logout-all` | JwtAuthGuard | Revoke all refresh tokens (bump tokenVersion) |
| POST | `/auth/verify-email` | Throttle | Confirm email via token |
| POST | `/auth/forgot-password` | Throttle | Send reset email |
| POST | `/auth/reset-password` | Throttle | Set new password via reset token |
| GET | `/auth/me` | JwtAuthGuard | Return current user profile |

DTOs: `RegisterDto`, `LoginDto`, `ForgotPasswordDto`, `ResetPasswordDto` — all with `class-validator` decorators (`@IsEmail`, `@MinLength(8)`, etc.).

### 6.2 Users Module (`/users`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/users/me` | JwtAuthGuard | Own profile |
| PATCH | `/users/me` | JwtAuthGuard | Update own profile (name, bio, avatar) |
| GET | `/users` | RolesGuard(ADMIN+) | List/search users, paginated |
| GET | `/users/:id` | RolesGuard(ADMIN+) | User detail |
| PATCH | `/users/:id/role` | RolesGuard(SUPER_ADMIN for Admin promotion; ADMIN for ≤Editor) | Change role |
| PATCH | `/users/:id/ban` | RolesGuard(ADMIN+) | Ban/unban |
| DELETE | `/users/:id` | RolesGuard(SUPER_ADMIN) | Hard delete / anonymize |

### 6.3 Articles Module (`/articles`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/articles` | Public | Published list, filters: category, tag, search, sort, `locale` |
| GET | `/articles/:slug` | Public | Article detail, resolved to `locale` (increments viewCount async) |
| POST | `/articles` | RolesGuard(AUTHOR+) | Create draft with `translations[]` (at least one locale) |
| PATCH | `/articles/:id` | OwnerOrRolesGuard(EDITOR+) | Update own draft or any (editor); can add/update a subset of `translations[]` without touching others |
| DELETE | `/articles/:id` | OwnerOrRolesGuard(EDITOR+) | Soft delete (all translations go with it) |
| PATCH | `/articles/:id/submit` | OwnerOrRolesGuard | Author submits DRAFT → PENDING_REVIEW |
| PATCH | `/articles/:id/publish` | RolesGuard(EDITOR+) | PENDING_REVIEW → PUBLISHED |
| PATCH | `/articles/:id/reject` | RolesGuard(EDITOR+) | PENDING_REVIEW → REJECTED (+reason) |
| PATCH | `/articles/:id/archive` | RolesGuard(EDITOR+) | PUBLISHED → ARCHIVED |
| GET | `/articles/mine` | JwtAuthGuard(AUTHOR+) | Own articles across all statuses, `?locale=all` shows per-language completeness |

DTOs: `CreateArticleDto` (includes `translations: ArticleTranslationDto[]`), `UpdateArticleDto` (PartialType, translations optional/partial), `QueryArticleDto` (pagination/filter/locale), `RejectArticleDto`, `ArticleTranslationDto` (`locale`, `title`, `excerpt`, `content`).

### 6.4 Categories Module (`/categories`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/categories` | Public | Tree/list, resolved to `locale` |
| GET | `/categories/:slug` | Public | Detail + article count, resolved to `locale` |
| POST | `/categories` | RolesGuard(EDITOR+) | Create with `translations[]` (AR + EN) |
| PATCH | `/categories/:id` | RolesGuard(EDITOR+) | Update, including per-locale translation edits |
| DELETE | `/categories/:id` | RolesGuard(ADMIN+) | Delete (children reassigned via SetNull, translations cascade) |

### 6.5 Tags Module (`/tags`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/tags` | Public | List, optional search, resolved to `locale` |
| POST | `/tags` | RolesGuard(AUTHOR+) | Create-if-not-exists (author tagging own article); accepts `translations[]` |
| DELETE | `/tags/:id` | RolesGuard(EDITOR+) | Delete (translations cascade) |

### 6.6 Comments Module (`/comments`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/articles/:articleId/comments` | Public | Approved comments, threaded |
| POST | `/articles/:articleId/comments` | JwtAuthGuard(USER+) + Throttle + CsrfGuard | Create, defaults to PENDING (or auto-approve for trusted roles) |
| PATCH | `/comments/:id` | OwnerGuard | Edit own comment (window-limited) |
| DELETE | `/comments/:id` | OwnerOrRolesGuard(EDITOR+) | Delete own or moderate |
| GET | `/comments/moderation-queue` | RolesGuard(EDITOR+) | PENDING comments list |
| PATCH | `/comments/:id/approve` | RolesGuard(EDITOR+) | Approve |
| PATCH | `/comments/:id/reject` | RolesGuard(EDITOR+) | Reject/mark spam |

### 6.7 Media Module (`/media`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| POST | `/media/upload` | JwtAuthGuard(AUTHOR+) + file validation pipe | Upload image, returns Media record |
| GET | `/media/:id` | Public | Redirect/serve metadata (actual file via CDN/storage URL) |
| DELETE | `/media/:id` | OwnerOrRolesGuard(EDITOR+) | Remove |

Uses `FileInterceptor` + custom `ParseFilePipe` (MIME allow-list, max size) + `sharp` for image processing/resizing (thumbnail generation).

### 6.8 Bookmarks Module (`/bookmarks`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/bookmarks` | JwtAuthGuard | Own bookmarks, paginated |
| POST | `/bookmarks` | JwtAuthGuard | Add (article id) |
| DELETE | `/bookmarks/:id` | OwnerGuard | Remove |

### 6.9 Notifications Module (`/notifications`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/notifications` | JwtAuthGuard | List own, paginated, unread-first |
| PATCH | `/notifications/:id/read` | OwnerGuard | Mark read |
| PATCH | `/notifications/read-all` | JwtAuthGuard | Mark all read |

Emitted internally via `EventEmitter2` listeners (e.g., `comment.approved`, `article.published`) rather than services calling each other directly — keeps modules decoupled.

### 6.10 Dashboard/Stats Module (`/dashboard`)
| Method | Endpoint | Guard | Description |
|---|---|---|---|
| GET | `/dashboard/overview` | RolesGuard(EDITOR+) | Counts: articles by status, pending comments |
| GET | `/dashboard/articles/top` | RolesGuard(EDITOR+) | Most viewed/bookmarked in range |
| GET | `/dashboard/users/stats` | RolesGuard(ADMIN+) | Registrations over time, active authors |
| GET | `/dashboard/audit-log` | RolesGuard(SUPER_ADMIN) | Audit trail, filterable |

### 6.11 Cross-Cutting: Guards & Pipes Used Everywhere
- `JwtAuthGuard` — validates access token (from cookie or bearer), attaches `req.user`.
- `RolesGuard` — checks `roleLevel` against route metadata (`@Roles()` / `@MinRole()`).
- `OwnerOrRolesGuard` — passes if `resource.ownerId === user.id` OR role meets minimum.
- `CsrfGuard` — applied to all cookie-authenticated mutating routes.
- `ThrottlerGuard` — global default + route-level overrides via `@Throttle()`.
- Global `ValidationPipe` — every DTO validated/transformed/whitelisted.
- `ParseUUIDPipe`/`ParseCuidPipe` on all `:id` route params.
- Global `AllExceptionsFilter` + `LoggingInterceptor` (structured request logs) + `TransformInterceptor` (consistent `{ data, meta }` response envelope).
- `@Locale()` param decorator — resolves `?locale=` → `Accept-Language` → default, validated against the `Locale` enum, used by Articles/Categories/Tags controllers to pick which translation row to flatten into the response.

---

## 7. Folder Structure (NestJS)

```
src/
├── main.ts                     # Bootstraps app, global pipes/filters/interceptors, Swagger, Helmet
├── app.module.ts                # Root module, imports ConfigModule, all feature modules
│
├── config/                      # Centralized, validated environment configuration
│   ├── configuration.ts         # Typed config factory (db, jwt, storage, redis, cors)
│   └── env.validation.ts        # Boot-time env schema validation (fail fast)
│
├── common/                      # Shared, module-agnostic building blocks
│   ├── decorators/               # @Roles(), @CurrentUser(), @Public(), @Locale()
│   ├── guards/                   # JwtAuthGuard, RolesGuard, OwnerOrRolesGuard, CsrfGuard
│   ├── interceptors/              # LoggingInterceptor, TransformInterceptor
│   ├── filters/                  # AllExceptionsFilter
│   ├── pipes/                    # Custom parse/validation pipes
│   ├── dto/                      # PaginationQueryDto, shared response DTOs
│   ├── constants/                 # Role hierarchy map, enums shared cross-module
│   └── i18n/                     # Supported-locale list, default locale, locale-resolution helper used by @Locale()
│
├── prisma/                      # Database access layer
│   ├── prisma.module.ts          # Global module exporting PrismaService
│   ├── prisma.service.ts         # Extends PrismaClient, handles connect/disconnect lifecycle
│   └── schema.prisma             # Single source of truth for DB schema + migrations/
│
├── modules/
│   ├── auth/                     # Login/register/refresh/JWT strategy, Passport strategies
│   │   ├── strategies/            # JwtStrategy, RefreshJwtStrategy
│   │   ├── dto/
│   │   ├── auth.controller.ts
│   │   ├── auth.service.ts
│   │   └── auth.module.ts
│   ├── users/                    # Profile + admin user management
│   ├── articles/                 # Article CRUD + editorial workflow
│   ├── categories/
│   ├── tags/
│   ├── comments/                 # Includes moderation sub-routes
│   ├── media/                    # Upload handling + StorageService abstraction
│   │   └── storage/               # storage.interface.ts, local.storage.ts, s3.storage.ts
│   ├── bookmarks/
│   ├── notifications/            # + listeners/ for event-driven notification creation
│   ├── dashboard/                # Aggregation queries, admin-only
│   └── audit-log/                # Write-side used internally by other modules via a shared service
│
├── mail/                         # Email sending abstraction (verification, reset, digest)
│   ├── mail.service.ts
│   └── templates/
│
└── health/                       # /health endpoint for uptime/process-manager checks

test/
├── unit/                         # Per-service unit tests (mocked Prisma)
├── integration/                  # Module-level tests against a test DB
└── e2e/                          # Full HTTP flow tests (Supertest) per milestone
```

**Why this shape:**
- `common/` vs `modules/*` separation keeps cross-cutting concerns (guards, pipes) from being duplicated or module-coupled.
- `prisma/` as its own module (not inside `common/`) because it's a distinct infrastructure boundary — every feature module imports it, but it owns lifecycle/connection concerns.
- `storage/` abstracted inside `media/` so switching from local disk to S3 in production is a one-file swap, not a rewrite.
- `audit-log/` is a module but primarily consumed as an injectable service by others (`AuditLogService.record(...)`) — keeps sensitive-action logging consistent and centralized rather than ad hoc `console.log`s scattered around.
- `mail/` separated from `auth/` since notifications and future digests will also need it.
- Tests split by type so CI can run fast unit tests on every push and slower e2e suites pre-merge.

---

## 8. Deployment & Environments (No Docker)

- Runs as a standard compiled Node.js app (`npm run build` → `dist/`), started via `node dist/main.js`, kept alive in production via **PM2** (`pm2 start dist/main.js --name rawayie-api`) or the hosting platform's native process supervisor (e.g., Railway, Render, a VPS with systemd).
- Environment separation via `.env.development`, `.env.staging`, `.env.production` (never committed), loaded through the validated `ConfigModule` from §7.
- PostgreSQL and Redis provisioned as managed services (e.g., a managed Postgres instance + managed Redis) or installed directly on the host — connection strings supplied via env vars, no container orchestration required.
- Prisma migrations run as an explicit deploy step (`npx prisma migrate deploy`) as part of the deployment script/CI job — never `db push` in production.
- `/health` endpoint used by the process manager / uptime monitor for liveness checks and auto-restart on failure.
- Reverse proxy (nginx, or the PaaS's built-in proxy) in front of the Node process handles TLS termination and can also enforce basic request size limits ahead of the app.
- If the project's deployment needs change later, this setup can be containerized in a single follow-up step without touching application code — the app itself has no Docker-specific assumptions baked in.

## 9. Swagger / API Documentation

- `@nestjs/swagger` bootstrapped in `main.ts`, served at `/api/docs` (disabled or auth-gated in production, or exposed read-only — decision left to deployment policy).
- Every DTO annotated with `@ApiProperty()`; every controller method with `@ApiOperation()`, `@ApiResponse()`, `@ApiBearerAuth()`/cookie scheme as relevant.
- Grouped by module via `@ApiTags()` for a navigable UI matching the module list in §6.
- Generated OpenAPI JSON exported as a build artifact so the Next.js team can codegen typed API clients if desired (future improvement).

---

## 10. Milestones (Independently Testable)

**M0 — Project Foundation**
Nest project scaffold, Prisma + Postgres connected, `ConfigModule` with validated env, Swagger boot, `/health` endpoint, global pipes/filters wired, PM2 process file for local/prod runs.
*Testable via:* app boots, `/health` returns 200, Swagger UI loads.

**M1 — Auth & Users**
Full auth module (register/login/refresh/logout/verify/reset), `RefreshToken` rotation + reuse detection, `JwtAuthGuard`, `RolesGuard`, `CsrfGuard`, Users module (profile + admin listing/role change).
*Testable via:* e2e suite covering register→login→refresh→logout, role-gated endpoint returns 403 for insufficient role.

**M2 — Taxonomy: Categories & Tags (with translations)**
CRUD with role gates, slug generation/uniqueness (locale-independent), nested categories, `CategoryTranslation`/`TagTranslation` tables, `@Locale()` resolution + fallback behavior.
*Testable via:* CRUD e2e tests per role; fetching with `?locale=ar` vs `?locale=en` returns the correct translation; missing-translation fallback returns `isFallbackLocale: true` instead of 404.

**M3 — Articles & Editorial Workflow (with translations)**
Full Article CRUD against `ArticleTranslation`, status state machine (kept language-agnostic on the parent Article), ownership guard, per-locale search/filter/pagination, per-locale full-text index.
*Testable via:* e2e covering draft→submit→publish→reject flows across Author/Editor roles; unauthorized transitions rejected; creating/updating a single locale's translation doesn't affect the other; search returns correct results per locale.

**M4 — Media Uploads**
Upload endpoint, storage abstraction (start local), image processing/validation, linking media to articles.
*Testable via:* upload valid/invalid files, size/type limits enforced, returned URLs resolve.

**M5 — Comments & Moderation**
Threaded comments, moderation queue, approve/reject, rate limiting on posting.
*Testable via:* guest cannot post, user post lands PENDING, editor approve/reject flows, throttle triggers on spam attempts.

**M6 — Bookmarks & Notifications**
Bookmark CRUD, event-driven notification creation (article published, comment reply, moderation outcome), read/unread state.
*Testable via:* triggering an event (e.g., publish) produces the expected notification record.

**M7 — Dashboard & Audit Log**
Aggregation endpoints, audit log writes wired into all sensitive actions from prior milestones, audit log query endpoint.
*Testable via:* performing a tracked action produces a corresponding audit entry; stats endpoints return correct aggregates against seeded data.

**M8 — Hardening & Production Readiness**
Full Helmet/CORS/CSRF review, rate-limit tuning, load testing key endpoints (article feed, search), structured logging, PM2 production config, CI pipeline (lint, test, build, migrate deploy), backup/restore drill for Postgres.
*Testable via:* security checklist sign-off, CI green on full test suite, staging deploy smoke test.

Each milestone ends with its own e2e suite committed, so regressions in later milestones are caught immediately.

---

## 11. Future Improvements (Post-Launch)

- **Places & Events**: reintroduce as a dedicated module (local businesses, tourism spots, history entries, events) once the core content platform is stable — the schema and API pattern from the original plan (submission → approval workflow, geo/date filtering) can be dropped in cleanly since Category/Media/Bookmark are already generic enough to extend.
- **Search**: move from Postgres full-text to a dedicated engine (Meilisearch/Typesense/Elasticsearch) if content volume/query complexity grows.
- **Queueing**: replace in-process `EventEmitter2` with **BullMQ + Redis** for notification fan-out, email sending, and image processing — needed once volume makes synchronous/in-process handling a bottleneck.
- **Caching**: Redis-backed response caching for public GET endpoints (category trees, popular articles) with tag-based invalidation on publish/edit.
- **CDN**: front media/storage with a CDN; move image transforms to on-the-fly (e.g., Cloudflare Images) rather than pre-generating fixed sizes.
- **Containerization**: revisit Docker if the deployment target changes (e.g., moving to Kubernetes or a team workflow that benefits from environment parity) — the app has no code-level dependency on it either way.
- **Additional locales**: the translation-table design (§5.2) already supports this — adding a third language (e.g., French for tourists) is a matter of extending the `Locale` enum and seeding rows, not a schema migration on Article/Category/Tag themselves.
- **UI-facing translation tooling**: a lightweight "translation completeness" dashboard view (which articles are AR-only, EN-only, or both) becomes straightforward once `?locale=all` responses are in place from M2/M3 — worth adding to the Dashboard module post-launch if editors need it.
- **API versioning**: `/api/v2` path strategy once breaking changes are needed, with deprecation headers on v1.
- **Analytics**: replace basic `viewCount` increment with a proper event-based analytics pipeline (privacy-respecting, aggregated) for richer dashboard insights.
- **Typed API client generation**: auto-generate a TypeScript client for the Next.js frontend from the Swagger/OpenAPI spec in CI.
- **Mobile app support**: Bearer-token auth path (already reserved in the JWT/CSRF design) becomes the primary flow for a future mobile client.

---

## 12. Open Decisions to Confirm Before Coding

1. Auto-approve comments for trusted roles (User with history) or always moderate?
2. Should **Comments** themselves be translatable/language-tagged (e.g., a comment written in EN on an AR-viewed article), or are comments always in whatever language the commenter typed, with no per-locale storage needed? (Default assumption: comments are free-text, not translated — `Comment.content` stays a single field.)
3. Default locale when neither `?locale=` nor `Accept-Language` is present — assumed `AR` per §6, confirm this matches audience expectations.
4. Object storage provider for production media (S3 vs R2 vs Spaces) — affects `StorageService` config, not architecture.
5. Email provider (SES/Postmark/SendGrid) for verification/reset/notification emails — and whether transactional emails (verify, reset) also need AR/EN templates.
6. Hosting target (VPS + PM2, Railway, Render, etc.) — determines the exact deployment script in §8.

---

*This document defines architecture, security, schema, API surface, folder structure, and delivery plan — without Docker, without Places/Events, and with Arabic/English content support built into the schema from day one. No implementation code has been written per your instruction — ready to begin scaffolding M0 on your go-ahead.*
