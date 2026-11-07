import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

export class ReorderItemDto {
  @ApiProperty({ description: 'Menu item ID' })
  @IsString()
  id: string;

  @ApiProperty({ description: 'New order index' })
  @IsInt()
  @Min(0)
  order: number;

  @ApiProperty({ description: 'Optional new parent ID' })
  @IsOptional()
  @IsString()
  parentId?: string | null;
}

export class ReorderMenuItemsDto {
  @ApiProperty({ type: [ReorderItemDto], description: 'Ordered list of items' })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReorderItemDto)
  items: ReorderItemDto[];
}

