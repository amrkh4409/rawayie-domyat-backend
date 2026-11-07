import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MenuItemTranslationDto } from './menu-item-translation.dto';

export class UpdateMenuItemDto {
  @ApiPropertyOptional({ description: 'Parent menu item ID or null to convert to root item' })
  @IsOptional()
  @IsString()
  parentId?: string | null;

  @ApiPropertyOptional({ description: 'URL or route path' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  url?: string;

  @ApiPropertyOptional({ description: 'Target attribute' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  target?: string;

  @ApiPropertyOptional({ description: 'Lucide icon identifier' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  icon?: string;

  @ApiPropertyOptional({ description: 'Sort order index' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  order?: number;

  @ApiPropertyOptional({
    type: [MenuItemTranslationDto],
    description: 'Updated translations for the menu item label',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MenuItemTranslationDto)
  translations?: MenuItemTranslationDto[];
}

