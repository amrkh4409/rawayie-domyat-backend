import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateCommunityGroupDto {
  @ApiProperty({ description: 'Display name of the group', example: 'Damietta Community Group' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ description: 'Short description of the group', example: 'Official community on Facebook' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiProperty({ description: 'Platform identifier', example: 'FACEBOOK' })
  @IsString()
  @IsNotEmpty()
  platform: string;

  @ApiProperty({ description: 'URL link to join the group', example: 'https://facebook.com/groups/...' })
  @IsString()
  @IsNotEmpty()
  url: string;

  @ApiPropertyOptional({
    description: 'Whether this group is highlighted as the primary group for new registrations',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional({ description: 'Whether this group is active and displayed publicly', default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Display order priority', default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;
}

