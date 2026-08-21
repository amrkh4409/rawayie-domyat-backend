// categories/categories.controller.ts
//
// All /categories endpoints per plan §6.4:
//
//   GET    /categories           public          tree/list, resolved to locale
//   GET    /categories/:slug     public          detail + article count
//   POST   /categories           EDITOR+         create with translations[]
//   PATCH  /categories/:id       EDITOR+         update (per-locale translation edits)
//   DELETE /categories/:id       ADMIN+          delete (children SetNull, translations cascade)
//
// The public reads are @Public() (the global JwtAuthGuard skips them) and
// resolve the locale via the shared @Locale() decorator (§6 locale handling).
// Mutating routes stack RolesGuard + @MinRole() for the hierarchy gate and
// CsrfGuard for cookie-authenticated writes, mirroring users.controller.ts.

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
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Locale as LocaleEnum, Role } from 'generated/prisma/client';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { QueryCategoryDto } from './dto/query-category.dto';
import { Locale } from '../common/decorators/locale.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import type { ResolvedLocale } from '../common/i18n/locale.constants';

// OpenAPI security requirement name for the access-token cookie scheme (see
// common/swagger.ts). The mutating /categories routes accept both the bearer
// header and the access_token cookie.
const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @ApiOperation({
    summary: 'List categories (tree/list), resolved to locale',
  })
  @ApiOkResponse({ description: 'Paginated category list' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description:
      'Response language (ar | en); omit to use Accept-Language/config default. Use "all" for the admin view with every translation.',
  })
  @Public()
  @Get()
  list(@Query() query: QueryCategoryDto, @Locale() locale: ResolvedLocale) {
    return this.categoriesService.list(query, locale);
  }

  @ApiOperation({
    summary: 'Get a category by slug with its article count',
  })
  @ApiOkResponse({ description: 'Category detail' })
  @ApiNotFoundResponse({ description: 'Category not found' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description:
      'Response language (ar | en); omit to use Accept-Language/config default. Use "all" for the admin view with every translation.',
  })
  @Public()
  @Get(':slug')
  detail(@Param('slug') slug: string, @Locale() locale: ResolvedLocale) {
    return this.categoriesService.findBySlug(slug, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Create a category (EDITOR+)' })
  @ApiCreatedResponse({ description: 'Category created' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Post()
  create(@Body() dto: CreateCategoryDto) {
    return this.categoriesService.create(dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update a category (EDITOR+)' })
  @ApiOkResponse({ description: 'Category updated' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiNotFoundResponse({ description: 'Category not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Patch(':id')
  update(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a category (ADMIN+)' })
  @ApiNoContentResponse({ description: 'Category removed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires ADMIN or above, or CSRF mismatch',
  })
  @ApiNotFoundResponse({ description: 'Category not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Audited({ action: 'category.deleted', entityType: 'Category' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(@Param('id', ParseCuidPipe) id: string): Promise<void> {
    await this.categoriesService.remove(id);
  }
}
