import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { Locale } from 'generated/prisma/client';

export class MenuItemTranslationDto {
  @ApiProperty({ enum: Locale, description: 'Locale code' })
  @IsEnum(Locale)
  locale: Locale;

  @ApiProperty({ description: 'Display label for the menu item', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label: string;
}

