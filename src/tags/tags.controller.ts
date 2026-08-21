// tags/tags.controller.ts
//
// All /tags endpoints per plan §6.5:
//
//   GET    /tags       public      list with optional search, resolved to locale
//   POST   /tags       AUTHOR+     create-if-not-exists (author tagging own article)
//   DELETE /tags/:id   EDITOR+     delete (translations + joins cascade)
//
// The public read is @Public() and resolves the locale via @Locale(). The
// mutating routes stack RolesGuard + @MinRole() + CsrfGuard, mirroring
// users.controller.ts.

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import { TagsService } from './tags.service';
import { CreateTagDto } from './dto/create-tag.dto';
import { QueryTagDto } from './dto/query-tag.dto';
import { Locale } from '../common/decorators/locale.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import type { ResolvedLocale } from '../common/i18n/locale.constants';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('tags')
@Controller('tags')
export class TagsController {
  constructor(private readonly tagsService: TagsService) {}

  @ApiOperation({
    summary: 'List tags with optional search, resolved to locale',
  })
  @ApiOkResponse({ description: 'Paginated tag list' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description:
      'Response language (ar | en); omit to use Accept-Language/config default. Use "all" for the admin view with every translation.',
  })
  @Public()
  @Get()
  list(@Query() query: QueryTagDto, @Locale() locale: ResolvedLocale) {
    return this.tagsService.list(query, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({
    summary: 'Create a tag if it does not already exist (AUTHOR+)',
  })
  @ApiCreatedResponse({ description: 'Tag created (or existing tag returned)' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires AUTHOR or above, or CSRF mismatch',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.AUTHOR)
  @Post()
  create(@Body() dto: CreateTagDto) {
    return this.tagsService.create(dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a tag (EDITOR+)' })
  @ApiNoContentResponse({ description: 'Tag removed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires EDITOR or above, or CSRF mismatch',
  })
  @ApiNotFoundResponse({ description: 'Tag not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(@Param('id', ParseCuidPipe) id: string): Promise<void> {
    await this.tagsService.remove(id);
  }
}
