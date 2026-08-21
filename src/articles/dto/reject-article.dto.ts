// articles/dto/reject-article.dto.ts
//
// Body for PATCH /articles/:id/reject (plan §6.3): "PENDING_REVIEW → REJECTED
// (+reason)". The reason is mandatory so an editor can't send an article back
// to the author with no explanation. Persisting it currently has no dedicated
// schema column — the workflow step will decide between adding one or writing
// it to the audit log.

import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class RejectArticleDto {
  @ApiProperty({
    maxLength: 500,
    description: 'Why the article was rejected (shown to the author)',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason: string;
}
