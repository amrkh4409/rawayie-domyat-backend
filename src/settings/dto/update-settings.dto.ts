import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';

export class UpdateSettingsDto {
  @ApiProperty({ description: 'Key-value map of site settings' })
  @IsObject()
  settings: Record<string, any>;
}

