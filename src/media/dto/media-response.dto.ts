// media/dto/media-response.dto.ts
//
// Shape returned by every media endpoint. Maps 1:1 to the Prisma Media
// model columns — no flattening needed since the response IS the DB row
// minus uploadedById (replaced by uploader info) and storageKey (internal).

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class MediaResponseDto {
  @ApiProperty({ description: 'Unique media id (cuid)' })
  id: string;

  @ApiProperty({ description: 'Publicly accessible URL' })
  url: string;

  @ApiProperty({ description: 'MIME type (e.g. image/png)' })
  mimetype: string;

  @ApiProperty({ description: 'File size in bytes' })
  size: number;

  @ApiPropertyOptional({ description: 'Image width in pixels (if applicable)' })
  width?: number;

  @ApiPropertyOptional({
    description: 'Image height in pixels (if applicable)',
  })
  height?: number;

  @ApiPropertyOptional({
    description: 'Alt text provided by the uploader',
  })
  alt?: string;

  @ApiProperty({ description: 'Uploader display name' })
  uploadedByName: string;

  @ApiProperty({ description: 'Upload timestamp (ISO 8601)' })
  createdAt: Date;
}
