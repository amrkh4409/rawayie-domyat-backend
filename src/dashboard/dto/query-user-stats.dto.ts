// dashboard/dto/query-user-stats.dto.ts
//
// Query params for GET /dashboard/user-stats — registrations over time
// and active author count.

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export class QueryUserStatsDto {
  @ApiPropertyOptional({
    enum: ['week', 'month', 'year'],
    default: 'month',
    description: 'Time range',
  })
  @IsOptional()
  @IsIn(['week', 'month', 'year'])
  range?: 'week' | 'month' | 'year' = 'month';
}
