// comments/dto/query-moderation.dto.ts
//
// Query params for GET /comments/moderation-queue (plan §6.6). Editors see
// a paginated list of PENDING comments across all articles, ordered
// oldest-first by default.

import { ApiHideProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class QueryModerationDto {
  @ApiHideProperty()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiHideProperty()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
