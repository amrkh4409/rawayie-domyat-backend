// places/dto/update-place.dto.ts

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PlaceStatus } from 'generated/prisma/client';
import { PlaceTranslationDto } from './place-translation.dto';
import { PlaceMediaDto } from './place-media.dto';
import { UniqueTranslationLocales } from '../../common/validators/unique-translation-locales.validator';

export class UpdatePlaceDto {
  @ApiPropertyOptional({ maxLength: 100, description: 'Updated URL slug' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  slug?: string;

  @ApiPropertyOptional({ enum: PlaceStatus })
  @IsOptional()
  @IsEnum(PlaceStatus)
  status?: PlaceStatus;

  @ApiPropertyOptional({ description: 'WGS84 latitude' })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({ description: 'WGS84 longitude' })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({ maxLength: 50 })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  website?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  facebook?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  instagram?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  googleMapsUrl?: string;

  @ApiPropertyOptional({ description: 'Updated weekly hours JSON' })
  @IsOptional()
  openingHours?: Record<string, any>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;

  @ApiPropertyOptional({ description: 'Updated category CUID' })
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({
    description: 'Updated cover image CUID (null to clear)',
  })
  @IsOptional()
  @IsString()
  coverImageId?: string | null;

  @ApiPropertyOptional({ type: [PlaceTranslationDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PlaceTranslationDto)
  @UniqueTranslationLocales()
  translations?: PlaceTranslationDto[];

  @ApiPropertyOptional({ type: [PlaceMediaDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PlaceMediaDto)
  media?: PlaceMediaDto[];
}
