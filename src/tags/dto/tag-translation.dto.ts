// tags/dto/tag-translation.dto.ts
//
// One entry of the `translations` array on POST /tags (plan §6.5 + §6 locale
// handling). Tags only have a name per language — no description — so this is
// the smallest of the translation DTOs. At least one locale entry is required
// to save; the EN name (when present) drives the slug.

import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { Locale } from 'generated/prisma/client';

export class TagTranslationDto {
  @ApiProperty({
    enum: Locale,
    description: 'Which language this entry is for',
  })
  @IsEnum(Locale)
  locale: Locale;

  @ApiProperty({ maxLength: 100, description: 'Tag name in this locale' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;
}
