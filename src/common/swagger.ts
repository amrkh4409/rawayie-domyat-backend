// common/swagger.ts
//
// Single source of truth for the Swagger/OpenAPI document (plan §9). main.ts
// calls setupSwagger() at boot; tests reuse the same function so the doc
// under test can never drift from what actually ships.
//
// Auth schemes (plan §3.6 / §6.1):
//   - bearer          — `Authorization: Bearer <access token>` (API clients)
//   - access_token    — access token in the HttpOnly cookie (browser SSR)
//   - refresh_token   — refresh token in the HttpOnly cookie (/auth/refresh)
//
// Protected endpoints declare @ApiBearerAuth() + @ApiCookieAuth('access_token')
// (OpenAPI `security` is OR — either transport satisfies the guard), while
// /auth/refresh declares only the refresh_token cookie. Public endpoints
// declare nothing.

import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const SWAGGER_PATH = 'api/docs';

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Rawayie Domyat API')
    .setVersion('1.0')
    .addTag('auth', 'Authentication, sessions and tokens')
    .addTag('users', 'User profiles and administration')
    .addTag('categories', 'Taxonomy: nested content categories')
    .addTag('tags', 'Taxonomy: lightweight content labels')
    .addTag('articles', 'Content and the editorial workflow (§6.3)')
    .addTag(
      'dashboard',
      'Admin dashboard: overview, top articles, user stats, and audit log',
    )
    .addBearerAuth()
    .addCookieAuth('access_token', undefined, 'access_token')
    .addCookieAuth('refresh_token', undefined, 'refresh_token')
    .build();

  SwaggerModule.setup(
    SWAGGER_PATH,
    app,
    SwaggerModule.createDocument(app, config),
  );
}
