// articles/dto/article-translation.dto.ts
//
// One entry of the `translations` array on POST /articles (plan §6.3). Write
// endpoints accept one entry per locale being created; at least one is
// required to save (§6 locale handling). title/content are mandatory for a
// locale to exist at all; excerpt and readingTimeMinutes are optional (schema:
// String?, Int?).
//
// content is NOT sanitized here — the DTO only validates shape. Sanitization
// happens server-side in the service (M3 workflow step 8), where the rich text
// is cleaned before it is persisted.

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Locale } from 'generated/prisma/client';

export class ArticleTranslationDto {
  @ApiProperty({
    enum: Locale,
    description: 'Which language this entry is for',
  })
  @IsEnum(Locale)
  locale: Locale;

  @ApiProperty({ maxLength: 200, description: 'Article title in this locale' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Short teaser shown in list cards',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  excerpt?: string;

  @ApiProperty({
    description: 'Full article body in this locale (rich text / Markdown)',
  })
  @IsString()
  @MinLength(1)
  content: string;

  @ApiPropertyOptional({
    minimum: 1,
    description: 'Estimated read time in minutes (computed, not user-typed)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  readingTimeMinutes?: number;
}
