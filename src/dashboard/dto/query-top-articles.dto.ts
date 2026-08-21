// dashboard/dto/query-top-articles.dto.ts
//
// Query params for GET /dashboard/top-articles — the "most-read articles"
// leaderboard widget.

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class QueryTopArticlesDto {
  @ApiPropertyOptional({
    default: 10,
    description: 'Number of articles to return',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 10;

  @ApiPropertyOptional({
    enum: ['views', 'bookmarks'],
    default: 'views',
    description: 'Sort metric',
  })
  @IsOptional()
  @IsIn(['views', 'bookmarks'])
  sortBy?: 'views' | 'bookmarks' = 'views';

  @ApiPropertyOptional({
    enum: ['week', 'month', 'all'],
    default: 'all',
    description: 'Time range filter',
  })
  @IsOptional()
  @IsIn(['week', 'month', 'all'])
  range?: 'week' | 'month' | 'all' = 'all';
}
