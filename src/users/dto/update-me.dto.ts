// users/dto/update-me.dto.ts
//
// Body for PATCH /users/me — self-service profile edits. All fields optional;
// the service only touches the keys actually present. bio/avatarUrl accept
// null to explicitly clear them (undefined = leave alone, null = wipe).

import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateMeDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  bio?: string | null;

  @ApiPropertyOptional({
    maxLength: 2048,
    nullable: true,
    format: 'uri',
    description: 'null clears the avatar; undefined leaves it unchanged',
  })
  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(2048)
  avatarUrl?: string | null;
}
