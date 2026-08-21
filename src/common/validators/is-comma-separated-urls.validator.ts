import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'isCommaSeparatedUrls', async: false })
class IsCommaSeparatedUrlsConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const parts = value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return false;
    for (const part of parts) {
      try {
        new URL(part);
      } catch {
        return false;
      }
    }
    return true;
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be a comma-separated list of valid URLs`;
  }
}

export function IsCommaSeparatedUrls(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isCommaSeparatedUrls',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: IsCommaSeparatedUrlsConstraint,
    });
  };
}
