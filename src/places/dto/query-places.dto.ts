// places/dto/query-places.dto.ts

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export enum PlaceSortOption {
  NEWEST = 'newest',
  MOST_VIEWED = 'mostViewed',
  FEATURED = 'featured',
}

export class QueryPlacesDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    description:
      'Filter by category CUID or slug (e.g. "hospitals" or "schools")',
  })
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({
    description:
      'Search string across place names, descriptions, and addresses',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description:
      'Map viewport bounding box in format "neLat,neLng,swLat,swLng" (e.g. "31.55,31.90,31.40,31.75")',
  })
  @IsOptional()
  @IsString()
  bounds?: string;

  @ApiPropertyOptional({
    description:
      'Proximity query in format "lat,lng,radiusKm" (e.g. "31.4165,31.8133,5")',
  })
  @IsOptional()
  @IsString()
  near?: string;

  @ApiPropertyOptional({ description: 'Filter only featured places' })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional({
    enum: PlaceSortOption,
    default: PlaceSortOption.NEWEST,
    description: 'Sort criteria: newest, mostViewed, or featured',
  })
  @IsOptional()
  @IsEnum(PlaceSortOption)
  sort?: PlaceSortOption = PlaceSortOption.NEWEST;

  @ApiPropertyOptional({ description: 'Response language (ar | en)' })
  @IsOptional()
  @IsString()
  locale?: string;
}
