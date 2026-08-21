// articles/dto/create-article.dto.ts
//
// Body for POST /articles (plan §6.3): create a DRAFT with at least one
// translation. The slug is always auto-generated server-side from the EN (else
// first) translation title — it is not client-settable. There is deliberately
// NO status field: a created article is always DRAFT, and moving it forward
// goes through the workflow endpoints (submit/publish/…). categoryId,
// coverImageId, tagIds and isFeatured are optional — the plan's surface only
// requires translations[].

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ArticleTranslationDto } from './article-translation.dto';
import { UniqueTranslationLocales } from '../../common/validators/unique-translation-locales.validator';

export class CreateArticleDto {
  @ApiPropertyOptional({
    description: 'Category id to file this article under',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  categoryId?: string;

  @ApiPropertyOptional({ description: 'Cover image media id' })
  @IsOptional()
  @IsString()
  coverImageId?: string;

  @ApiPropertyOptional({
    type: [String],
    maxItems: 10,
    description: 'Tag ids to attach (ArticleTag join rows)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  tagIds?: string[];

  @ApiPropertyOptional({
    description: 'Whether the article is promoted on the featured feed',
  })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiProperty({ type: [ArticleTranslationDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ArticleTranslationDto)
  @UniqueTranslationLocales()
  translations: ArticleTranslationDto[];
}
