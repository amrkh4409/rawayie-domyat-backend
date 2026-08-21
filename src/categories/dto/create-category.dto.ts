// categories/dto/create-category.dto.ts
//
// Body for POST /categories (plan §6.4). The slug is locale-independent and
// used in URLs, so it stays stable across languages; it's auto-generated from
// the EN (else first) translation name when omitted. parentId builds the
// nested "Tourism > Beaches" hierarchy (children are SetNull on delete);
// order controls list/tree sorting. At least one translation is required to
// save (§6 locale handling).

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CategoryTranslationDto } from './category-translation.dto';
import { UniqueTranslationLocales } from '../../common/validators/unique-translation-locales.validator';

export class CreateCategoryDto {
  @ApiPropertyOptional({
    maxLength: 100,
    description:
      'URL slug; auto-generated from the EN (else first) translation name when omitted',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  slug?: string;

  @ApiPropertyOptional({
    description:
      'Parent category id for subcategories (e.g. "Tourism > Beaches")',
  })
  @IsOptional()
  @IsString()
  parentId?: string;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 100000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  order?: number;

  @ApiProperty({ type: [CategoryTranslationDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CategoryTranslationDto)
  @UniqueTranslationLocales()
  translations: CategoryTranslationDto[];
}
