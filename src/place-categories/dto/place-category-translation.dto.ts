// place-categories/dto/place-category-translation.dto.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Locale } from 'generated/prisma/client';

export class PlaceCategoryTranslationDto {
  @ApiProperty({
    enum: Locale,
    description: 'Language code (AR | EN)',
  })
  @IsEnum(Locale)
  locale: Locale;

  @ApiProperty({ maxLength: 100, description: 'Category name in this locale' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Category description in this locale',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
