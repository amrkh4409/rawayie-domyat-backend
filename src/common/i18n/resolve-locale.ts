// common/i18n/resolve-locale.ts
//
// The locale resolution chain from plan §6, implemented once and used by the
// @Locale() decorator (and directly in unit tests):
//
//     ?locale=  →  Accept-Language header  →  configured default
//
// Precedence is strict: an explicit `?locale=` always wins, but an explicit
// INVALID one throws a 400 (BadRequestException) rather than silently falling
// back — a bad request should say so. Accept-Language is advisory, so an
// unsupported header simply skips down to the default.
//
// NOTE: this function resolves a single Locale. The `?locale=all` admin
// sentinel is deliberately NOT handled here — it is not a Locale and is
// intercepted by the @Locale() decorator before this chain runs.

import { BadRequestException } from '@nestjs/common';
import { Locale } from 'generated/prisma/client';
import { SUPPORTED_LOCALES } from './locale.constants';

export function resolveLocale(
  query: string | undefined,
  acceptLanguage: string | undefined,
  fallback: Locale,
): Locale {
  const fromQuery = resolveQueryLocale(query);
  if (fromQuery !== undefined) {
    return fromQuery;
  }
  const fromHeader = resolveHeaderLocale(acceptLanguage);
  if (fromHeader !== undefined) {
    return fromHeader;
  }
  return fallback;
}

function resolveQueryLocale(query: string | undefined): Locale | undefined {
  if (query === undefined || query.trim() === '') {
    return undefined;
  }
  const locale = matchLocale(query);
  if (locale === undefined) {
    throw new BadRequestException(
      `Invalid locale '${query}'. Expected one of: ${SUPPORTED_LOCALES.join(', ')}`,
    );
  }
  return locale;
}

function resolveHeaderLocale(
  acceptLanguage: string | undefined,
): Locale | undefined {
  if (acceptLanguage === undefined || acceptLanguage.trim() === '') {
    return undefined;
  }
  const first = acceptLanguage.split(',')[0]?.split(';')[0]?.trim();
  if (!first) {
    return undefined;
  }
  return matchLocale(first.split('-')[0]);
}

function matchLocale(value: string): Locale | undefined {
  const upper = value.trim().toUpperCase();
  return SUPPORTED_LOCALES.find((locale) => locale === upper);
}
