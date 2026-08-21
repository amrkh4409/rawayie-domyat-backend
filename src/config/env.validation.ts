// config/env.validation.ts
//
// Validated at boot by ConfigModule.forRoot({ validate }) in app.module.ts.
// If any required variable is missing or malformed, the app throws here and
// refuses to start — instead of booting successfully and failing later on
// the first request that needs, say, JWT_ACCESS_SECRET.

import { plainToInstance, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
  ValidateIf,
  validateSync,
} from 'class-validator';
import { IsCommaSeparatedUrls } from '../common/validators/is-comma-separated-urls.validator';

enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

enum DefaultLocale {
  AR = 'AR',
  EN = 'EN',
}

enum StorageProvider {
  Local = 'local',
  S3 = 's3',
}

class EnvironmentVariables {
  @IsEnum(NodeEnv)
  @IsOptional()
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  PORT: number = 3000;

  // ── Database (Supabase) ───────────────────────────────────────────────
  // Not validated with @IsUrl() — Postgres connection strings use the
  // postgresql:// scheme with query params (?pgbouncer=true) that some
  // strict URL validators reject. Presence + non-empty string is enough;
  // an actually-malformed value will fail loudly on first connect anyway.
  @IsString()
  DATABASE_URL: string;

  @IsString()
  DIRECT_URL: string;

  // ── JWT ──────────────────────────────────────────────────────────────
  @IsString()
  JWT_ACCESS_SECRET: string;

  @IsString()
  JWT_REFRESH_SECRET: string;

  @IsString()
  @IsOptional()
  JWT_ACCESS_EXPIRES_IN: string = '15m';

  @IsString()
  @IsOptional()
  JWT_REFRESH_EXPIRES_IN: string = '30d';

  @IsString()
  JWT_EMAIL_VERIFY_SECRET: string;

  @IsString()
  JWT_PASSWORD_RESET_SECRET: string;

  @IsString()
  @IsOptional()
  JWT_EMAIL_VERIFY_EXPIRES_IN: string = '24h';

  @IsString()
  @IsOptional()
  JWT_PASSWORD_RESET_EXPIRES_IN: string = '15m';

  // ── CORS ─────────────────────────────────────────────────────────────
  // Comma-separated list of allowed origins. Single domain or multiple
  // (e.g. "http://localhost:3000,https://app.rawayie.com").
  @IsString()
  @IsCommaSeparatedUrls()
  CORS_ORIGIN: string;

  // ── i18n ─────────────────────────────────────────────────────────────
  @IsEnum(DefaultLocale)
  @IsOptional()
  DEFAULT_LOCALE: DefaultLocale = DefaultLocale.AR;

  // ── argon2id cost params ─────────────────────────────────────────────
  @Type(() => Number)
  @IsInt()
  @Min(1024)
  @IsOptional()
  ARGON2_MEMORY_COST: number = 65536;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  @IsOptional()
  ARGON2_TIME_COST: number = 3;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8)
  @IsOptional()
  ARGON2_PARALLELISM: number = 4;

  // ── Storage (M4) ───────────────────────────────────────────────────
  @IsEnum(StorageProvider)
  @IsOptional()
  STORAGE_PROVIDER: StorageProvider = StorageProvider.Local;

  @IsString()
  @IsOptional()
  STORAGE_LOCAL_DIR: string = 'uploads';

  // Required for the local provider — the URL prefix served over HTTP.
  @ValidateIf(
    (o: EnvironmentVariables) => o.STORAGE_PROVIDER === StorageProvider.Local,
  )
  @IsUrl({ require_tld: false })
  STORAGE_PUBLIC_BASE_URL: string;

  // S3 fields — only required when STORAGE_PROVIDER === 's3'.
  @ValidateIf(
    (o: EnvironmentVariables) => o.STORAGE_PROVIDER === StorageProvider.S3,
  )
  @IsString()
  S3_ENDPOINT: string;

  @ValidateIf(
    (o: EnvironmentVariables) => o.STORAGE_PROVIDER === StorageProvider.S3,
  )
  @IsString()
  S3_BUCKET: string;

  @IsString()
  @IsOptional()
  S3_REGION: string = 'auto';

  @ValidateIf(
    (o: EnvironmentVariables) => o.STORAGE_PROVIDER === StorageProvider.S3,
  )
  @IsString()
  S3_ACCESS_KEY_ID: string;

  @ValidateIf(
    (o: EnvironmentVariables) => o.STORAGE_PROVIDER === StorageProvider.S3,
  )
  @IsString()
  S3_SECRET_ACCESS_KEY: string;

  @IsUrl({ require_tld: false })
  @IsOptional()
  S3_PUBLIC_URL: string;

  // ── Mail (Resend) ────────────────────────────────────────────────────
  @IsString()
  RESEND_API_KEY: string;

  @IsString()
  @IsOptional()
  MAIL_FROM: string = 'onboarding@resend.dev';

  @IsUrl({ require_tld: false })
  @IsOptional()
  FRONTEND_URL: string = 'http://localhost:3000';

  // ── Redis (throttle storage) ─────────────────────────────────────────
  @IsString()
  REDIS_URL: string;
}

export function validate(config: Record<string, unknown>) {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    const message = errors
      .map((error) => Object.values(error.constraints ?? {}).join(', '))
      .join('\n');

    throw new Error(
      `Environment validation failed — check your .env file:\n${message}`,
    );
  }

  return validatedConfig;
}
