// places/dto/create-place.dto.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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

export class CreatePlaceDto {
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
    enum: PlaceStatus,
    default: PlaceStatus.PUBLISHED,
    description: 'Publishing status: DRAFT, PUBLISHED, or ARCHIVED',
  })
  @IsOptional()
  @IsEnum(PlaceStatus)
  status?: PlaceStatus = PlaceStatus.PUBLISHED;

  @ApiProperty({
    description: 'WGS84 latitude coordinate',
    example: 31.5152,
  })
  @Type(() => Number)
  @IsLatitude()
  latitude: number;

  @ApiProperty({
    description: 'WGS84 longitude coordinate',
    example: 31.8364,
  })
  @Type(() => Number)
  @IsLongitude()
  longitude: number;

  @ApiPropertyOptional({ maxLength: 50, description: 'Direct phone number' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @ApiPropertyOptional({ maxLength: 100, description: 'Official email address' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  email?: string;

  @ApiPropertyOptional({ description: 'Official website URL' })
  @IsOptional()
  @IsString()
  website?: string;

  @ApiPropertyOptional({ description: 'Facebook page URL' })
  @IsOptional()
  @IsString()
  facebook?: string;

  @ApiPropertyOptional({ description: 'Instagram profile URL' })
  @IsOptional()
  @IsString()
  instagram?: string;

  @ApiPropertyOptional({ description: 'Google Maps directions link' })
  @IsOptional()
  @IsString()
  googleMapsUrl?: string;

  @ApiPropertyOptional({
    description: 'Structured weekly opening hours JSON',
    example: {
      saturday: { open: '09:00', close: '22:00', closed: false },
      sunday: { open: '09:00', close: '22:00', closed: false },
    },
  })
  @IsOptional()
  openingHours?: Record<string, any>;

  @ApiPropertyOptional({ default: false, description: 'Highlight on map & home' })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Official/verified badge' })
  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;

  @ApiProperty({
    description: 'Category CUID reference',
    example: 'cmfx0k3j2h9q8w7e6r5t4y1zab',
  })
  @IsString()
  categoryId: string;

  @ApiPropertyOptional({
    description: 'Optional primary cover Media CUID',
  })
  @IsOptional()
  @IsString()
  coverImageId?: string;

  @ApiProperty({ type: [PlaceTranslationDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PlaceTranslationDto)
  @UniqueTranslationLocales()
  translations: PlaceTranslationDto[];

  @ApiPropertyOptional({ type: [PlaceMediaDto], description: 'Optional initial gallery items' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PlaceMediaDto)
  media?: PlaceMediaDto[];
}
