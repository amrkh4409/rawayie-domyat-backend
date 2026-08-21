// comments/comments.controller.ts
//
// All /comments endpoints per plan §6.6:
//
//   GET    /articles/:articleId/comments           Public             Approved comments, threaded
//   POST   /articles/:articleId/comments           USER+              Create (defaults to PENDING)
//   PATCH  /comments/:id                           owner              Edit own comment
//   DELETE /comments/:id                           owner | EDITOR+    Soft-delete
//   GET    /comments/moderation-queue              EDITOR+            PENDING comments list
//   PATCH  /comments/:id/approve                   EDITOR+            Approve
//   PATCH  /comments/:id/reject                    EDITOR+            Reject / mark spam
//
// Route ordering matters: /comments/moderation-queue MUST be declared
// before /comments/:id or Nest would match "moderation-queue" as an id.
//
// The article-scoped routes (GET, POST) live under /articles/:articleId/comments
// and are mounted here for cohesion — the comments module owns both surfaces.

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
  ApiCookieAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Role } from 'generated/prisma/client';
import { CommentsService } from './comments.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { UpdateCommentDto } from './dto/update-comment.dto';
import { RejectCommentDto } from './dto/reject-comment.dto';
import { QueryModerationDto } from './dto/query-moderation.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Throttle } from '@nestjs/throttler';
import { COMMENT_CREATE_THROTTLE } from '../config/throttle.config';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { OwnerOrRolesGuard } from '../common/guards/owner-or-roles.guard';
import { OwnerLookup } from '../common/decorators/owner-lookup.decorator';
import { OwnershipGuard } from '../common/guards/ownership.guard';
import { OwnedResource } from '../common/decorators/owned-resource.decorator';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';

// OpenAPI security requirement name for the access-token cookie scheme.
const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('comments')
@Controller()
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  // ── Article-scoped routes ────────────────────────────────────────────

  @ApiOperation({ summary: 'Approved comments for an article (threaded)' })
  @ApiOkResponse({ description: 'Threaded comment list' })
  @Public()
  @Get('articles/:articleId/comments')
  findByArticle(@Param('articleId', ParseCuidPipe) articleId: string) {
    return this.commentsService.findByArticle(articleId);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Post a comment on an article (USER+)' })
  @ApiOkResponse({
    description: 'Comment created (PENDING or APPROVED for EDITOR+)',
  })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Requires USER or above, or CSRF mismatch',
  })
  @Throttle({ default: COMMENT_CREATE_THROTTLE })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.USER)
  @Post('articles/:articleId/comments')
  create(
    @Param('articleId', ParseCuidPipe) articleId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateCommentDto,
  ) {
    return this.commentsService.create(articleId, dto, user.sub, user.role);
  }

  // ── Comment-scoped routes ────────────────────────────────────────────

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Edit own comment' })
  @ApiOkResponse({ description: 'Comment updated' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiNotFoundResponse({ description: 'Comment not found' })
  @ApiForbiddenResponse({
    description:
      'Wrong owner, or comment is REJECTED/SPAM (delete and repost instead)',
  })
  @ApiConflictResponse({
    description:
      'Approved comment outside the 15-minute edit window (delete and repost instead)',
  })
  @OwnedResource({ model: 'comment', ownerField: 'authorId' })
  @UseGuards(OwnershipGuard, CsrfGuard)
  @Patch('comments/:id')
  update(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.commentsService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a comment (owner or EDITOR+)' })
  @ApiNoContentResponse({ description: 'Comment soft-deleted' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({
    description: 'Not the owner and not EDITOR or above',
  })
  @ApiNotFoundResponse({ description: 'Comment not found' })
  @Roles(Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN)
  @OwnerLookup(async (prisma, id) => {
    const c = await prisma.comment.findUnique({
      where: { id },
      select: { authorId: true },
    });
    return c?.authorId ?? null;
  })
  @UseGuards(OwnerOrRolesGuard, CsrfGuard)
  @Audited({ action: 'comment.moderator_deleted', entityType: 'Comment' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('comments/:id')
  async remove(@Param('id', ParseCuidPipe) id: string): Promise<void> {
    await this.commentsService.remove(id);
  }

  // ── Moderation routes ────────────────────────────────────────────────

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Pending comments moderation queue (EDITOR+)' })
  @ApiOkResponse({ description: 'Paginated pending comment list' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires EDITOR or above' })
  @UseGuards(RolesGuard)
  @MinRole(Role.EDITOR)
  @Get('comments/moderation-queue')
  moderationQueue(@Query() query: QueryModerationDto) {
    return this.commentsService.moderationQueue(query);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Approve a pending comment (EDITOR+)' })
  @ApiOkResponse({ description: 'Comment approved' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires EDITOR or above' })
  @ApiNotFoundResponse({ description: 'Comment not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'comment.approved', entityType: 'Comment' })
  @Patch('comments/:id/approve')
  approve(
    @Param('id', ParseCuidPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.commentsService.approve(id, user.sub);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Reject a pending comment (EDITOR+)' })
  @ApiOkResponse({ description: 'Comment rejected' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires EDITOR or above' })
  @ApiNotFoundResponse({ description: 'Comment not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'comment.rejected', entityType: 'Comment' })
  @Patch('comments/:id/reject')
  reject(
    @Param('id', ParseCuidPipe) id: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: RejectCommentDto,
  ) {
    return this.commentsService.reject(id, dto, user.sub);
  }
}
