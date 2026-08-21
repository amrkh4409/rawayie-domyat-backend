import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class CreateBookmarkDto {
  @ApiProperty({
    description: 'Article ID to bookmark',
    example: 'clx1234567890',
  })
  @IsString()
  @Matches(/^c[a-z0-9]{20,}$/, { message: 'articleId must be a valid CUID' })
  articleId!: string;
}
