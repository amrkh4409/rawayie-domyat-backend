// articles/articles.controller.ts
//
// All /articles endpoints per plan §6.3:
//
//   GET    /articles             public          published feed (filters, locale)
//   GET    /articles/mine        AUTHOR+         own articles, all statuses
//   GET    /articles/:slug       public          published detail + view count
//   POST   /articles             AUTHOR+         create draft with translations[]
//   PATCH  /articles/:id         owner|EDITOR+   partial update (per-locale edits)
//   DELETE /articles/:id         owner|EDITOR+   soft delete
//   PATCH  /articles/:id/submit  owner           DRAFT → PENDING_REVIEW
//   PATCH  /articles/:id/publish EDITOR+         PENDING_REVIEW → PUBLISHED
//   PATCH  /articles/:id/reject  EDITOR+         PENDING_REVIEW → REJECTED (+reason)
//   PATCH  /articles/:id/archive EDITOR+         PUBLISHED → ARCHIVED
//
// Route order matters: /articles/mine MUST be declared before /articles/:slug
// or Nest would match "mine" as a slug.
//
// The owner-routes (update, remove, submit) run OwnerOrRolesGuard
// (common/guards/owner-or-roles.guard.ts): it reads the same @Roles()
// metadata RolesGuard does. update/remove carry @Roles(EDITOR, ADMIN,
// SUPER_ADMIN) — those roles always pass, anyone else must own the article.
// submit carries NO @Roles() — only the owning author may submit.
//
// The public reads are @Public() (the global JwtAuthGuard skips them) and
// resolve the locale via the shared @Locale() decorator (§6 locale handling).

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Role } from 'generated/prisma/client';
import { ArticlesService } from './articles.service';
import { CreateArticleDto } from './dto/create-article.dto';
import { UpdateArticleDto } from './dto/update-article.dto';
import { ARTICLE_SORTS, QueryArticleDto } from './dto/query-article.dto';
import { RejectArticleDto } from './dto/reject-article.dto';
import { Locale } from '../common/decorators/locale.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { OwnerOrRolesGuard } from '../common/guards/owner-or-roles.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import {
  LOCALE_ALL,
  SUPPORTED_LOCALES,
  type ResolvedLocale,
} from '../common/i18n/locale.constants';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';

// OpenAPI security requirement name for the access-token cookie scheme (see
// common/swagger.ts). The mutating /articles routes accept both the bearer
// header and the access_token cookie.
const ACCESS_COOKIE_SECURITY = 'access_token';

const LOCALE_QUERY_DESCRIPTION =
  'Response language (ar | en); omit to use Accept-Language/config default. Use "all" for the admin view with every translation.';

const LOCALE_QUERY_ENUM = [...SUPPORTED_LOCALES, LOCALE_ALL] as const;

// Explicit @ApiQuery documentation for every QueryArticleDto field (page,
// limit, categoryId, tagId, search, sort, locale). The DTO itself is
// @ApiHideProperty on all fields, so this decorator is the single source of
// the query-parameter contract — applying both would render each param twice.
const ApiQueryArticleDto = (): MethodDecorator => {
  const queries: MethodDecorator[] = [
    ApiQuery({
      name: 'page',
      type: Number,
      required: false,
      default: 1,
      minimum: 1,
      description: '1-based page',
    }),
    ApiQuery({
      name: 'limit',
      type: Number,
      required: false,
      default: 20,
      minimum: 1,
      maximum: 100,
      description: 'Page size',
    }),
    ApiQuery({
      name: 'categoryId',
      type: String,
      required: false,
      description: 'Filter by category id',
    }),
    ApiQuery({
      name: 'tagId',
      type: String,
      required: false,
      description: 'Filter by tag id',
    }),
    ApiQuery({
      name: 'search',
      type: String,
      required: false,
      description:
        'Case-insensitive match on title/excerpt/content in `locale`',
    }),
    ApiQuery({
      name: 'sort',
      enum: ARTICLE_SORTS,
      required: false,
      default: 'newest',
      description: 'Sort order',
    }),
    ApiQuery({
      name: 'locale',
      enum: LOCALE_QUERY_ENUM,
      required: false,
      description: LOCALE_QUERY_DESCRIPTION,
    }),
  ];
  return (target, key, descriptor) => {
    for (const query of queries) {
      query(target, key, descriptor);
    }
  };
};

@ApiTags('articles')
@Controller('articles')
export class ArticlesController {
  constructor(private readonly articlesService: ArticlesService) {}

  @ApiOperation({ summary: 'Published article feed, resolved to locale' })
  @ApiOkResponse({ description: 'Paginated published article list' })
  @ApiQueryArticleDto()
  @Public()
  @Get()
  list(@Query() query: QueryArticleDto, @Locale() locale: ResolvedLocale) {
    console.log('locale', locale);
    return this.articlesService.list(query, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({
    summary: "The requester's own articles across all statuses (AUTHOR+)",
  })
  @ApiOkResponse({ description: 'Paginated article list' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires AUTHOR or above' })
  @ApiQueryArticleDto()
  @UseGuards(RolesGuard)
  @MinRole(Role.AUTHOR)
  @Get('mine')
  mine(
    @CurrentUser() user: JwtPayload,
    @Query() query: QueryArticleDto,
    @Locale() locale: ResolvedLocale,
  ) {
    return this.articlesService.findMine(user, query, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({
    summary:
      "Every author's articles across all statuses (EDITOR+) — closes the §39.1 admin-listing gap",
  })
  @ApiOkResponse({ description: 'Paginated article list (all authors, all statuses)' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires EDITOR or above' })
  @ApiQueryArticleDto()
  @UseGuards(RolesGuard)
  @MinRole(Role.EDITOR)
  @Get('admin')
  adminList(
    @Query() query: QueryArticleDto,
    @Locale() locale: ResolvedLocale,
  ) {
    return this.articlesService.findAllAdmin(query, locale);
  }

  @ApiOperation({ summary: 'Get a published article by slug' })
  @ApiOkResponse({ description: 'Article detail' })
  @ApiQuery({
    name: 'locale',
    enum: LOCALE_QUERY_ENUM,
    required: false,
    description: LOCALE_QUERY_DESCRIPTION,
  })
  @Public()
  @Get(':slug')
  detail(@Param('slug') slug: string, @Locale() locale: ResolvedLocale) {
    return this.articlesService.findBySlug(slug, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Create a draft article (AUTHOR+)' })
  @ApiOkResponse({ description: 'Article created (admin view)' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires AUTHOR or above, or CSRF mismatch',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.AUTHOR)
  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateArticleDto) {
    return this.articlesService.create(dto, user.sub);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update an article (owner or EDITOR+)' })
  @ApiOkResponse({ description: 'Article updated (admin view)' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires owner or EDITOR+, or CSRF mismatch',
  })
  // OwnerOrRolesGuard: EDITOR/ADMIN/SUPER_ADMIN always pass, the author may
  // edit their own, anyone else is denied.
  @Roles(Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN)
  @UseGuards(OwnerOrRolesGuard, CsrfGuard)
  @Patch(':id')
  update(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: UpdateArticleDto,
  ) {
    return this.articlesService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Soft-delete an article (owner or EDITOR+)' })
  @ApiNoContentResponse({ description: 'Article removed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires owner or EDITOR+, or CSRF mismatch',
  })
  @Roles(Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN)
  @UseGuards(OwnerOrRolesGuard, CsrfGuard)
  @Audited({ action: 'article.deleted', entityType: 'Article' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(
    @Param('id', ParseCuidPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<void> {
    await this.articlesService.remove(id, user);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Submit a draft for review (owner)' })
  @ApiOkResponse({ description: 'Article moved to PENDING_REVIEW' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires the owning author' })
  @ApiConflictResponse({
    description: 'Article is not in DRAFT status',
  })
  // OwnerOrRolesGuard with NO @Roles(): no role bypasses — only the owning
  // author may submit their draft.
  @UseGuards(OwnerOrRolesGuard, CsrfGuard)
  @Patch(':id/submit')
  submit(@Param('id', ParseCuidPipe) id: string) {
    return this.articlesService.submit(id);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Publish an article (EDITOR+)' })
  @ApiOkResponse({ description: 'Article moved to PUBLISHED' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiConflictResponse({
    description: 'Article is not in PENDING_REVIEW or SCHEDULED status',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'article.published', entityType: 'Article' })
  @Patch(':id/publish')
  publish(@Param('id', ParseCuidPipe) id: string) {
    return this.articlesService.publish(id);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Reject an article with a reason (EDITOR+)' })
  @ApiOkResponse({ description: 'Article moved to REJECTED' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiConflictResponse({
    description: 'Article is not in PENDING_REVIEW status',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'article.rejected', entityType: 'Article' })
  @Patch(':id/reject')
  reject(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: RejectArticleDto,
  ) {
    return this.articlesService.reject(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Archive a published article (EDITOR+)' })
  @ApiOkResponse({ description: 'Article moved to ARCHIVED' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiConflictResponse({
    description: 'Article is not in PUBLISHED or SCHEDULED status',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'article.archived', entityType: 'Article' })
  @Patch(':id/archive')
  archive(@Param('id', ParseCuidPipe) id: string) {
    return this.articlesService.archive(id);
  }
}
