// transport/dto/query-transport-routes.dto.ts

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { TransportType } from 'generated/prisma/client';

export class QueryTransportRoutesDto {
  @ApiPropertyOptional({ enum: TransportType, description: 'Filter by transport type' })
  @IsOptional()
  @IsEnum(TransportType)
  transportType?: TransportType;

  @ApiPropertyOptional({ description: 'Filter routes connected to this Place ID (origin, destination, or stop)' })
  @IsOptional()
  @IsString()
  hubId?: string;

  @ApiPropertyOptional({ description: 'Filter by origin place ID' })
  @IsOptional()
  @IsString()
  originId?: string;

  @ApiPropertyOptional({ description: 'Filter by destination place ID' })
  @IsOptional()
  @IsString()
  destinationId?: string;

  @ApiPropertyOptional({ description: 'Text search matching route names, via corridors, or place names' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Response language (ar | en)' })
  @IsOptional()
  @IsString()
  locale?: string;
}
