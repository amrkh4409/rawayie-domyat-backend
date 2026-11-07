import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MenuItemTranslationDto } from './menu-item-translation.dto';

export class CreateMenuItemDto {
  @ApiPropertyOptional({ description: 'Parent menu item ID if this is a sub-item' })
  @IsOptional()
  @IsString()
  parentId?: string;

  @ApiProperty({ description: 'URL, route path, or external link', example: '/articles' })
  @IsString()
  @MaxLength(500)
  url: string;

  @ApiPropertyOptional({ description: 'Target attribute (_self, _blank)', default: '_self' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  target?: string;

  @ApiPropertyOptional({ description: 'Lucide icon identifier (e.g. "Home", "BookOpen")' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  icon?: string;

  @ApiPropertyOptional({ description: 'Sort order index', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  order?: number;

  @ApiProperty({
    type: [MenuItemTranslationDto],
    description: 'Bilingual translations for the menu item label (AR, EN)',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => MenuItemTranslationDto)
  translations: MenuItemTranslationDto[];
}

