// common/decorators/locale.decorator.ts
//
// @Locale() — shared param decorator that resolves the requested locale once
// per request, per plan §6: `?locale=` query → `Accept-Language` header →
// configured default (ConfigService `i18n.defaultLocale`). Used by every
// translatable-content controller (Categories, Tags, later Articles) so locale
// resolution + validation lives in one place instead of being re-implemented
// per route.
//
// `?locale=all` is intercepted here before the single-locale chain runs — it
// is the admin "manage content" sentinel, not a language (see resolve-locale.ts).
//
// The resolver is exported separately (same pattern as
// current-user.decorator.ts) so the fallback chain is directly unit-testable.
//
//   @Get()
//   list(@Query() query: QueryCategoryDto, @Locale() locale: ResolvedLocale) {}

import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import {
  defaultLocaleFrom,
  LOCALE_ALL,
  type ResolvedLocale,
} from '../i18n/locale.constants';
import { resolveLocale } from '../i18n/resolve-locale';

export function resolveRequestLocale(request: Request): ResolvedLocale {
  const query = firstString(request.query?.locale);
  if (query !== undefined && query.trim().toLowerCase() === LOCALE_ALL) {
    return LOCALE_ALL;
  }
  const acceptLanguage = firstString(request.headers['accept-language']);
  const fallback = defaultLocaleFrom(readConfigService(request));
  return resolveLocale(query, acceptLanguage, fallback);
}

export const Locale = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ResolvedLocale => {
    const request = ctx.switchToHttp().getRequest<Request>();
    return resolveRequestLocale(request);
  },
);

type ConfigAwareApp = { get: (token: unknown) => unknown };

function readConfigService(request: Request): ConfigService | undefined {
  const app = request.app as unknown as ConfigAwareApp;
  return app.get(ConfigService) as ConfigService | undefined;
}

function firstString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string') {
        return item;
      }
    }
  }
  return undefined;
}
