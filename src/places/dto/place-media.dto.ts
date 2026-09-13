// places/dto/place-media.dto.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { PlaceMediaType, PlaceMediaProvider } from 'generated/prisma/client';

export class PlaceMediaDto {
  @ApiPropertyOptional({ description: 'ID if updating an existing media item' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({
    enum: PlaceMediaType,
    default: PlaceMediaType.IMAGE,
    description: 'Media type: IMAGE or VIDEO',
  })
  @IsEnum(PlaceMediaType)
  type: PlaceMediaType = PlaceMediaType.IMAGE;

  @ApiProperty({
    enum: PlaceMediaProvider,
    default: PlaceMediaProvider.UPLOAD,
    description: 'Storage provider: UPLOAD, YOUTUBE, or EXTERNAL',
  })
  @IsEnum(PlaceMediaProvider)
  provider: PlaceMediaProvider = PlaceMediaProvider.UPLOAD;

  @ApiProperty({
    description: 'Direct image/video URL or YouTube URL/ID',
    example: 'https://images.rawayadomyat.com/places/ras-el-bar-light.webp',
  })
  @IsString()
  @IsNotEmpty()
  url: string;

  @ApiPropertyOptional({
    description:
      'Thumbnail image URL (recommended for videos and high-res images)',
  })
  @IsOptional()
  @IsString()
  thumbnailUrl?: string;

  @ApiPropertyOptional({ maxLength: 200, description: 'Optional media title' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Optional caption / photographer credit',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  caption?: string;

  @ApiPropertyOptional({
    default: 0,
    minimum: 0,
    description: 'Sort order in gallery',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number = 0;

  @ApiPropertyOptional({
    description:
      'JSON metadata: duration, aspect ratio, YouTube video ID, tags',
  })
  @IsOptional()
  metadata?: Record<string, any>;

  @ApiPropertyOptional({
    description: 'Optional CUID reference to Rawaya native Media record',
  })
  @IsOptional()
  @IsString()
  mediaId?: string;
}
