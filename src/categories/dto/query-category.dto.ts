// categories/dto/query-category.dto.ts
//
// Query params for GET /categories (plan §6.4: "Tree/list, resolved to
// locale"). Pagination follows the global convention (§6: "list endpoints
// paginated (?page=&limit=)"). `locale` is declared here only so the global
// ValidationPipe (whitelist + forbidNonWhitelisted) lets `?locale=` through;
// the actual resolution happens in the @Locale() decorator.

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

export class QueryCategoryDto {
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

  // Documented via @ApiQuery({ name: 'locale', enum: Locale }) on the GET
  // handlers; declared here only so ValidationPipe lets `?locale=` through.
  @ApiHideProperty()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  locale?: string;
}
