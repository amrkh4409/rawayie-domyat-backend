// common/i18n/locale.constants.ts
//
// Single source of truth for the locale vocabulary (plan §6 / §6.11):
//   - SUPPORTED_LOCALES — the languages the API speaks today. Adding a third
//     language means extending the Locale enum in schema.prisma plus one line
//     here; everything else flows from this list.
//   - The default locale is read at runtime from ConfigService's `i18n`
//     namespace (`i18n.defaultLocale`, config/configuration.ts), NOT a
//     hardcoded constant. `?locale=` and Accept-Language can override it, but
//     a request with neither lands on the site's primary audience language.
//   - LOCALE_ALL — the admin "manage content" sentinel (`?locale=all`) that
//     asks for every translation instead of one resolved language (§6).

import { ConfigService } from '@nestjs/config';
import { Locale } from 'generated/prisma/client';

export const SUPPORTED_LOCALES: readonly Locale[] = [Locale.AR, Locale.EN];

export const LOCALE_ALL = 'all' as const;

/** A resolved request locale, or the `?locale=all` admin sentinel. */
export type ResolvedLocale = Locale | typeof LOCALE_ALL;

/** Config namespace key that holds the configured default locale. */
export const DEFAULT_LOCALE_CONFIG_KEY = 'i18n.defaultLocale';

/**
 * Read the configured default locale, validating it against SUPPORTED_LOCALES
 * and falling back to AR when unset or garbage. env.validation.ts already
 * guards this at boot; the fallback is belt-and-braces for tests and
 * misconfiguration.
 */
export function defaultLocaleFrom(
  configService: ConfigService | undefined,
): Locale {
  const configured = configService?.get<string>(DEFAULT_LOCALE_CONFIG_KEY);
  if (configured === undefined) {
    return Locale.AR;
  }
  const match = SUPPORTED_LOCALES.find(
    (locale) => locale === configured.toUpperCase(),
  );
  return match ?? Locale.AR;
}
