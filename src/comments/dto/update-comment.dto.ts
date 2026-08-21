// comments/dto/update-comment.dto.ts
//
// Body for PATCH /comments/:id (plan §6.6). The owner may edit their own
// comment within a time window (enforced in the service layer). Only the
// content field is mutable — parentId is fixed at creation time, and
// status is controlled exclusively through the moderation endpoints.

import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateCommentDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 2000,
    description: 'Updated comment body (plain text)',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @IsNotEmpty()
  content: string;
}
