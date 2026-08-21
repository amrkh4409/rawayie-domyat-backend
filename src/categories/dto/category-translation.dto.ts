// categories/dto/category-translation.dto.ts
//
// One entry of the `translations` array on POST/PATCH /categories (plan §6.4
// + §6 locale handling). Write endpoints accept one entry per locale being
// created/updated; at least one is required to save. Each entry carries only
// the fields relevant to a category translation (name + optional description),
// so the per-locale CategoryTranslation row is fully described in one object.

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Locale } from 'generated/prisma/client';

export class CategoryTranslationDto {
  @ApiProperty({
    enum: Locale,
    description: 'Which language this entry is for',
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
