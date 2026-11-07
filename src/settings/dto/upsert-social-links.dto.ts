import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

export class SocialLinkItemDto {
  @ApiProperty({
    description: 'Platform identifier (e.g. FACEBOOK, INSTAGRAM, X, YOUTUBE, TIKTOK, LINKEDIN, WHATSAPP)',
    example: 'FACEBOOK',
  })
  @IsString()
  @IsNotEmpty()
  platform: string;

  @ApiProperty({ description: 'URL of the social profile', example: 'https://facebook.com/rawayie.domyat' })
  @IsString()
  url: string;

  @ApiPropertyOptional({ description: 'Whether the social link is active', default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Display order', default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;
}

export class UpsertSocialLinksDto {
  @ApiProperty({ type: [SocialLinkItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SocialLinkItemDto)
  links: SocialLinkItemDto[];
}

