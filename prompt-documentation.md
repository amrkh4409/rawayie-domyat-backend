You are working on the **Rawaya Domyat Backend** project.

Your task is to perform a **complete reverse-engineering and documentation audit of the entire backend project**.

## MAIN OBJECTIVE

Read and analyze **ALL project files** before producing the documentation.

Do NOT rely only on controllers.

You must inspect and understand:

- Controllers
- Services
- Modules
- DTOs
- Entities / Models
- Prisma schema
- Guards
- Middleware
- Interceptors
- Pipes
- Decorators
- Authentication
- Authorization
- Roles / permissions
- Validation
- Error handling
- Exception filters
- CSRF protection
- Cookies
- JWT handling
- Refresh/access token behavior
- Database queries
- Relations
- Pagination
- Filtering
- Sorting
- Search
- Uploads
- Media handling
- Email functionality
- Configuration
- Environment variables
- Swagger/OpenAPI configuration
- Any API versioning
- Any public/private routes
- Admin routes
- User routes
- Database constraints
- Business logic
- Background jobs/events if they exist
- External services/integrations
- Rate limiting if implemented
- CORS configuration
- Security mechanisms

The goal is to create documentation that allows a frontend developer to build the **entire Rawaya Domyat frontend without needing to inspect the backend source code again**.

---

# IMPORTANT RULES

### 1. READ EVERYTHING FIRST

Before generating the report, inspect the complete project structure and all relevant source files.

Do not start documenting after reading only a few files.

Trace the actual implementation.

For example:

Controller
→ DTO
→ Guard
→ Service
→ Database operation
→ Returned object
→ Interceptor/serializer
→ Final HTTP response

Document what actually happens in the code, not what you assume should happen.

---

### 2. NEVER INVENT INFORMATION

If something does not exist in the backend, explicitly say:

`Not implemented`

If something exists but you cannot determine its exact behavior, say:

`Could not be determined from the current implementation`

Do NOT invent:

- endpoints
- fields
- validation rules
- status codes
- error messages
- authentication behavior
- database relationships
- response structures

---

# REPORT FILE

Create ONE comprehensive Markdown documentation file:

`RAWAYA_DOMYAT_BACKEND_API_DOCUMENTATION.md`

This must be a professional API reference for frontend developers.

---

# SECTION 1 — PROJECT OVERVIEW

Explain:

- What Rawaya Domyat backend does
- Main purpose of the system
- Backend architecture
- Framework
- Runtime
- Database
- ORM
- Authentication system
- Authorization system
- Major modules
- External services
- Storage/media system
- Email system
- Main dependencies that affect frontend integration

Also provide a high-level architecture diagram using Mermaid if possible.

Example:

```mermaid
flowchart TD
    Frontend --> API
    API --> Auth
    API --> Services
    Services --> Database
    Services --> ExternalServices
```

Use the actual project architecture.

---

# SECTION 2 — PROJECT STRUCTURE

Document the important directory/file structure.

For each important folder/module explain:

- Purpose
- Responsibility
- Important files
- Dependencies
- How it interacts with other modules

Example:

```text
src/
├── auth/
├── users/
├── articles/
├── categories/
├── ...
```

Do not document meaningless generated files unless they affect the API.

---

# SECTION 3 — COMPLETE ENDPOINT INVENTORY

This is one of the most important sections.

Find EVERY HTTP endpoint in the backend.

Create a master table:

| Method | Endpoint | Module | Auth Required | Role | Purpose |
|---|---|---|---|---|---|
| POST | /auth/login | Auth | No | Public | Login |
| GET | /articles | Articles | No | Public | Get articles |

Include:

- GET
- POST
- PUT
- PATCH
- DELETE
- HEAD
- OPTIONS

if implemented.

Do not miss endpoints hidden behind:

- Controllers
- Route prefixes
- Versioning
- Nested controllers
- Admin modules
- Public modules
- Internal modules

---

# SECTION 4 — DETAILED DOCUMENTATION FOR EVERY ENDPOINT

For EVERY endpoint create a dedicated section.

Use this structure:

## METHOD `/exact/endpoint`

### Purpose

Explain exactly what this endpoint does.

### Authentication

Explain:

- Public or protected
- Access token required?
- Refresh token required?
- Cookie required?
- Authorization header?
- HttpOnly cookie?
- CSRF token required?
- Any special authentication requirement?

### Authorization

Explain:

- Required role
- Required permission
- Admin-only?
- User-only?
- Owner-only?
- Any other restrictions?

### HTTP Request

Show the exact request format.

Example:

```http
POST /auth/login
Content-Type: application/json
```

If cookies are required, explain them.

If headers are required, list them:

```http
Cookie: access_token=...
X-CSRF-Token: ...
```

---

# REQUEST BODY

If the endpoint accepts a body, show the EXACT JSON structure.

Example:

```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

Then document every field:

| Field | Type | Required | Nullable | Validation | Description |
|---|---|---|---|---|---|
| email | string | Yes | No | IsEmail | User email |
| password | string | Yes | No | MinLength(...) | Password |

IMPORTANT:

Extract validation rules directly from DTOs and validation decorators.

Document:

- Required fields
- Optional fields
- Nullable fields
- Default values
- Min/max length
- Min/max number
- Regex
- Enum values
- Email validation
- UUID validation
- URL validation
- Array validation
- Nested DTO validation
- Custom validators

---

# QUERY PARAMETERS

If query parameters exist, document them.

Example:

```http
GET /articles?page=1&limit=10&search=sea&category=restaurants
```

Table:

| Parameter | Type | Required | Default | Allowed Values | Description |
|---|---|---|---|---|---|

Explain exactly how each parameter affects the backend.

---

# PATH PARAMETERS

Document every path parameter.

Example:

```http
GET /articles/:id
```

| Parameter | Type | Required | Description |
|---|---|---|---|
| id | string | Yes | Article ID |

Explain expected format.

---

# HEADERS

Document every required or optional header.

Example:

```http
Content-Type: application/json
Authorization: Bearer <token>
X-CSRF-Token: <token>
```

Explain when each header is needed.

---

# COOKIES

Document all cookies used by the endpoint.

For each cookie explain:

- Cookie name
- Purpose
- HttpOnly
- Secure
- SameSite
- Domain/path if configured
- When it is created
- When it expires
- When it is deleted

Example:

| Cookie | HttpOnly | Secure | SameSite | Purpose |
|---|---|---|---|---|

Pay special attention to:

- access token
- refresh token
- CSRF token
- session cookies

---

# SUCCESS RESPONSE

Show the EXACT response shape returned by the implementation.

Example:

```json
{
  "success": true,
  "data": {
    "id": "...",
    "title": "...",
    "status": "PUBLISHED"
  }
}
```

Do NOT create a theoretical response.

Trace the actual returned value through:

Controller
→ Service
→ Serializer/interceptor
→ Final response

Document:

- HTTP status code
- Response headers if important
- Response body
- Data structure
- Pagination metadata
- Nested objects
- Arrays
- Nullable fields

---

# RESPONSE FIELD DOCUMENTATION

For every response field:

| Field | Type | Nullable | Example | Description |
|---|---|---|---|---|

Explain nested objects too.

For example:

```text
author
 ├── id
 ├── name
 ├── email
 └── role
```

---

# ERROR RESPONSES

This section is extremely important.

Find ALL possible errors for the endpoint.

For every error document:

- HTTP status code
- Exact error response shape
- Exact error message
- Error code if available
- When it happens
- How frontend should handle it

Example:

```json
{
  "statusCode": 401,
  "message": "Invalid credentials",
  "error": "Unauthorized"
}
```

Create a table:

| Status | Condition | Exact Message | Response Shape | Frontend Action |
|---|---|---|---|---|

Do not paraphrase error messages.

Use the exact messages found in the code.

Include errors caused by:

- DTO validation
- Authentication
- Authorization
- Not found
- Conflict
- Bad request
- Database constraints
- Prisma errors
- CSRF
- Rate limiting
- File upload
- External services
- Internal server errors

---

# VALIDATION DOCUMENTATION

For every input DTO, document every validation rule.

Example:

```text
CreateArticleDto

title:
- required
- string
- minimum length: X
- maximum length: Y

slug:
- required
- string
- ...
```

Include exact enum values.

Example:

```text
status:
- DRAFT
- PUBLISHED
- ARCHIVED
```

Do not omit validation rules because they seem obvious.

---

# SECTION — AUTHENTICATION

Document the complete authentication flow.

Explain step-by-step:

## Registration

```text
Frontend
→ POST /auth/register
→ Backend validation
→ User creation
→ Token generation
→ Cookie creation
→ Response
```

Show exact request and response.

## Login

Document:

- Request
- Validation
- Password verification
- Token generation
- Cookies
- Response
- Errors

## Current User

Document the endpoint used to retrieve the authenticated user.

## Logout

Document:

- Endpoint
- HTTP method
- Cookies removed
- Tokens invalidated or not
- Response

## Refresh Token

If implemented, document:

- Endpoint
- Request
- Cookie requirements
- Token rotation
- Expiration
- Response
- Errors

If refresh tokens are NOT implemented, explicitly state that.

---

# SECTION — AUTHORIZATION

Explain the authorization architecture.

Document:

- Roles
- Permissions
- Guards
- Decorators
- Admin access
- User access
- Resource ownership
- Public routes

Create a role matrix:

| Endpoint | Public | User | Admin | Owner |
|---|---:|---:|---:|---:|

Only use roles that actually exist.

---

# SECTION — CSRF

If CSRF protection exists, explain it completely.

Document:

- CSRF strategy
- Cookie name
- Header name
- Which HTTP methods require CSRF
- Which endpoints are exempt
- How frontend obtains the token
- How frontend sends it
- What happens when the token is missing
- What happens when the token is invalid
- Exact error response

Show a frontend example:

```http
POST /api/example
Cookie: csrf_token=...
X-CSRF-Token: ...
Content-Type: application/json
```

Use the actual names from the project.

---

# SECTION — PAGINATION

Find every endpoint supporting pagination.

Explain:

- page parameter
- limit parameter
- cursor if used
- defaults
- maximum limits
- response metadata
- total count
- total pages
- next/previous behavior

Show exact response examples.

---

# SECTION — FILTERING

Document every filter.

For example:

```http
GET /articles?status=PUBLISHED&category=restaurants
```

Explain:

- Available filters
- Allowed values
- Combination behavior
- Case sensitivity
- Invalid values
- Default behavior

---

# SECTION — SEARCH

Document every search endpoint or search parameter.

Explain:

- Search parameter name
- Search fields
- Matching behavior
- Case sensitivity
- Pagination
- Empty search behavior

---

# SECTION — SORTING

Document:

- Sort parameter
- Allowed fields
- ASC/DESC
- Default sorting
- Invalid sorting behavior

---

# SECTION — DATABASE DATA MODELS

Read the complete Prisma schema/database schema.

Document all models relevant to the frontend.

For each model:

- Model name
- Fields
- Types
- Required/optional
- Defaults
- Enums
- Relations
- Unique constraints
- Foreign keys
- Important business rules

Example:

```text
Article
├── id
├── title
├── slug
├── content
├── status
├── author
├── category
├── createdAt
└── updatedAt
```

---

# SECTION — RESPONSE DATA MODELS

Create frontend-oriented models.

For every major API response provide a TypeScript interface.

Example:

```ts
export interface Article {
  id: string;
  title: string;
  slug: string;
  ...
}
```

Also create:

- Request types
- Response types
- Pagination types
- Error types
- Auth types
- User types

These must match the actual backend.

---

# SECTION — FRONTEND API INTEGRATION GUIDE

Create a practical guide explaining how a Next.js frontend should communicate with this backend.

Assume:

- Next.js
- TypeScript
- fetch or Axios

Explain:

## Base URL

Determine the actual API base path from the project.

Example:

```ts
const API_URL = process.env.NEXT_PUBLIC_API_URL;
```

If the backend does not define a frontend base URL, explain what the frontend should configure.

---

# CREDENTIALS / COOKIES

Explain whether frontend requests need:

```ts
credentials: "include"
```

and WHY.

Provide actual examples.

Example:

```ts
fetch(`${API_URL}/auth/me`, {
  credentials: "include",
});
```

---

# FRONTEND API CLIENT

Create an example API client structure.

Example:

```ts
async function apiFetch<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  ...
}
```

Explain:

- credentials
- headers
- CSRF
- JSON handling
- error handling
- token behavior
- refresh behavior

Do not invent mechanisms that the backend does not support.

---

# COMPLETE FRONTEND API EXAMPLES

For every major endpoint provide examples in:

### cURL

```bash
curl ...
```

### JavaScript fetch

```ts
const response = await fetch(...);
```

### Axios

```ts
await axios...
```

Only provide examples appropriate to the actual backend.

---

# SECTION — FILE UPLOADS

If uploads exist, document:

- Endpoint
- HTTP method
- multipart/form-data
- Field names
- Allowed MIME types
- Maximum file size
- Multiple files
- Required authentication
- Storage provider
- Response URL
- Errors

Show exact frontend FormData example.

---

# SECTION — MEDIA

If the backend uses Cloudflare R2, S3, Cloudinary, or another provider, document:

- How media is uploaded
- Where media is stored
- How URLs are generated
- Whether URLs are public/private
- Signed URLs
- Deletion behavior
- Frontend usage

Only document what the actual project implements.

---

# SECTION — EMAIL

If email functionality exists, document:

- Email triggers
- Endpoints
- Request data
- Templates
- Provider
- Success response
- Errors

---

# SECTION — SWAGGER / OPENAPI

If Swagger exists:

- Document Swagger URL
- Explain how authentication works in Swagger
- Explain cookies
- Explain CSRF
- Explain how to test protected endpoints

Compare Swagger documentation with the actual implementation.

If Swagger is incomplete or incorrect, explicitly identify discrepancies.

---

# SECTION — ENVIRONMENT VARIABLES

Find all environment variables used by the backend.

Create:

| Variable | Required | Purpose | Example/Format | Sensitive |
|---|---|---|---|---|

Never expose actual secrets from `.env` files.

Use placeholders such as:

```text
DATABASE_URL=<redacted>
JWT_SECRET=<redacted>
```

---

# SECTION — SECURITY

Perform a frontend-relevant security review.

Document:

- Authentication
- Authorization
- CSRF
- CORS
- Cookies
- JWT
- Password handling
- Rate limiting
- Input validation
- File upload restrictions
- Sensitive data exposure
- Error exposure

Do not modify the project.

Just report what exists.

---

# SECTION — FRONTEND IMPLEMENTATION CHECKLIST

Create a practical checklist for the frontend developer.

Example:

- [ ] Configure API base URL
- [ ] Configure credentials
- [ ] Implement login
- [ ] Implement registration
- [ ] Implement logout
- [ ] Implement current user
- [ ] Implement CSRF handling
- [ ] Implement articles
- [ ] Implement categories
- [ ] Implement pagination
- [ ] Implement error handling
- [ ] Implement admin API
- [ ] Implement media upload

Only include features that actually exist.

---

# SECTION — ENDPOINT QUICK REFERENCE

At the end create a complete endpoint table:

| Method | Endpoint | Auth | Role | Request | Response | Main Errors |
|---|---|---|---|---|---|---|

This should allow a frontend developer to quickly find any endpoint.

---

# SECTION — REQUEST/RESPONSE CHEAT SHEET

Create a compact reference showing the most important request and response shapes.

For example:

```text
LOGIN

POST /auth/login

Request:
{
  ...
}

Success:
{
  ...
}

Errors:
401 ...
422 ...
```

Do this for every major feature.

---

# SECTION — FRONTEND DATA FLOW

Explain how the frontend should handle the complete lifecycle:

```text
Application startup
        ↓
Check authentication
        ↓
Get current user
        ↓
Determine role
        ↓
Load public/private data
        ↓
Make authenticated requests
        ↓
Handle CSRF
        ↓
Handle expired authentication
        ↓
Handle API errors
        ↓
Logout
```

Adapt this flow to the actual implementation.

---

# SECTION — INCONSISTENCIES AND PROBLEMS

This section is extremely important.

Compare all layers:

- Controllers
- DTOs
- Services
- Prisma
- Guards
- Swagger
- Error handling

Find inconsistencies such as:

- Swagger says one thing but code does another
- DTO allows a field that service doesn't use
- Response shape differs between endpoints
- Incorrect HTTP status codes
- Missing validation
- Missing authentication
- Missing authorization
- Inconsistent error formats
- Different pagination structures
- Different naming conventions
- Endpoints returning different structures for similar operations

For each issue:

| Severity | Location | Problem | Actual Behavior | Expected/Recommended |
|---|---|---|---|---|

Do NOT modify anything.

---

# SECTION — UNKNOWN / UNIMPLEMENTED FEATURES

Create a final section listing things that appear expected but are not implemented.

Example:

```text
Refresh token rotation:
Not implemented.

Password reset:
Not implemented.

Email verification:
Not implemented.
```

Only include things supported by evidence from the project.

---

# CRITICAL REQUIREMENTS

1. Read ALL relevant source files before writing the report.

2. Trace every endpoint from controller to final response.

3. Use the EXACT endpoint paths.

4. Use the EXACT HTTP methods.

5. Use the EXACT request fields.

6. Use the EXACT response fields.

7. Use the EXACT validation rules.

8. Use the EXACT error messages whenever available.

9. Document every possible HTTP status code you can identify.

10. Document authentication and authorization requirements.

11. Document cookies and CSRF behavior.

12. Document pagination/filtering/search/sorting.

13. Document database relationships that affect API responses.

14. Document request and response examples.

15. Provide TypeScript types for frontend usage.

16. Provide fetch/Axios/cURL examples.

17. Identify inconsistencies between implementation and Swagger.

18. Clearly distinguish:
   - Implemented
   - Not implemented
   - Unknown / cannot be determined

19. Never invent API behavior.

20. Never expose secrets.

---

# FINAL QUALITY STANDARD

The final Markdown file should be detailed enough that I can give it to a frontend developer and say:

> "Build the Rawaya Domyat frontend using this document."

The frontend developer should be able to determine from this documentation:

- Which endpoint to call
- When to call it
- What HTTP method to use
- What headers to send
- What cookies are required
- Whether CSRF is required
- What request body to send
- What query parameters are available
- What path parameters are required
- What data types to use
- What validation rules exist
- What successful responses look like
- What error responses look like
- What exact error messages may appear
- What authentication is required
- What role is required
- How pagination works
- How filtering works
- How searching works
- How sorting works
- How uploads work
- How authentication state works
- How to integrate everything with Next.js

At the very end, add a section:

# FINAL FRONTEND INTEGRATION SUMMARY

Give a concise but complete summary of the exact steps required to start implementing the frontend against this backend.

Do not leave important API behavior undocumented.

The final deliverable must be:

`RAWAYA_DOMYAT_BACKEND_API_DOCUMENTATION.md`