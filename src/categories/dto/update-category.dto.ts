// categories/dto/update-category.dto.ts
//
// Body for PATCH /categories/:id (plan §6.4). All fields optional — PATCH is
// a partial update. Translations are "per-locale edits": each entry targets
// one locale and may change only some of its fields without touching the
// others (§6 locale handling: "can add/update a subset of translations[]
// without touching others"). parentId: null detaches the category from its
// parent (SetNull semantics on the self-relation).

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Locale } from 'generated/prisma/client';
import { UniqueTranslationLocales } from '../../common/validators/unique-translation-locales.validator';

export class UpdateCategoryTranslationDto {
  @ApiProperty({
    enum: Locale,
    description: 'Which language this per-locale edit targets',
  })
  @IsEnum(Locale)
  locale: Locale;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class UpdateCategoryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  slug?: string;

  @ApiPropertyOptional({
    description: 'Parent category id, or null to detach from its parent',
  })
  @IsOptional()
  @IsString()
  parentId?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  order?: number;

  @ApiPropertyOptional({
    type: [UpdateCategoryTranslationDto],
    minItems: 1,
    description: 'Per-locale partial edits; entries not present are untouched',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => UpdateCategoryTranslationDto)
  @UniqueTranslationLocales()
  translations?: UpdateCategoryTranslationDto[];
}
