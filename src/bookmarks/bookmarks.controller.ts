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
  ApiBearerAuth,
  ApiCookieAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { OwnershipGuard } from '../common/guards/ownership.guard';
import { OwnedResource } from '../common/decorators/owned-resource.decorator';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import {
  BookmarksService,
  BookmarkView,
  PaginatedBookmarks,
} from './bookmarks.service';
import { CreateBookmarkDto } from './dto/create-bookmark.dto';
import { QueryBookmarkDto } from './dto/query-bookmark.dto';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('bookmarks')
@ApiBearerAuth()
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@UseGuards(CsrfGuard)
@Controller('bookmarks')
export class BookmarksController {
  constructor(private readonly bookmarksService: BookmarksService) {}

  @ApiOperation({ summary: 'Bookmark an article' })
  @ApiCreatedResponse({ description: 'Bookmark created' })
  @ApiConflictResponse({ description: 'Already bookmarked' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @Post()
  create(
    @CurrentUser('sub') userId: string,
    @Body() dto: CreateBookmarkDto,
  ): Promise<BookmarkView> {
    return this.bookmarksService.create(userId, dto.articleId);
  }

  @ApiOperation({ summary: 'List user bookmarks (paginated)' })
  @ApiOkResponse({ description: 'Paginated bookmark list' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @Get()
  findMine(
    @CurrentUser('sub') userId: string,
    @Query() query: QueryBookmarkDto,
  ): Promise<PaginatedBookmarks> {
    return this.bookmarksService.findMine(userId, query);
  }

  @ApiOperation({ summary: 'Remove a bookmark' })
  @ApiOkResponse({ description: 'Bookmark removed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiNotFoundResponse({ description: 'Bookmark not found' })
  @ApiParam({ name: 'id', description: 'Bookmark CUID' })
  @OwnedResource({ model: 'bookmark', ownerField: 'userId' })
  @UseGuards(OwnershipGuard, CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @Delete(':id')
  remove(
    @Param('id', ParseCuidPipe) id: string,
    @CurrentUser('sub') userId: string,
  ): Promise<void> {
    return this.bookmarksService.remove(id, userId);
  }
}
