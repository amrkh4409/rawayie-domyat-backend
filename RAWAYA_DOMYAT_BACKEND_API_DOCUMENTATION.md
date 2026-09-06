# Rawaya Domyat Backend — API Documentation

> **Audience:** Frontend developers building against this API.
> **Source of truth:** This document was produced by a full reverse-engineering audit of the backend source code (`src/`, `prisma/schema.prisma`, `main.ts`, config modules), followed by a line-by-line verification pass over every controller, service, DTO and guard. Where Swagger annotations and actual runtime behavior differ, **the actual behavior is documented** and the discrepancy is flagged in §14 (Known Quirks & Inconsistencies).
>
> Interactive OpenAPI docs are also available at **`GET /api/docs`** (non-production only).

---

## Table of Contents

1. [Overview](#1-overview)
2. [Base URL, CORS & Conventions](#2-base-url-cors--conventions)
3. [Response & Error Envelopes](#3-response--error-envelopes)
4. [Authentication](#4-authentication)
5. [Authorization: Roles & Guards](#5-authorization-roles--guards)
6. [CSRF Protection](#6-csrf-protection)
7. [Rate Limiting](#7-rate-limiting)
8. [Localization (AR/EN)](#8-localization-aren)
9. [Pagination, Filtering, Sorting, Search](#9-pagination-filtering-sorting-search)
10. [Endpoint Reference](#10-endpoint-reference)
    - 10.1 [Root & Health](#101-root--health)
    - 10.2 [Auth — `/auth`](#102-auth--auth)
    - 10.3 [Users — `/users`](#103-users--users)
    - 10.4 [Categories — `/categories`](#104-categories--categories)
    - 10.5 [Tags — `/tags`](#105-tags--tags)
    - 10.6 [Articles — `/articles`](#106-articles--articles)
    - 10.7 [Comments](#107-comments)
    - 10.8 [Bookmarks — `/bookmarks`](#108-bookmarks--bookmarks)
    - 10.9 [Notifications — `/notifications`](#109-notifications--notifications)
    - 10.10 [Media — `/media`](#1010-media--media)
    - 10.11 [Dashboard — `/dashboard`](#1011-dashboard--dashboard)
11. [Data Models (Response Shapes)](#11-data-models-response-shapes)
12. [Notifications & Domain Events](#12-notifications--domain-events)
13. [Environment Variables](#13-environment-variables)
14. [Known Quirks & Inconsistencies](#14-known-quirks--inconsistencies)

---

## 1. Overview

Rawaya Domyat is a bilingual (Arabic/English) content-publishing platform backend built with:

| Concern | Technology |
|---|---|
| Framework | NestJS 11 on Express |
| Database | PostgreSQL (Supabase) via Prisma ORM 7 (`@prisma/adapter-pg`) |
| Auth | JWT access + refresh tokens in HttpOnly cookies (Bearer header also accepted), argon2id password hashing, refresh-token rotation with reuse detection |
| CSRF | Double-submit cookie pattern (`csrf_token` cookie + `X-CSRF-Token` header) |
| Rate limiting | `@nestjs/throttler` backed by Redis |
| Email | Resend (verification + password reset) |
| Media | Local disk or S3/R2; all images re-encoded to WebP via sharp |
| Docs | Swagger UI at `/api/docs` (non-production only) |

**Domain concepts**

- **Articles** have translations per locale (`AR`/`EN`), go through an editorial workflow (`DRAFT → PENDING_REVIEW → PUBLISHED / REJECTED / ARCHIVED`, plus `SCHEDULED`), and support categories, tags, cover images and view counts.
- **Categories** form a hierarchy (parent/child) with per-locale names/descriptions.
- **Tags** are multilingual labels attached to articles.
- **Comments** are threaded, moderated (`PENDING → APPROVED / REJECTED / SPAM`), and editable only within 15 minutes of **creation**.
- **Users** have roles (`USER < AUTHOR < EDITOR < ADMIN < SUPER_ADMIN`); authors write, editors moderate/publish, admins manage users, super-admins manage admins and see the audit log.
- Deletion semantics vary: articles, comments, users and media soft-delete (`deletedAt`) — but **categories and tags are hard-deleted**. All tables use cuid string IDs.

---

## 2. Base URL, CORS & Conventions

- **No global API prefix.** Routes are mounted at the root: `/auth/...`, `/articles/...`, etc. (Only Swagger lives under `/api/docs`.)
- **Default port:** `3000` (env `PORT`). In development the frontend typically calls `http://localhost:3000`.
- **CORS:** strict allow-list from env `CORS_ORIGIN` (comma-separated). Credentials are enabled (`Access-Control-Allow-Credentials: true`) and allowed methods are `GET, POST, PATCH, DELETE`. The frontend origin must be listed exactly (scheme + host + port) or browser requests will fail.
- **Cookies:** because auth relies on cookies, every browser request must be sent with `credentials: 'include'` (fetch) / `withCredentials: true` (axios).
- **IDs:** all resource IDs are cuid strings (25 chars, start with `c`, lowercase alphanumeric), e.g. `cmfx0k3j2h9q8w7e6r5t4y1zab`. Path params named `:id` are validated against `/^c[0-9a-z]{24}$/` — anything else returns `400` with message `Validation failed (cuid string is expected)`.
- **Timestamps:** all datetimes are ISO 8601 UTC strings (e.g. `2026-08-21T10:30:00.000Z`).
- **HTTP methods in use:** `GET`, `POST`, `PATCH`, `DELETE`. There are no `PUT` endpoints.
- **Static files:** local media uploads are served at `/uploads/<key>` (dev/local storage mode only).

---

## 3. Response & Error Envelopes

### 3.1 Success envelope

Every successful response (all 2xx except `204`) is wrapped by a global interceptor:

```json
{
  "success": true,
  "data": { ... },
  "timestamp": "2026-08-21T10:30:00.000Z"
}
```

- Single resources: `data` is the object.
- Lists: `data` is itself a pagination envelope (see §9) — i.e. the final JSON looks like `{ success, data: { data: [...], meta: {...} }, timestamp }` or `{ success, data: { items: [...], total, ... }, timestamp }`. **Always unwrap `.data`.**
- `204 No Content` responses (most deletes, logout, password flows) have an **empty body**.

### 3.2 Error envelope

All errors (including validation, guards, rate limits, unexpected exceptions) return:

```json
{
  "statusCode": 400,
  "message": "Something went wrong",
  "error": "Bad Request",
  "path": "/articles/abc",
  "timestamp": "2026-08-21T10:30:00.000Z"
}
```

Rules:

- `message` is always a **string**. When a validation error produces multiple messages they are joined with `", "`.
- `error` is a human-readable reason: the exception's own error label when available (e.g. `"Bad Request"`, `"Conflict"`, `"Unauthorized"`), otherwise the literal `"Http Exception"` (when the framework throws with a plain-string message), otherwise `"Internal Server Error"`.
- Unhandled exceptions become `500` with `message: "Internal server error"`.
- Rate-limited requests return `429` with `message: "ThrottlerException: Too Many Requests"`.
- Validation failures (`400`) come from class-validator; unknown body/query fields are rejected (`whitelist` + `forbidNonWhitelisted` are ON) — sending an undocumented field yields `400` with `property X should not exist`.

### 3.3 Standard status codes

| Code | Meaning in this API |
|---|---|
| 200 | OK (also used by one delete endpoint — bookmarks, see §14) |
| 201 | Resource created (register, articles, comments, bookmarks, media upload, categories, tags) |
| 204 | Success with empty body (logout, password flows, most deletes, verify/reset email) |
| 400 | Validation error (body/query/path) |
| 401 | Not authenticated / bad credentials / invalid token |
| 403 | Authenticated but forbidden (role, ownership, CSRF, banned account) |
| 404 | Resource not found (or hidden from you) |
| 409 | Conflict (duplicate email/slug/bookmark, invalid workflow transition, edit-window expired) |
| 413 | Uploaded file too large (`message: "File too large"`) |
| 415 | Unsupported media type (upload sniffing) |
| 429 | Rate limited |
| 500 | Unexpected server error |
| 501 | Not implemented (only `DELETE /articles/:id` — see §14) |

---

## 4. Authentication

### 4.1 Token model

Two JWTs are issued on register/login/refresh:

| Token | Cookie name | Lifetime (default) | Contents | Storage |
|---|---|---|---|---|
| Access | `access_token` | 15 min (`JWT_ACCESS_EXPIRES_IN`) | `{ sub (userId), email, role, tokenType: "access" }` | HttpOnly cookie **or** `Authorization: Bearer` header |
| Refresh | `refresh_token` | 30 days (`JWT_REFRESH_EXPIRES_IN`) | `{ sub, email, role, tokenType: "refresh", jti }` | HttpOnly cookie only |

Cookie attributes: `HttpOnly`, `Secure` (in production), `SameSite=Lax`, `Path=/`. A third cookie, `csrf_token`, is **not** HttpOnly so JS can read it (see §6).

Refresh tokens are stored server-side as SHA-256 hashes, **rotated on every use**, and reuse of an already-rotated token revokes the entire token family (forces re-login everywhere).

Token types are enforced: the access-token strategy rejects any JWT whose `tokenType` isn't `"access"` with `401 Invalid token type` — a refresh token can never be used as an access credential.

### 4.2 How the frontend authenticates

**Browser flow (primary):**

1. `POST /auth/login` (or `/auth/register`). The response sets `access_token`, `refresh_token`, `csrf_token` cookies automatically.
2. Send every request with `credentials: 'include'`.
3. For mutating requests (`POST/PATCH/DELETE`) while cookie-authenticated, add header `X-CSRF-Token: <value of csrf_token cookie>` (§6).
4. When the access token expires (~15 min), calls start returning `401`. Call `POST /auth/refresh` — it rotates both cookies and returns the fresh user. Then retry the original request.
5. `POST /auth/logout` clears cookies and revokes the refresh token.

**Bearer flow (non-browser clients):** send `Authorization: Bearer <accessToken>`. Requests authenticated via the Authorization header are **exempt from CSRF checks**. Note the access token is not readable by JS (HttpOnly), so this flow suits server-to-server clients that obtained a token out-of-band.

### 4.3 Account states affecting login

- Unverified email does **not** block login (verification is enforced separately via email links).
- Banned user → `403` `Account is banned`.
- Deactivated user → `403` `Account is deactivated`.

### 4.4 Email flows

- **Verification:** after register, an email is sent containing `${FRONTEND_URL}/verify-email?token=<jwt>`. The token is valid 24 h. `POST /auth/verify-email { token }` marks the account verified.
- **Password reset:** `POST /auth/forgot-password { email }` always returns `204` (no account enumeration). If the account exists, an email contains `${FRONTEND_URL}/reset-password?token=<jwt>` (valid 15 min). `POST /auth/reset-password { token, newPassword }` sets the new password and revokes all sessions.
- **Change password:** requires the current password; revokes all sessions and sends a confirmation email.

---

## 5. Authorization: Roles & Guards

### 5.1 Role hierarchy

```
USER (0) < AUTHOR (1) < EDITOR (2) < ADMIN (3) < SUPER_ADMIN (4)
```

Two decorator styles are used on endpoints:

- `@MinRole(EDITOR)` — your role must be **at least** EDITOR (hierarchy applies).
- `@Roles('ADMIN', 'SUPER_ADMIN')` — your role must be **exactly** one of the listed values.

If both appear, `@Roles` wins (exact match takes precedence over the hierarchy).

### 5.2 Global protection model

- **Every route requires authentication by default** (global JWT guard). Public routes are explicitly marked and listed as such below.
- Additional guards layered per route:
  - **RolesGuard** — role checks above.
  - **CsrfGuard** — CSRF double-submit (§6).
  - **OwnershipGuard** — the record's author/uploader must equal the authenticated user (no role bypass).
  - **OwnerOrRolesGuard** — owner OR one of the exact roles listed on the route (editors can moderate others' content). A non-existent (or already-deleted) resource yields `404` with the generic message `Resource not found`.
- Route ordering note: fixed path segments are matched before `:id` params (e.g. `/users/me` before `/users/:id`, `/comments/moderation-queue` before `/comments/:id`).

### 5.3 Who can do what (summary matrix)

| Action | USER | AUTHOR | EDITOR | ADMIN | SUPER_ADMIN |
|---|---|---|---|---|---|
| Read public content, comment, bookmark, get notifications | ✅ | ✅ | ✅ | ✅ | ✅ |
| Create articles / tags / upload media | ❌ | ✅ | ✅ | ✅ | ✅ |
| Edit/delete own article, submit for review | owner | owner | owner | owner | owner |
| Publish / reject / archive articles, moderate comments, manage categories, delete tags/media of others | ❌ | ❌ | ✅ | ✅ | ✅ |
| List users, view any profile, assign roles ≤ EDITOR, ban users | ❌ | ❌ | ❌ | ✅ | ✅ |
| Assign ADMIN/SUPER_ADMIN roles, ban SUPER_ADMINs, delete users | ❌ | ❌ | ❌ | ❌ | ✅ |
| View audit log | ❌ | ❌ | ❌ | ❌ | ✅ |

---

## 6. CSRF Protection

Applies to **cookie-authenticated mutating requests** (`POST`, `PATCH`, `DELETE`):

- The server compares the `csrf_token` cookie against the `X-CSRF-Token` request header (timing-safe compare).
- Missing or mismatched → `403` with `message: "CSRF token mismatch"`.
- Exempt:
  - Safe methods (`GET`, `HEAD`, `OPTIONS`);
  - Requests using the `Authorization: Bearer` header;
  - Public auth mutations (`register`, `login`, `refresh`, `verify-email`, `forgot-password`, `reset-password`) which don't run the CSRF guard at all.

**Frontend recipe:** after login, read `csrf_token` from `document.cookie` and attach `X-CSRF-Token` to every non-GET request. Refresh the header value whenever cookies rotate (login/register/refresh).

---

## 7. Rate Limiting

Global default: **100 requests per 60 s per IP** (Redis-backed, shared across instances). Stricter per-route limits:

| Route group | Limit |
|---|---|
| `POST /auth/register` | 5 / minute |
| `POST /auth/login` | 10 / minute |
| `POST /auth/refresh` | 20 / minute |
| `POST /auth/forgot-password` | 3 / minute |
| `POST /media/upload` | 10 / minute |
| `POST /articles/:articleId/comments` | 5 / minute |

Exceeding any limit returns `429` (envelope in §3.2). Treat `429` as retryable after ~60 s.

---

## 8. Localization (AR/EN)

All content entities (articles, categories, tags) store per-locale translations.

**Locale resolution order** (applies wherever a `locale` query param is documented):

1. Explicit `?locale=` — accepts `ar`, `en`, or the special value `all` (case-insensitive).
   - Any other explicit value → `400` `` Invalid locale 'xx'. Expected one of: AR, EN ``.
2. `Accept-Language` header (first supported match).
3. Server default (`DEFAULT_LOCALE` env, fallback `ar`).

**Behavior:**

- Default mode returns a **flattened view**: translation fields sit directly on the object, plus `isFallbackLocale: boolean` — `true` means the requested locale had no translation and the fallback locale's text was returned instead.
- `?locale=all` (admin surfaces) returns the raw `translations[]` array plus `isComplete` flags instead of flattening. ⚠️ The **public** article list/detail routes also accept `?locale=all` and return those admin views to anyone (see §14).
- Slugs are locale-independent and stable across languages.

---

## 9. Pagination, Filtering, Sorting, Search

Two pagination envelope styles coexist:

**Style A — `{ data, meta }`** (articles, comments, bookmarks, notifications):

```json
{
  "data": [ ... ],
  "meta": { "page": 1, "limit": 20, "total": 143, "totalPages": 8 }
}
```

Notifications' `meta` additionally includes `unreadCount`.

**Style B — flat fields** (categories, tags, users):

```json
{
  "items": [ ... ],
  "total": 57,
  "page": 1,
  "limit": 20,
  "totalPages": 3
}
```

Common query params:

| Param | Type | Default | Constraints |
|---|---|---|---|
| `page` | int ≥ 1 | 1 | |
| `limit` | int 1–100 | 20 | dashboard audit-log caps at 50; top-articles caps at 50 |
| `search` | string | — | case-insensitive; articles use full-text search (Postgres tsvector, websearch syntax) scoped to the requested locale(s); tags/users/categories use simple `contains` |
| `locale` | `ar` \| `en` \| `all` | resolved (§8) | |

Sorting (articles list): `sort=newest` (default, by `publishedAt` desc), `oldest`, `mostViewed`.

---

## 10. Endpoint Reference

Legend: 🔓 public · 🔒 authenticated · 🛡️ CSRF header required (cookie-auth mutations) · ⏱️ extra rate limit

### 10.1 Root & Health

#### `GET /` 🔓
Liveness placeholder. Returns `{ success: true, data: "Hello World!", timestamp }`.

#### `GET /health` 🔓
Database health probe (runs `SELECT 1`).
- `200` → `data: { "status": "ok" }`
- `503` → `data: { "status": "error" }` (message surfaces generically — see §14)

---

### 10.2 Auth — `/auth`

All responses that establish a session set/clear the three cookies (§4.1). User payloads are the **SafeUser** shape (§11.1).

#### `POST /auth/register` 🔓 ⏱️ 5/min
Create account. Body:

| Field | Rules |
|---|---|
| `name` | required string (Swagger documents max 100; not strictly enforced server-side) |
| `email` | required, valid email |
| `password` | required, min 8 chars |

- `201` → `data: { user: SafeUser }`; sets cookies; sends verification email.
- `409` → `Email already registered`
- `400` → validation errors

#### `POST /auth/login` 🔓 ⏱️ 10/min
Body: `{ email, password }` (password min 8 chars even for login).
- `200` → `data: { user: SafeUser }`; sets cookies.
- `401` → `Invalid email or password`
- `403` → `Account is banned` / `Account is deactivated`

#### `POST /auth/refresh` 🔓 ⏱️ 20/min
Requires the `refresh_token` cookie (no body). Rotates both tokens.
- `200` → `data: { user: SafeUser }`; new cookies set.
- `401` → `Missing refresh token` / `Invalid refresh token` / `Refresh token expired` / `Refresh token reuse detected — please log in again`

#### `POST /auth/logout` 🔒 🛡️
Revokes the presented refresh token, clears all three cookies. `204`, idempotent.

#### `POST /auth/logout-all` 🔒 🛡️
Revokes **all** of the user's refresh tokens (all devices). `204`.

#### `GET /auth/me` 🔒
Current user. `200` → `data: SafeUser`. `401` if the account was deleted since the token was issued.

#### `PATCH /auth/change-password` 🔒 🛡️
Body: `{ currentPassword, newPassword }` (both min 8 chars).
- `204`; revokes all sessions (user must log back in everywhere); confirmation email sent.
- `401` → `Current password is incorrect`

#### `POST /auth/verify-email` 🔓
Body: `{ token }` (JWT from the email link).
- `204` (idempotent — re-verifying an already-verified email also returns `204`)
- `401` → `Invalid verification token` (user/email mismatch) or `Invalid or expired token` (bad/expired/wrong-type JWT)

#### `POST /auth/forgot-password` 🔓 ⏱️ 3/min
Body: `{ email }`. Always `204` regardless of whether the account exists.

#### `POST /auth/reset-password` 🔓
Body: `{ token, newPassword }` (min 8 chars).
- `204`; revokes all sessions.
- `401` → `Invalid or expired reset token` (user/email mismatch) or `Invalid or expired token` (bad/expired/wrong-type JWT)

---

### 10.3 Users — `/users`

#### `GET /users/me` 🔒
Own profile. `200` → `data: SafeUser`. `401` → `User not found` (e.g. account deleted).

#### `PATCH /users/me` 🔒 🛡️
Update own profile. Body (all optional; only present fields are touched):

| Field | Rules |
|---|---|
| `name` | 1–100 chars |
| `bio` | ≤ 500 chars, nullable (send `null` to clear, omit to leave unchanged) |
| `avatarUrl` | valid URL ≤ 2048 chars, nullable |

`200` → `data: SafeUser`. ⚠️ The response (and `GET /users/me`) **omits `bio`** — you can write it but never read it back through these endpoints (only admins see it via `GET /users/:id`). See §14.

#### `GET /users` 🔒 `@MinRole(ADMIN)`
Paginated user list. Query: `page`, `limit` (≤100), `search` (name/email contains, ≤100), `role` (enum filter).
`200` → Style-B envelope of **AdminUserListItem** (§11.2). Deleted users are excluded.

#### `GET /users/:id` 🔒 `@MinRole(ADMIN)`
Full profile incl. bio, ban/active state, timestamps. `404` → `User not found` (also for deleted users).

#### `PATCH /users/:id/role` 🔒 `@MinRole(ADMIN)` 🛡️
Body: `{ role }` (enum). Rules:
- Cannot change your own role → `403 You cannot change your own role`
- ADMIN may only assign roles **below** ADMIN (i.e. `USER/AUTHOR/EDITOR`); SUPER_ADMIN may assign anything → otherwise `403 Insufficient privileges to assign this role`
- Same-role assignment is a no-op success (no audit entry, no session revocation).

Success `200` → updated AdminUserDetail. Writes audit entry (`action: user_role_changed`, `entityType: 'user'`, `metadata: { from, to }`) and **revokes the target's sessions**.

#### `PATCH /users/:id/ban` 🔒 `@MinRole(ADMIN)` 🛡️
Body: `{ isBanned: boolean }`.
- Cannot ban yourself; ADMIN cannot ban a SUPER_ADMIN (`403 Only a super admin can ban a super admin`).
- Idempotent. Banning revokes the target's sessions. Audit entries `user_banned` / `user_unbanned`.
`200` → updated AdminUserDetail.

#### `DELETE /users/:id` 🔒 `@MinRole(SUPER_ADMIN)` 🛡️
Anonymizes PII (name → `Deleted User`, email → `deleted_<id>@anon.invalid`, password hash randomized, bio/avatar cleared, `isActive: false`, `isBanned: true`) and soft-deletes. Frees the email for re-registration. `204`. Cannot delete yourself (`403 You cannot delete your own account`). Audit entry `user_deleted`.

---

### 10.4 Categories — `/categories`

Category views flatten the requested locale's translation (§8). Hierarchy: `parentId` (children are detached, not deleted, when a parent is removed).

#### `GET /categories` 🔓
Query: `page`, `limit` (≤100), `locale`. Ordered by `order` asc then creation.
`200` → Style-B envelope of **CategoryView** (§11.4). Note: items do **not** include nested children — use `parentId` to build trees client-side.

#### `GET /categories/:slug` 🔓
By slug. `200` → CategoryView + `articleCount`. ⚠️ `articleCount` is a raw Prisma relation count — it includes **drafts, rejected and soft-deleted articles**, not just published ones. `404` → `Category not found`.

#### `POST /categories` 🔒 `@MinRole(EDITOR)` 🛡️
Body:

```json
{
  "slug": "optional-but-IGNORED-on-create",
  "parentId": "optional parent cuid",
  "order": 0,
  "translations": [
    { "locale": "EN", "name": "Tourism", "description": "optional, ≤500" },
    { "locale": "AR", "name": "سياحة", "description": "اختياري" }
  ]
}
```

- `translations`: 1+ items, unique locales; `name` 1–100 chars; `description` ≤ 500 optional; `order` int 0–100000 (default 0).
- ⚠️ The service **always auto-generates the slug** from the EN name (else first translation) with Arabic transliteration and `-2`, `-3` suffixes on collision — a `slug` field in the create body is accepted by validation but **ignored** (only PATCH can set/change slugs).
- `201` → CategoryAdminView (`?locale=all`-style: full `translations[]` + `isComplete`).
- `404` → `Parent category not found` when `parentId` doesn't exist.

#### `PATCH /categories/:id` 🔒 `@MinRole(EDITOR)` 🛡️
Partial update. `translations` entries upsert per locale; `parentId: null` detaches from parent. Errors:
- `404 Category not found` / `404 Parent category not found`
- `409 Slug '<slug>' is already in use` (slug change to an existing slug)
- `400 A category cannot be its own parent`
- `400 name is required when adding a new XX translation` (adding a locale with no `name`)
- Success `200` → CategoryAdminView.

#### `DELETE /categories/:id` 🔒 `@MinRole(ADMIN)` 🛡️
⚠️ **Hard delete** (not soft): the row and its translations are physically removed; child categories' `parentId` becomes null via DB cascade; articles keep working via their FK SetNull. `204`. Audit entry `category.deleted`.

---

### 10.5 Tags — `/tags`

#### `GET /tags` 🔓
Query: `page`, `limit` (≤100), `search` (matches tag names across locales), `locale`.
`200` → Style-B envelope of **TagView** `{ id, slug, name, isFallbackLocale }`.

#### `POST /tags` 🔒 `@MinRole(AUTHOR)` 🛡️
Body: `{ translations: [{ locale, name(1–100) }] }` (1+, unique locales).
Create-if-not-exists: if a tag with the derived slug already exists it is returned **untouched** — still with HTTP `201` even though nothing was created. `201` → TagAdminView (`translations[]` + `isComplete`).

#### `DELETE /tags/:id` 🔒 `@MinRole(EDITOR)` 🛡️
Hard delete (translations + article joins cascade). `204`. `404` → `Tag not found`.

---

### 10.6 Articles — `/articles`

Article views come in two flavors (§8, exact shapes in §11.6):
- **Flat view** (default): translation fields inline + `isFallbackLocale`.
- **Admin view** (`?locale=all`): `translations[]` + `isComplete` + raw ID fields (`authorId`, `categoryId`, `coverImageId`, `tagIds`). There is no reviewer/rejection metadata.

Workflow transitions (invalid jumps → `409 Cannot <action> an article in <STATUS> status`):

```
DRAFT ──submit──▶ PENDING_REVIEW ──publish──▶ PUBLISHED ──archive──▶ ARCHIVED
  ▲                    │                ▲            (SCHEDULED → PUBLISHED too)
  │                    └─reject─▶ REJECTED ──(edit)──▶ DRAFT
```

⚠️ Two edges exist in the server-side state machine (`PENDING_REVIEW → DRAFT` "withdraw" and `REJECTED → DRAFT` "revise") but **no HTTP endpoint performs them** — `status` is never client-settable, so a rejected article is effectively stuck until an editor intervenes via other means (§14).

#### `GET /articles` 🔓
Public feed of **PUBLISHED** articles only. Query: `page`, `limit` (≤100), `categoryId`, `tagId`, `search` (full-text within requested locale(s)), `sort` = `newest`(default)|`oldest`|`mostViewed`, `locale`.
`200` → Style-A envelope of ArticleFlatView (§11.6). Note `?locale=all` is accepted here and returns the admin view publicly (§14).

#### `GET /articles/mine` 🔒 `@MinRole(AUTHOR)`
The authenticated author's articles, **any status**, newest first. Supports `page`/`limit`/`locale`; `search` is accepted but ignored (§14).
`200` → Style-A envelope of ArticleAdminView.

#### `GET /articles/:slug` 🔓
Public detail by slug (PUBLISHED only). Each call increments the view counter (fire-and-forget). Also accepts `?locale=all` → admin view with every translation's content.
`200` → ArticleDetailView = ArticleFlatView + `content` (sanitized HTML) + `readingTimeMinutes`.
`404` → `Article not found`.

#### `POST /articles` 🔒 `@MinRole(AUTHOR)` 🛡️
Creates an article in **DRAFT**; returns HTTP **201**. Body:

```json
{
  "categoryId": "optional cuid",
  "coverImageId": "optional media cuid",
  "tagIds": ["max 10 cuids"],
  "isFeatured": false,
  "translations": [
    {
      "locale": "AR",
      "title": "1–200 chars",
      "excerpt": "optional ≤500",
      "content": "rich HTML, required",
      "readingTimeMinutes": 4
    }
  ]
}
```

- `status` is **not** client-settable. Slug auto-generated server-side (from the EN title, else the first translation's title; empty titles fall back to base `article`). `content` HTML is sanitized server-side (allow-list; scripts/event handlers/iframes stripped).
- `201` → ArticleAdminView.
- `400` → `One or more tagIds do not exist` / `categoryId or coverImageId does not reference an existing record`.

#### `PATCH /articles/:id` 🔒 owner OR `@Roles(EDITOR+)` 🛡️
Partial update (same fields as create, all optional). Translation entries are upserted per locale; `tagIds` replaces the full set. Sanitization re-applied. `200` → ArticleAdminView. `404` → `Article not found`.

#### `DELETE /articles/:id` 🔒 owner OR `@Roles(EDITOR+)` 🛡️
⚠️ **Not implemented** — always responds `501` (§14). Do not rely on it.

#### Workflow endpoints (all 🔒 🛡️, `409` on invalid transition)

| Endpoint | Who | From → To | Notes |
|---|---|---|---|
| `PATCH /articles/:id/submit` | owner only (no editor bypass) | DRAFT → PENDING_REVIEW | |
| `PATCH /articles/:id/publish` | `@MinRole(EDITOR)` | PENDING_REVIEW or SCHEDULED → PUBLISHED | Sets `publishedAt` on first publish; emits the `article.published` event → notifies the author (§12) |
| `PATCH /articles/:id/reject` | `@MinRole(EDITOR)` | PENDING_REVIEW → REJECTED | Body `{ reason: string 1–500 }` **required** but not persisted (§14) |
| `PATCH /articles/:id/archive` | `@MinRole(EDITOR)` | PUBLISHED or SCHEDULED → ARCHIVED | |

All return HTTP **200** with the updated ArticleAdminView. Invalid transitions return `409 Cannot <submit|publish|reject|archive> an article in <STATUS> status`. Publishing, rejecting and archiving write audit entries (`article.published`, `article.rejected`, `article.archived`).

---

### 10.7 Comments

Comments live under two path prefixes: thread access via `/articles/:articleId/comments`, moderation via `/comments/...`.

#### `GET /articles/:articleId/comments` 🔓
Threaded tree of **APPROVED** comments for the article. ⚠️ Returns a **bare array** (not paginated — no `meta`). Roots newest-first; replies oldest-first within each parent. Soft-deleted parents with live replies render as `[deleted]` placeholders; deleted branches with no live descendants are pruned.
`200` → `data: CommentNode[]` (§11.7). Invalid id format → `400`.

#### `POST /articles/:articleId/comments` 🔒 `@MinRole(USER)` 🛡️ ⏱️ 5/min
Body: `{ content: string 1–2000 (plain text), parentId?: comment cuid }`. Returns HTTP **201**.
- Content is sanitized aggressively (inline formatting only; links forced `rel="noopener noreferrer"`; `javascript:`/`data:` URLs rejected). Empty-after-sanitize → `400 Comment content cannot be empty`.
- Article must be published → else `404 Article not found or not published`.
- Parent must exist, be live, and belong to the same article → else `400 Parent comment not found or belongs to a different article`.
- **Auto-approval:** comments by EDITOR+ are created APPROVED immediately (and emit events right away); everyone else lands in PENDING moderation.
- Response: CommentView (**no** `replies` field on single-comment responses).

#### `PATCH /comments/:id` 🔒 owner (OwnershipGuard) 🛡️
Edit own comment. Body: `{ content: string 1–2000 }`.
- PENDING comment → stays PENDING.
- APPROVED comment → editable only within **15 minutes of creation** (`createdAt`, not approval time); editing resets it to PENDING (re-moderation).
- APPROVED older than 15 min after creation → `409 Cannot edit an approved comment after the edit window (15 minutes). Delete and repost instead.`
- REJECTED/SPAM → `403 Cannot edit a rejected or spam comment. Delete and repost instead.`

#### `DELETE /comments/:id` 🔒 owner OR `@Roles(EDITOR+)` 🛡️
Soft delete (`deletedAt` set; content preserved in DB). `204`; `404 Comment not found` for missing/already-deleted. ⚠️ The audit entry `comment.moderator_deleted` is written for **every** deletion through this route — including an author deleting their own comment.

#### `GET /comments/moderation-queue` 🔒 `@MinRole(EDITOR)`
PENDING comments, oldest first, paginated. Items include `article: { id, slug, title }` and moderation metadata.
`200` → Style-A envelope.

#### `PATCH /comments/:id/approve` 🔒 `@MinRole(EDITOR)` 🛡️
PENDING → APPROVED (records `moderatedById`/`moderatedAt`; emits events §12). `200` → CommentView. `409 Cannot approve a comment in X status`.

#### `PATCH /comments/:id/reject` 🔒 `@MinRole(EDITOR)` 🛡️
Body: `{ reason?: string ≤500, markAsSpam?: boolean (default false) }`.
PENDING → REJECTED (or SPAM when `markAsSpam`). ⚠️ `reason` is validated but **not persisted**. `200` → CommentView. `409 Cannot reject a comment in X status`. Audit entry `comment.rejected`.

---

### 10.8 Bookmarks — `/bookmarks`

#### `POST /bookmarks` 🔒 🛡️
Body: `{ articleId: string }` (loose cuid check `/^c[a-z0-9]{20,}$/`).
`201` → BookmarkView (§11.8). `409` → `Already bookmarked`.

#### `GET /bookmarks` 🔒
Own bookmarks, newest first. Query: `page`, `limit`.
`200` → Style-A envelope of BookmarkView. ⚠️ `article.title` is the article's **first stored translation** (creation order), not resolved to your request locale.

#### `DELETE /bookmarks/:id` 🔒 owner 🛡️
Removes the bookmark (hard delete). Returns **`200`** (not 204) with an empty-data success envelope. `404 Bookmark not found` for missing **or** not-owned bookmarks.

---

### 10.9 Notifications — `/notifications`

Notification types: `COMMENT_REPLY`, `ARTICLE_PUBLISHED`, `COMMENT_MODERATED`, `ARTICLE_APPROVED`, `SYSTEM` (last two currently never emitted — §12).

#### `GET /notifications` 🔒
Own notifications, **unread first** then newest. Query: `page`, `limit`, `type` (enum), `isRead` (`true`/`false`).
`200` → Style-A envelope whose `meta` includes `unreadCount`. Items are NotificationView (§11.9).

#### `GET /notifications/unread-count` 🔒
`200` → `data: { count: number }`.

#### `PATCH /notifications/read-all` 🔒 🛡️
Marks everything read. `200` → `data: { count: <number marked> }`.

#### `PATCH /notifications/:id/read` 🔒 owner 🛡️
Marks one notification read. `200` → NotificationView. `404` → `Notification not found`.

---

### 10.10 Media — `/media`

Upload pipeline: magic-byte sniffing (JPEG/PNG/WebP only) → sharp re-encode to **WebP** quality 85, max width 2000 px, metadata/EXIF stripped → stored (local disk or S3/R2) → DB row. Max upload size **5 MB** (larger → `413 File too large`).

#### `POST /media/upload` 🔒 `@Roles(AUTHOR, EDITOR, ADMIN, SUPER_ADMIN)` 🛡️ ⏱️ 10/min
`multipart/form-data`:
- field **`file`** (required binary);
- query param `alt` (optional alt text).

`201` → MediaResponseDto (§11.10). Reported `width`/`height` are the original dimensions, before resizing.
Errors: `415 Unsupported file type: <mime>`; `413 File too large`; malformed multipart → `400`.

#### `GET /media` 🔓
Public media library. Query: `page`, `limit` (parsed leniently — see §14).
`200` → Style-A envelope of MediaResponseDto.

#### `GET /media/:id` 🔓
Single media record. `404` → `Media not found`.

#### `DELETE /media/:id` 🔒 uploader OR `@Roles(EDITOR+)` 🛡️
Deletes the DB row and the stored file. `204`. Audited (`media.deleted`).

---

### 10.11 Dashboard — `/dashboard`

Aggregated analytics for the admin/editor dashboards. All routes are GET (CSRF guard is attached at controller level but safe methods are exempt).

#### `GET /dashboard/overview` 🔒 `@Roles(EDITOR, ADMIN, SUPER_ADMIN)`
Exact shape:

```json
{
  "articlesByStatus": [{ "status": "PUBLISHED", "_count": 42 }],
  "pendingComments": 7,
  "totalUsers": 310
}
```

`articlesByStatus` groups non-deleted articles by status; `pendingComments` counts live PENDING comments; `totalUsers` counts non-deleted accounts.

#### `GET /dashboard/articles/top` 🔒 `@Roles(EDITOR, ADMIN, SUPER_ADMIN)`
Top published articles by views or bookmarks. Query: `limit` (1–50, default 10), `sortBy` = `views`(default)|`bookmarks`, `range` = `week`|`month`|`all` (**default `all`**), plus the standard `locale` param (`all` resolves titles to EN).
⚠️ Titles have **no locale fallback** — an article without a translation in the requested locale gets `title: null`.
`200` → bare array of `{ id, slug, viewCount, bookmarkCount, title }`.

#### `GET /dashboard/users/stats` 🔒 `@Roles(ADMIN, SUPER_ADMIN)`
Query: `range` = `week`(7 days)|`month`(**30 days**, not calendar month)|`year`(365 days), default `month`.

```json
{
  "registrations": [{ "day": "2026-08-01T00:00:00.000Z", "count": 4 }],
  "activeAuthors": 12
}
```

`registrations` is per-day user creation counts within the window; `activeAuthors` counts active users with role ≥ AUTHOR.

#### `GET /dashboard/audit-log` 🔒 `@Roles(SUPER_ADMIN)`
Append-only admin activity trail. Query: `page` (default 1), `limit` (≤50, default 20), `entityType`, `actorId`, `from`/`to` (ISO dates).
`200` → **bare array** of AuditLogEntry (§11.11) — no pagination meta (§14). Newest first. Each entry embeds `actor: { id, name, email, role } | null`; `actorId`/`actor` are null for system actions or when the actor was deleted.

Audit actions recorded: `article.published`, `article.rejected`, `article.archived`, `category.deleted`, `comment.moderator_deleted`, `comment.approved`, `comment.rejected`, `media.deleted`, `user_role_changed`, `user_banned`, `user_unbanned`, `user_deleted`. (`article.deleted` is decorated but never actually recorded — see §14.)

---

## 11. Data Models (Response Shapes)

All shapes are what actually appears inside the `data` field of the success envelope. Timestamps are ISO strings; enums are uppercase strings.

### 11.1 SafeUser (auth + own-profile responses)

Returned by `register`, `login`, `refresh`, `GET /auth/me`, `GET /users/me`, `PATCH /users/me` — **exactly these five fields**:

```json
{
  "id": "c…", "name": "Sara", "email": "sara@example.com",
  "role": "AUTHOR", "avatarUrl": "string | null"
}
```

No `bio`, no timestamps. (Quirk: you can *write* `bio` via `PATCH /users/me` but only admins can read it back.)

### 11.2 Admin user views (GET /users, GET /users/:id)

List item = SafeUser fields **plus** `isActive: boolean`, `isBanned: boolean`, `createdAt: ISO`.
Detail (`GET /users/:id`) additionally includes `bio`, `emailVerifiedAt`, `updatedAt`. Role/ban mutations return the detail shape.

### 11.3 Enums

| Enum | Values |
|---|---|
| `Locale` | `AR`, `EN` |
| `Role` | `USER`, `AUTHOR`, `EDITOR`, `ADMIN`, `SUPER_ADMIN` |
| `ArticleStatus` | `DRAFT`, `PENDING_REVIEW`, `PUBLISHED`, `SCHEDULED`, `ARCHIVED`, `REJECTED` |
| `CommentStatus` | `PENDING`, `APPROVED`, `REJECTED`, `SPAM` |
| `NotificationType` | `COMMENT_REPLY`, `ARTICLE_PUBLISHED`, `COMMENT_MODERATED`, `ARTICLE_APPROVED`, `SYSTEM` |

### 11.4 CategoryView

Flat (default):

```json
{
  "id": "c…", "slug": "tourism", "parentId": "c… | null", "order": 0,
  "name": "Tourism",
  "description": "… | null",
  "isFallbackLocale": false
}
```

No timestamps in the view. Admin view (`?locale=all`, and the shape returned by create/update): `translations: [{ locale, name, description }]` + `isComplete`. Detail adds `articleCount: number`.

### 11.5 TagView

Flat: `{ "id": "c…", "slug": "beaches", "name": "Beaches", "isFallbackLocale": false }`.
Admin view (create/update/`?locale=all`): `{ id, slug, translations: [{ locale, name }], isComplete }`.

### 11.6 Article views

**ArticleFlatView** — public list items and the base of the public detail. The cover media is **resolved** to a `{ id, url, alt }` object (no client-side follow-up lookup needed); category and tags remain ID-only:

```json
{
  "id": "c…", "slug": "my-article", "status": "PUBLISHED",
  "author": { "id": "c…", "name": "…" },
  "categoryId": "c… | null",
  "cover": { "id": "c…", "url": "https://cdn.r2.dev/…", "alt": "… | null" } | null,
  "title": "… | null",
  "excerpt": "… | null",
  "publishedAt": "ISO | null",
  "scheduledAt": "ISO | null",
  "viewCount": 123,
  "isFallbackLocale": false
}
```

**ArticleDetailView** = ArticleFlatView + `content` (sanitized HTML, `string | null`) + `readingTimeMinutes` (`number | null`) — `cover` is carried through from the flat shape, so public article pages can render the cover hero with zero extra requests.

**ArticleAdminView** (`?locale=all`, and everything returned by create/update/workflow mutations):

```json
{
  "id": "c…", "slug": "my-article", "status": "DRAFT",
  "authorId": "c…",
  "categoryId": "c… | null",
  "coverImageId": "c… | null",
  "cover": { "id": "c…", "url": "https://cdn.r2.dev/…", "alt": "… | null" } | null,
  "translations": [
    { "locale": "AR", "title": "…", "excerpt": "… | null", "content": "HTML", "readingTimeMinutes": 4 }
  ],
  "tagIds": ["c…"],
  "isComplete": false,
  "publishedAt": "ISO | null",
  "scheduledAt": "ISO | null",
  "isFeatured": false
}
```

`coverImageId` is kept for backward compatibility; prefer `cover` for anything that needs a displayable URL. When no cover is attached (or the referenced media was deleted and `SetNull` cascaded), `cover` is `null`. There is no reviewer/rejection-reason metadata anywhere in these views.

### 11.7 CommentView / CommentNode

```json
{
  "id": "c…", "content": "…", "status": "APPROVED",
  "author": { "id": "c…", "name": "…", "avatarUrl": "… | null" },
  "articleId": "c…",
  "parentId": "c… | null",
  "createdAt": "ISO", "updatedAt": "ISO", "deletedAt": "ISO | null"
}
```

- Only the thread endpoint `GET /articles/:articleId/comments` adds `replies: CommentNode[]`; single-comment responses (create/update/approve/reject) omit it.
- Deleted-but-retained comments render as `content: "[deleted]"`, `author: { id: "", name: "[deleted]", avatarUrl: null }`.
- Moderation-queue items additionally carry `moderatedById`, `moderatedAt` and `article: { id, slug, title }`.

### 11.8 BookmarkView

```json
{
  "id": "c…", "articleId": "c…", "createdAt": "ISO",
  "article": { "id": "c…", "slug": "…", "title": "…" }
}
```

### 11.9 NotificationView

```json
{
  "id": "c…", "type": "COMMENT_REPLY", "isRead": false,
  "payload": { "commentId": "c…", "parentCommentId": "c…", "articleId": "c…" },
  "createdAt": "ISO"
}
```

Payload keys per type are listed in §12.

### 11.10 MediaResponseDto

```json
{
  "id": "c…", "url": "https://…/uploads/x.webp",
  "mimetype": "image/webp", "size": 48213,
  "width": 1600, "height": 900,
  "alt": "string | undefined",
  "uploadedByName": "Sara", "createdAt": "ISO"
}
```

Note the field is spelled `mimetype` (not `mimeType`). `width`/`height` are the **original** image dimensions read before the WebP re-encode/resize.

### 11.11 AuditLogEntry

```json
{
  "id": "c…", "actorId": "c… | null", "action": "article.published",
  "entityType": "Article", "entityId": "c…",
  "metadata": { }, "ip": "1.2.3.4 | null", "createdAt": "ISO",
  "actor": { "id": "c…", "name": "…", "email": "…", "role": "…" } | null
}
```

`entityType` casing varies by module: `Article`, `Category`, `Comment`, `Media`, but lowercase `user` for user actions. `metadata` carries `{ from, to }` only on `user_role_changed`.

---

## 12. Notifications & Domain Events

Server-side events create notifications automatically. The frontend never posts notifications. Events fire both from the moderation path (`approve`) **and** immediately at creation when a comment is auto-approved (EDITOR+ authors).

| Event | Trigger | Notification created |
|---|---|---|
| `article.published` | Editor publishes an article (from PENDING_REVIEW or SCHEDULED) | `ARTICLE_PUBLISHED` → the article's author. Payload: `{ articleId, slug }` |
| `comment.approved` | Editor approves a comment, or an EDITOR+ posts a comment | `COMMENT_MODERATED` → the **article's** author (skipped if the commenter *is* the author). Payload: `{ commentId, articleId, action: "approved" }` |
| `comment.reply` | A reply is approved, or an EDITOR+ posts a reply | `COMMENT_REPLY` → the **parent comment's** author (skipped on self-reply or missing parent author). Payload: `{ commentId, parentCommentId, articleId }` |

Enum values `ARTICLE_APPROVED` and `SYSTEM` exist but are never emitted today. Notification delivery failures are logged and never break the triggering request.

---

## 13. Environment Variables

Names only (values are secrets — never commit or expose them):

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development` / `production` / `test` (drives cookie Secure flag, logging verbosity, Swagger visibility) |
| `PORT` | Listen port (default 3000) |
| `DATABASE_URL` | Pooled Postgres connection string (Supabase) — required |
| `DIRECT_URL` | Direct connection for CLI migrations — required |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Signing secrets — required |
| `JWT_EMAIL_VERIFY_SECRET` / `JWT_PASSWORD_RESET_SECRET` | One-time flow secrets — required |
| `JWT_ACCESS_EXPIRES_IN` | Default `15m` |
| `JWT_REFRESH_EXPIRES_IN` | Default `30d` |
| `CORS_ORIGIN` | Comma-separated allow-list (default `http://localhost:3000`) |
| `DEFAULT_LOCALE` | Fallback locale (default `ar`) |
| `REDIS_URL` | Rate-limit store — required |
| `STORAGE_PROVIDER` | `local` (default) or `s3` |
| `STORAGE_PUBLIC_BASE_URL` | Public base URL for local uploads |
| `STORAGE_LOCAL_DIR` | Local upload dir (default `uploads`) |
| `S3_ENDPOINT` / `S3_BUCKET` / `S3_REGION` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_PUBLIC_URL` | S3/R2 storage (path-style for non-AWS endpoints) |
| `RESEND_API_KEY` / `MAIL_FROM` | Transactional email (default from `onboarding@resend.dev`) |
| `FRONTEND_URL` | Base for email action links (`/verify-email?token=…`, `/reset-password?token=…`) |

Missing required variables fail fast at boot.

---

## 14. Known Quirks & Inconsistencies

Things a frontend team should know because the code and the Swagger annotations disagree, or behavior is surprising. Every item below was verified against source:

1. **`DELETE /articles/:id` is not implemented** — the route exists but the service throws `NotImplementedException`, producing HTTP **501** with `message: "ArticlesService.remove"`. No audit entry is written (the audit interceptor only fires on success). Don't wire a delete button to it yet.
2. **Register error code:** Swagger declares `401 Email already registered`, but the server actually returns **409 Conflict** with that message.
3. **Rejection reasons vanish:** `PATCH /articles/:id/reject` and comment reject both accept/require a `reason` but **never persist it** anywhere.
4. **Two list endpoints return bare arrays** inside `data` with no pagination envelope: `GET /dashboard/audit-log` and `GET /articles/:articleId/comments`.
5. **Two pagination styles** (§9): `{ data, meta }` vs `{ items, total, … }`. Handle both.
6. **`?locale=all` is public on article routes:** `GET /articles` and `GET /articles/:slug` return full admin views (every translation's content) to anonymous callers — the "admin sentinel" isn't access-controlled there.
7. **`GET /media` query parsing is unvalidated:** `page`/`limit` go through raw `parseInt` without DTO validation; non-numeric values can produce a `500` instead of `400`.
8. **Upload without a `file` part** results in a `500` (server-side TypeError) rather than a clean `400`.
9. **`DELETE /bookmarks/:id` returns 200** with a success envelope, while all other deletes return `204` with an empty body.
10. **Health-check failure message is generic:** the `503` body's `message` reads `Internal server error` due to error-filter extraction; rely on `statusCode`, not the message.
11. **`GET /articles/mine` silently ignores `search`** — the param passes validation but is never applied.
12. **Category list fetches children but doesn't return them** — build hierarchies client-side from `parentId`. There is no tree endpoint despite service helpers existing (`buildTree` is unrouted).
13. **Category creation ignores `slug`:** `POST /categories` always auto-generates; only `PATCH /categories/:id` can set one. Also, category/tag deletion is a **hard delete**, unlike articles/comments/users/media which soft-delete.
14. **Category `articleCount` counts everything** — drafts, rejected and deleted articles included (raw Prisma `_count`).
15. **Comment edit window runs from creation,** not approval: an APPROVED comment older than 15 minutes *since `createdAt`* can no longer be edited even if it was approved seconds ago.
16. **Every comment deletion is audited as `comment.moderator_deleted`** — including authors deleting their own comments.
17. **`POST /tags` returns `201` even when it returns an already-existing tag** untouched.
18. **Bookmark titles aren't locale-resolved:** `article.title` is whichever translation row happens to be first.
19. **SafeUser omits `bio`:** you can write your bio via `PATCH /users/me` but neither `/auth/me` nor `/users/me` ever returns it — only `GET /users/:id` (ADMIN+) shows it.
20. **Audit-log `entityType` casing is inconsistent:** `Article`/`Category`/`Comment`/`Media` vs lowercase `user`.
21. **View counts increment on every public article-detail request** (no deduplication), so numbers include refreshes.
22. **Media URLs depend on storage mode:** local dev serves `/uploads/...` from the API origin; S3/R2 returns bucket/public URLs. Always render from the `url` field, never construct paths.
23. **All uploads become `image/webp`** regardless of original format, and reported `width`/`height` are the original dimensions before resizing.
24. **CSRF token rotation:** the `csrf_token` cookie rotates together with the access token on register/login/refresh; re-read it before attaching `X-CSRF-Token` after those calls.
25. **Strict unknown-field rejection:** sending any property not in the DTO (even `null`) to a validated endpoint fails with `400 … should not exist`. Keep request bodies minimal.
26. **OwnerOrRolesGuard 404s use a generic message:** when a guarded article/media/comment id doesn't resolve, the response is `404 Resource not found` (not the module-specific "X not found" strings services throw elsewhere).
27. **Dashboard top-articles default range is `all`**, and titles have no fallback locale (`title: null` when missing). User-stats "month" means a rolling **30 days**.
28. **Unreachable workflow edges:** the state machine allows `PENDING_REVIEW → DRAFT` and `REJECTED → DRAFT`, but no endpoint triggers them — once rejected, an article can never leave REJECTED through the API.

---

*End of documentation. Generated from source audit + line-by-line verification pass on 2026-08-21.*
