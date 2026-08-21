// users/dto/query-users.dto.ts
//
// Query params for GET /users (ADMIN+ list/search, §6.2). Query strings are
// strings on the wire, so numeric fields carry @Type(() => Number) to make
// the global ValidationPipe (transform: true) coerce them before validation.

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Role } from 'generated/prisma/client';

export class QueryUsersDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, description: '1-based page' })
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
    maxLength: 100,
    description: 'Case-insensitive email/name match',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: Role })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}
