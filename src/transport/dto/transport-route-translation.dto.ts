// transport/dto/transport-route-translation.dto.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Locale } from 'generated/prisma/client';

export class TransportRouteTranslationDto {
  @ApiProperty({
    enum: Locale,
    description: 'Language code (AR | EN)',
  })
  @IsEnum(Locale)
  locale: Locale;

  @ApiProperty({ maxLength: 200, description: 'Route name in this locale (e.g. دمياط - رأس البر)' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Short description or operational notes',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Operating schedule information (e.g. Every 15 minutes 6 AM - 12 AM)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  scheduleInfo?: string;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Key corridor / road (e.g. Via International Coastal Road)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  via?: string;
}
