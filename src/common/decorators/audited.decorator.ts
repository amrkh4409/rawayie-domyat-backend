// common/decorators/audited.decorator.ts
//
// Declarative audit metadata for AuditInterceptor. The interceptor reads
// this config after the route handler succeeds and appends an audit log
// entry. Routes without @Audited() are untouched — the interceptor is a
// cheap no-op (single reflector lookup) on unaudited routes.
//
// Usage:
//   @Audited({ action: 'article.published', entityType: 'Article' })
//   @Patch(':id/publish')
//   publish(...) { }

import { SetMetadata } from '@nestjs/common';

export const AUDITED_KEY = 'audited';

export interface AuditedConfig {
  action: string;
  entityType: string;
  idParam?: string;
}

export const Audited = (config: AuditedConfig) =>
  SetMetadata(AUDITED_KEY, config);
