// place-categories/dto/create-place-category.dto.ts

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
import { PlaceCategoryTranslationDto } from './place-category-translation.dto';
import { UniqueTranslationLocales } from '../../common/validators/unique-translation-locales.validator';

export class CreatePlaceCategoryDto {
  @ApiPropertyOptional({
    maxLength: 100,
    description:
      'URL slug; auto-generated from the EN (else first) translation name when omitted',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  slug?: string;

  @ApiProperty({
    maxLength: 50,
    description: 'Icon identifier (e.g. "hospital", "school", "utensils")',
    example: 'hospital',
  })
  @IsString()
  @MaxLength(50)
  icon: string;

  @ApiPropertyOptional({
    maxLength: 30,
    description: 'Hex color code for map pins (e.g. "#E11D48")',
    example: '#E11D48',
  })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  color?: string;

  @ApiPropertyOptional({
    description: 'Parent category id for nested categories',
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

  @ApiProperty({ type: [PlaceCategoryTranslationDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PlaceCategoryTranslationDto)
  @UniqueTranslationLocales()
  translations: PlaceCategoryTranslationDto[];
}
