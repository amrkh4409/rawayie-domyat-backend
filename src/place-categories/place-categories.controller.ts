// place-categories/place-categories.controller.ts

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
import { PlaceCategoriesService } from './place-categories.service';
import { CreatePlaceCategoryDto } from './dto/create-place-category.dto';
import { UpdatePlaceCategoryDto } from './dto/update-place-category.dto';
import { QueryPlaceCategoryDto } from './dto/query-place-category.dto';
import { Locale } from '../common/decorators/locale.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import type { ResolvedLocale } from '../common/i18n/locale.constants';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('place-categories')
@Controller('place-categories')
export class PlaceCategoriesController {
  constructor(
    private readonly placeCategoriesService: PlaceCategoriesService,
  ) {}

  @ApiOperation({
    summary: 'List place categories with places count, resolved to locale',
  })
  @ApiOkResponse({ description: 'Paginated place categories list' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description:
      'Response language (ar | en); omit to use Accept-Language/config default. Use "all" for the admin view with every translation.',
  })
  @Public()
  @Get()
  list(
    @Query() query: QueryPlaceCategoryDto,
    @Locale() locale: ResolvedLocale,
  ) {
    return this.placeCategoriesService.list(query, locale);
  }

  @ApiOperation({
    summary: 'Get a place category by slug',
  })
  @ApiOkResponse({ description: 'Place category detail' })
  @ApiNotFoundResponse({ description: 'Place category not found' })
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
    return this.placeCategoriesService.findBySlug(slug, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Create a place category (EDITOR+)' })
  @ApiCreatedResponse({ description: 'Place category created' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place_category.created', entityType: 'PlaceCategory' })
  @Post()
  create(@Body() dto: CreatePlaceCategoryDto) {
    return this.placeCategoriesService.create(dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update a place category (EDITOR+)' })
  @ApiOkResponse({ description: 'Place category updated' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiNotFoundResponse({ description: 'Place category not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place_category.updated', entityType: 'PlaceCategory' })
  @Patch(':id')
  update(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: UpdatePlaceCategoryDto,
  ) {
    return this.placeCategoriesService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a place category (ADMIN+)' })
  @ApiNoContentResponse({ description: 'Place category removed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires ADMIN or above, or CSRF mismatch',
  })
  @ApiNotFoundResponse({ description: 'Place category not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Audited({ action: 'place_category.deleted', entityType: 'PlaceCategory' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(@Param('id', ParseCuidPipe) id: string): Promise<void> {
    await this.placeCategoriesService.remove(id);
  }
}
