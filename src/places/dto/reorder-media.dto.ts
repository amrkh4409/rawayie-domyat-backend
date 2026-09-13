// places/dto/reorder-media.dto.ts

import { ApiProperty } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsString } from 'class-validator';

export class ReorderMediaDto {
  @ApiProperty({
    type: [String],
    description:
      'Array of PlaceMedia CUIDs in desired sequential display order',
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  mediaIds: string[];
}
