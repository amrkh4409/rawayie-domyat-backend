// tags/dto/query-tag.dto.ts
//
// Query params for GET /tags (plan §6.5: "List, optional search, resolved to
// locale"). Pagination follows the global convention (§6). `search` matches
// tag names across translations (case-insensitive). `locale` is declared here
// only so the global ValidationPipe (whitelist + forbidNonWhitelisted) lets
// `?locale=` through; the actual resolution happens in @Locale().

import { ApiHideProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class QueryTagDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, description: '1-based page' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    maxLength: 100,
    description: 'Case-insensitive match on the tag name (any locale)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  // Documented via @ApiQuery({ name: 'locale', enum: Locale }) on the GET
  // handler; declared here only so ValidationPipe lets `?locale=` through.
  @ApiHideProperty()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  locale?: string;
}
