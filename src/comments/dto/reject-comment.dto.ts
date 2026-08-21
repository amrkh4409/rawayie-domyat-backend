// comments/dto/reject-comment.dto.ts
//
// Body for PATCH /comments/:id/reject (plan §6.6). Editors may reject a
// pending comment. The reason is optional — it can be surfaced in audit
// logs or, in the future, sent as a notification to the commenter.
// markAsSpam toggles between REJECTED and SPAM status (both in the
// CommentStatus enum); defaults to false (plain reject).

import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RejectCommentDto {
  @ApiPropertyOptional({
    maxLength: 500,
    description: "Why the comment was rejected (for the editor's own record)",
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    description: 'Mark as spam instead of a plain reject (sets status to SPAM)',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  markAsSpam?: boolean;
}
