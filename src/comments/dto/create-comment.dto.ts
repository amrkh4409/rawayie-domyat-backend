// comments/dto/create-comment.dto.ts
//
// Body for POST /articles/:articleId/comments (plan §6.6). A comment is
// always created under a specific article; the parentId is optional for
// threaded replies. Content is plain text — comments are not translatable
// (see plan §12 open decision #2). The status defaults to PENDING at the
// schema level; auto-approval for trusted roles (if enabled) is handled
// in the service layer.

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

// Prisma cuid(): 25 lowercase [0-9a-z] chars starting with 'c'.
const CUID_REGEX = /^c[0-9a-z]{24}$/;

export class CreateCommentDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 2000,
    description: 'The comment body (plain text)',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @IsNotEmpty()
  content: string;

  @ApiPropertyOptional({
    description:
      'Parent comment id for threaded replies; omit for a top-level comment',
  })
  @IsOptional()
  @IsString()
  @Matches(CUID_REGEX, { message: 'parentId must be a valid CUID' })
  parentId?: string;
}
