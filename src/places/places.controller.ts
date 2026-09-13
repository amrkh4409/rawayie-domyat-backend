// places/places.controller.ts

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
import { PlacesService } from './places.service';
import { CreatePlaceDto } from './dto/create-place.dto';
import { UpdatePlaceDto } from './dto/update-place.dto';
import { QueryPlacesDto } from './dto/query-places.dto';
import { PlaceMediaDto } from './dto/place-media.dto';
import { ReorderMediaDto } from './dto/reorder-media.dto';
import { Locale } from '../common/decorators/locale.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import type { ResolvedLocale } from '../common/i18n/locale.constants';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('places')
@Controller('places')
export class PlacesController {
  constructor(private readonly placesService: PlacesService) {}

  @ApiOperation({
    summary: 'Public places discovery list (supports bounding box, proximity, search, and category filters)',
  })
  @ApiOkResponse({ description: 'Paginated places list' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description: 'Response language (ar | en)',
  })
  @Public()
  @Get()
  list(@Query() query: QueryPlacesDto, @Locale() locale: ResolvedLocale) {
    return this.placesService.list(query, locale);
  }

  @ApiOperation({
    summary: 'Get single place detail by slug',
  })
  @ApiOkResponse({ description: 'Full place detail with media gallery' })
  @ApiNotFoundResponse({ description: 'Place not found' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description: 'Response language (ar | en)',
  })
  @Public()
  @Get(':slug')
  detail(@Param('slug') slug: string, @Locale() locale: ResolvedLocale) {
    return this.placesService.findBySlug(slug, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Get place admin view by ID (EDITOR+)' })
  @ApiOkResponse({ description: 'Place admin view with all translations' })
  @UseGuards(RolesGuard)
  @MinRole(Role.EDITOR)
  @Get('admin/:id')
  adminDetail(@Param('id', ParseCuidPipe) id: string) {
    return this.placesService.findById(id, 'all');
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Create a place (EDITOR+)' })
  @ApiCreatedResponse({ description: 'Place created' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place.created', entityType: 'Place' })
  @Post()
  create(
    @Body() dto: CreatePlaceDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.placesService.create(dto, userId);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update a place (EDITOR+)' })
  @ApiOkResponse({ description: 'Place updated' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiNotFoundResponse({ description: 'Place not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place.updated', entityType: 'Place' })
  @Patch(':id')
  update(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: UpdatePlaceDto,
  ) {
    return this.placesService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Soft delete a place (EDITOR+)' })
  @ApiNoContentResponse({ description: 'Place soft-deleted' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiNotFoundResponse({ description: 'Place not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place.deleted', entityType: 'Place' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(@Param('id', ParseCuidPipe) id: string): Promise<void> {
    await this.placesService.remove(id);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Attach a media item to a place (EDITOR+)' })
  @ApiCreatedResponse({ description: 'Media item attached' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place_media.added', entityType: 'Place' })
  @Post(':id/media')
  addMedia(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: PlaceMediaDto,
  ) {
    return this.placesService.addMedia(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a media item from a place (EDITOR+)' })
  @ApiNoContentResponse({ description: 'Media item removed' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place_media.removed', entityType: 'Place' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id/media/:mediaId')
  async removeMedia(
    @Param('id', ParseCuidPipe) id: string,
    @Param('mediaId', ParseCuidPipe) mediaId: string,
  ): Promise<void> {
    await this.placesService.removeMedia(id, mediaId);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Reorder media items in a place gallery (EDITOR+)' })
  @ApiOkResponse({ description: 'Media reordered successfully' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'place_media.reordered', entityType: 'Place' })
  @Patch(':id/media/reorder')
  async reorderMedia(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: ReorderMediaDto,
  ): Promise<{ success: boolean }> {
    await this.placesService.reorderMedia(id, dto);
    return { success: true };
  }
}
