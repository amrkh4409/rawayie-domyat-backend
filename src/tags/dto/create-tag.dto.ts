// tags/dto/create-tag.dto.ts
//
// Body for POST /tags (plan §6.5). Create-if-not-exists: an author tagging
// their own article passes the tag name(s); if a tag with the derived slug
// already exists the service returns it instead of creating a duplicate. The
// slug comes from the EN (else first) translation name. At least one locale
// entry is required to save (§6 locale handling).

import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { TagTranslationDto } from './tag-translation.dto';
import { UniqueTranslationLocales } from '../../common/validators/unique-translation-locales.validator';

export class CreateTagDto {
  @ApiProperty({ type: [TagTranslationDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TagTranslationDto)
  @UniqueTranslationLocales()
  translations: TagTranslationDto[];
}
