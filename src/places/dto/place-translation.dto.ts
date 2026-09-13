// places/dto/place-translation.dto.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Locale } from 'generated/prisma/client';

export class PlaceTranslationDto {
  @ApiProperty({
    enum: Locale,
    description: 'Language code (AR | EN)',
  })
  @IsEnum(Locale)
  locale: Locale;

  @ApiProperty({ maxLength: 200, description: 'Place name in this locale' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Short summary or tagline for cards and map pins',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  shortDescription?: string;

  @ApiPropertyOptional({
    description: 'Full editorial description / story of the place (HTML or Markdown)',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    maxLength: 300,
    description: 'Human-readable localized address / neighborhood instructions',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({
    description:
      'Additional structured info (e.g. ticket price, admission rules, landmarks nearby)',
  })
  @IsOptional()
  extraInfo?: Record<string, any>;
}
