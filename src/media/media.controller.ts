// media/media.controller.ts
//
// Endpoints:
//
//   POST   /media/upload   AUTHOR+         upload a file (multipart/form-data)
//   GET    /media          public          paginated media list
//   GET    /media/:id      public          single media record
//   DELETE /media/:id      owner | ADMIN+  delete file + DB row
//
// Multer is configured with memoryStorage() so file.buffer is available
// directly for sharp/file-type — no temp file cleanup needed.

import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Role } from 'generated/prisma/client';
import { MediaService } from './media.service';
import { MediaResponseDto } from './dto/media-response.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { OwnerLookup } from '../common/decorators/owner-lookup.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { OwnerOrRolesGuard } from '../common/guards/owner-or-roles.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { MEDIA_UPLOAD_THROTTLE } from '../config/throttle.config';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('media')
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  // ── POST /media/upload ───────────────────────────────────────────────
  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Upload a media file (multipart/form-data)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'File to upload',
        },
        alt: {
          type: 'string',
          description: 'Optional alt text for the image',
        },
      },
    },
  })
  @ApiOkResponse({ description: 'Media uploaded', type: MediaResponseDto })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires AUTHOR or above' })
  @Throttle({ default: MEDIA_UPLOAD_THROTTLE })
  @Roles(Role.AUTHOR, Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN)
  @UseGuards(RolesGuard, CsrfGuard)
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser('sub') userId: string,
    @Query('alt') alt?: string,
  ) {
    return this.mediaService.upload(file, userId, alt);
  }

  // ── GET /media ───────────────────────────────────────────────────────
  @ApiOperation({ summary: 'List all media (paginated)' })
  @ApiOkResponse({ description: 'Paginated media list' })
  @ApiQuery({ name: 'page', type: Number, required: false, default: 1 })
  @ApiQuery({ name: 'limit', type: Number, required: false, default: 20 })
  @Public()
  @Get()
  findAll(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.mediaService.findAll(
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  // ── GET /media/mine ──────────────────────────────────────────────────
  // Route order matters: must be declared BEFORE /media/:id so the string
  // "mine" is never parsed as a cuid (same convention as articles).
  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: "The requester's own uploaded media (AUTHOR+)" })
  @ApiOkResponse({ description: 'Paginated media list' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires AUTHOR or above' })
  @ApiQuery({ name: 'page', type: Number, required: false, default: 1 })
  @ApiQuery({ name: 'limit', type: Number, required: false, default: 20 })
  @UseGuards(RolesGuard)
  @MinRole(Role.AUTHOR)
  @Get('mine')
  mine(
    @CurrentUser() user: JwtPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.mediaService.findMine(
      user.sub,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  // ── GET /media/:id ───────────────────────────────────────────────────
  @ApiOperation({ summary: 'Get a single media record' })
  @ApiOkResponse({ description: 'Media detail', type: MediaResponseDto })
  @ApiParam({ name: 'id', type: String, description: 'Media cuid' })
  @Public()
  @Get(':id')
  findOne(@Param('id', ParseCuidPipe) id: string) {
    return this.mediaService.findOne(id);
  }

  // ── DELETE /media/:id ────────────────────────────────────────────────
  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a media file (uploader or ADMIN+)' })
  @ApiNoContentResponse({ description: 'Media deleted' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires uploader or ADMIN+' })
  @ApiParam({ name: 'id', type: String, description: 'Media cuid' })
  @Roles(Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN)
  @OwnerLookup(async (prisma, id) => {
    const m = await prisma.media.findUnique({
      where: { id },
      select: { uploadedById: true },
    });
    return m?.uploadedById ?? null;
  })
  @UseGuards(OwnerOrRolesGuard, CsrfGuard)
  @Audited({ action: 'media.deleted', entityType: 'Media' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(@Param('id', ParseCuidPipe) id: string): Promise<void> {
    await this.mediaService.remove(id);
  }
}
