// transport/dto/route-stop.dto.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { RouteStopType } from 'generated/prisma/client';

export class RouteStopInputDto {
  @ApiProperty({ description: 'ID of the Place representing this stop' })
  @IsString()
  placeId: string;

  @ApiProperty({ description: '1-based sequential stop order (1, 2, 3...)', example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sequence: number;

  @ApiPropertyOptional({
    enum: RouteStopType,
    default: RouteStopType.REGULAR,
    description: 'Stop role: ORIGIN, REGULAR, TRANSFER, DESTINATION',
  })
  @IsOptional()
  @IsEnum(RouteStopType)
  stopType?: RouteStopType = RouteStopType.REGULAR;

  @ApiPropertyOptional({ description: 'Estimated minutes from route origin to this stop', example: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  timeFromStartMinutes?: number;

  @ApiPropertyOptional({ description: 'Fare from route origin to this stop in EGP', example: 7.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  fareFromOrigin?: number;

  @ApiPropertyOptional({ description: 'Operational notes about this stop' })
  @IsOptional()
  @IsString()
  notes?: string;
}
