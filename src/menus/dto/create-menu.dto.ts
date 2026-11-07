import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { MenuLocation } from 'generated/prisma/client';

export class CreateMenuDto {
  @ApiProperty({
    description: 'Human-readable name of the menu in the dashboard',
    example: 'Main Navbar Menu',
    maxLength: 100,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({
    description: 'Placement location of this menu (NAVBAR, FOOTER_PRIMARY, FOOTER_SECONDARY)',
    enum: MenuLocation,
  })
  @IsOptional()
  @IsEnum(MenuLocation)
  location?: MenuLocation;

  @ApiPropertyOptional({
    description: 'Whether this menu is active/published',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

