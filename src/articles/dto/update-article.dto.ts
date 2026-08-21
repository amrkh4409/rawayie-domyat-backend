// articles/dto/update-article.dto.ts
//
// Body for PATCH /articles/:id (plan §6.3). PartialType(CreateArticleDto) makes
// every create field optional, so a caller can send just the one translation
// being changed without resending the whole article (e.g. only
// `translations: [{ locale: 'ar', title, content, ... }]`). The no-duplicate-
// locales check (@UniqueTranslationLocales) and the per-entry validation carry
// over from the create DTO. There is still no status field — status changes
// only via the workflow endpoints.

import { PartialType } from '@nestjs/swagger';
import { CreateArticleDto } from './create-article.dto';

export class UpdateArticleDto extends PartialType(CreateArticleDto) {}
