// config/configuration.ts
//
// Groups raw env vars into namespaced, typed sections via registerAs().
// Feature modules inject these with ConfigService.get<T>('namespace') or
// @Inject(namespaceConfig.KEY) rather than reading process.env directly —
// keeps env access centralized and typed instead of scattered `process.env.X`
// calls across the codebase.

import { registerAs } from '@nestjs/config';

export const appConfig = registerAs('app', () => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
}));

export const databaseConfig = registerAs('database', () => ({
  // Pooled connection — used by PrismaService/lib/prisma.ts at runtime.
  url: process.env.DATABASE_URL,
  // Direct connection — used only by prisma.config.ts for CLI migrations.
  // Exposed here too so anything that needs to display/verify config
  // (e.g. a diagnostics endpoint) doesn't have to reach into process.env.
  directUrl: process.env.DIRECT_URL,
}));

export const jwtConfig = registerAs('jwt', () => ({
  accessSecret: process.env.JWT_ACCESS_SECRET,
  refreshSecret: process.env.JWT_REFRESH_SECRET,
  accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
  refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '30d',
  // One-time tokens for email verification / password reset. Separate
  // secrets so a compromise of one flow can't forge tokens for the other.
  emailVerifySecret: process.env.JWT_EMAIL_VERIFY_SECRET,
  passwordResetSecret: process.env.JWT_PASSWORD_RESET_SECRET,
  emailVerifyExpiresIn: process.env.JWT_EMAIL_VERIFY_EXPIRES_IN ?? '24h',
  passwordResetExpiresIn: process.env.JWT_PASSWORD_RESET_EXPIRES_IN ?? '15m',
}));

export const corsConfig = registerAs('cors', () => ({
  origin: process.env.CORS_ORIGIN,
}));

export const i18nConfig = registerAs('i18n', () => ({
  defaultLocale: process.env.DEFAULT_LOCALE ?? 'AR',
  // Hardcoded, not env-driven — adding a locale is a code change (extend
  // the Locale enum in schema.prisma + this list), not a config toggle.
  supportedLocales: ['AR', 'EN'] as const,
}));

export const argon2Config = registerAs('argon2', () => ({
  // OWASP-recommended argon2id defaults; override per-environment via env.
  memoryCost: parseInt(process.env.ARGON2_MEMORY_COST ?? '65536', 10),
  timeCost: parseInt(process.env.ARGON2_TIME_COST ?? '3', 10),
  parallelism: parseInt(process.env.ARGON2_PARALLELISM ?? '4', 10),
}));

export const storageConfig = registerAs('storage', () => ({
  provider: process.env.STORAGE_PROVIDER ?? 'local', // 'local' | 's3'
  localUploadDir: process.env.STORAGE_LOCAL_DIR ?? 'uploads',
  // Dev: http://localhost:3000/uploads  |  Prod: CDN / bucket origin
  publicBaseUrl: process.env.STORAGE_PUBLIC_BASE_URL,
  s3: {
    endpoint: process.env.S3_ENDPOINT,
    bucket: process.env.S3_BUCKET,
    region: process.env.S3_REGION ?? 'auto',
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    // Optional CDN/Proxy origin that replaces the default bucket URL.
    publicUrl: process.env.S3_PUBLIC_URL,
  },
}));

export const mailConfig = registerAs('mail', () => ({
  resendApiKey: process.env.RESEND_API_KEY,
  from: process.env.MAIL_FROM ?? 'onboarding@resend.dev',
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:3000',
}));

export const redisConfig = registerAs('redis', () => ({
  url: process.env.REDIS_URL,
}));

// Passed as `load: configuration` to ConfigModule.forRoot() in app.module.ts.
const configuration = [
  appConfig,
  databaseConfig,
  jwtConfig,
  corsConfig,
  i18nConfig,
  argon2Config,
  storageConfig,
  mailConfig,
  redisConfig,
];

export default configuration;
