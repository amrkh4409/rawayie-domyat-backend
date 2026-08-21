// articles/dto/query-article.dto.ts
//
// Query params for GET /articles and GET /articles/mine (plan §6.3: "Published
// list, filters: category, tag, search, sort, locale"). Pagination follows the
// global convention (§6). categoryId/tagId filter by id (the internal key);
// search matches the requested locale's title/excerpt/content.
//
// Swagger note: every field is @ApiHideProperty — the OpenAPI query-parameter
// contract for these fields is declared explicitly via @ApiQuery in the
// controller (@ApiQueryArticleDto), so the DTO stays purely a validation
// shape and the controller owns the HTTP documentation (the same split as
// sanitization: DTOs validate, services/controllers own behavior/docs).
// `locale` is declared here only so the global ValidationPipe (whitelist +
// forbidNonWhitelisted) lets `?locale=` through; the actual resolution
// happens in @Locale().

import { ApiHideProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const ARTICLE_SORTS = ['newest', 'oldest', 'mostViewed'] as const;
export type ArticleSort = (typeof ARTICLE_SORTS)[number];

export class QueryArticleDto {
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

  @ApiHideProperty()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  categoryId?: string;

  @ApiHideProperty()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  tagId?: string;

  @ApiHideProperty()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiHideProperty()
  @IsOptional()
  @IsIn(ARTICLE_SORTS)
  sort?: ArticleSort = 'newest';

  @ApiHideProperty()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  locale?: string;
}
