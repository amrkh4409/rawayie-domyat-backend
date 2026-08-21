// common/validators/unique-translation-locales.validator.ts
//
// Shared whole-payload rule for the `translations` array on taxonomy write
// DTOs (CreateCategoryDto, UpdateCategoryDto, CreateTagDto, later article
// DTOs): each locale may appear only once. Every translation row is keyed by
// (entityId, locale) in the DB (schema.prisma), so two entries for the same
// locale in one payload would otherwise silently overwrite each other in the
// service's per-locale upsert.
//
// Applied to the `translations` property itself (class-validator has no
// reliable class-level registration — metadata is keyed by target constructor
// + property name and the engine iterates the object's own properties), which
// is exactly the rule we want: it looks across the whole array, not per entry.

import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

type HasLocale = { locale: string };

@ValidatorConstraint({ name: 'uniqueTranslationLocales', async: false })
class UniqueTranslationLocalesConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (!Array.isArray(value)) {
      // Let @IsArray/@ArrayMinSize report malformed arrays; this constraint
      // only answers "are the locales unique?".
      return true;
    }
    const seen = new Set<string>();
    for (const entry of value) {
      if (
        entry === null ||
        typeof entry !== 'object' ||
        !('locale' in entry) ||
        typeof (entry as HasLocale).locale !== 'string'
      ) {
        continue; // @ValidateNested/@IsEnum own the per-entry shape.
      }
      const locale = (entry as HasLocale).locale;
      if (seen.has(locale)) {
        return false;
      }
      seen.add(locale);
    }
    return true;
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must not contain the same locale more than once`;
  }
}

export function UniqueTranslationLocales(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol): void => {
    registerDecorator({
      target: object.constructor,
      propertyName: String(propertyName),
      name: 'uniqueTranslationLocales',
      options: validationOptions,
      constraints: [],
      validator: UniqueTranslationLocalesConstraint,
    });
  };
}
