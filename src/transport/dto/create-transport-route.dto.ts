// transport/dto/create-transport-route.dto.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PlaceStatus, TransportType } from 'generated/prisma/client';
import { TransportRouteTranslationDto } from './transport-route-translation.dto';
import { RouteStopInputDto } from './route-stop.dto';

export class CreateTransportRouteDto {
  @ApiPropertyOptional({
    maxLength: 100,
    description: 'Unique URL slug; auto-generated when omitted',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  slug?: string;

  @ApiProperty({
    enum: TransportType,
    default: TransportType.MICROBUS,
    description: 'Transport mode: BUS, MICROBUS, TRAIN, FERRY, MINIBUS, TAXI, OTHER',
  })
  @IsEnum(TransportType)
  transportType: TransportType;

  @ApiPropertyOptional({
    enum: PlaceStatus,
    default: PlaceStatus.PUBLISHED,
  })
  @IsOptional()
  @IsEnum(PlaceStatus)
  status?: PlaceStatus = PlaceStatus.PUBLISHED;

  @ApiProperty({ description: 'Origin Place (Hub/Terminal) ID' })
  @IsString()
  originPlaceId: string;

  @ApiProperty({ description: 'Destination Place (Hub/Terminal) ID' })
  @IsString()
  destinationPlaceId: string;

  @ApiProperty({
    description: 'Provider-independent GeoJSON LineString geometry { type: "LineString", coordinates: [[lng, lat], ...] }',
  })
  @IsObject()
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };

  @ApiPropertyOptional({ description: 'Total route distance in kilometers', example: 14.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  distanceKm?: number;

  @ApiPropertyOptional({ description: 'Estimated trip duration in minutes', example: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  durationMinutes?: number;

  @ApiPropertyOptional({ description: 'Standard passenger fare', example: 10.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  fare?: number;

  @ApiPropertyOptional({ default: 'EGP', description: 'Currency code' })
  @IsOptional()
  @IsString()
  currency?: string = 'EGP';

  @ApiPropertyOptional({ description: 'Hex color for polyline on map', example: '#2563eb' })
  @IsOptional()
  @IsString()
  color?: string;

  @ApiProperty({
    type: [TransportRouteTranslationDto],
    description: 'Bilingual translations (AR, EN)',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TransportRouteTranslationDto)
  translations: TransportRouteTranslationDto[];

  @ApiPropertyOptional({
    type: [RouteStopInputDto],
    description: 'Ordered sequence of stops along the route',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RouteStopInputDto)
  stops?: RouteStopInputDto[];
}
