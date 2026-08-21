import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { join } from 'path';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { setupSwagger } from './common/swagger';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Suppress Nest's built-in logger — LoggerModule / pino-http handles
    // request/response logging; app.useLogger() below handles framework logs.
    bufferLogs: true,
  });
  // Replace Nest's default Logger with pino so every log call (framework +
  // application) produces structured JSON.
  app.useLogger(app.get(Logger));

  // Wire Prisma's beforeExit hook so pm2 restart/stop waits for in-flight
  // queries to finish and closes the connection pool cleanly.
  app.get(PrismaService).enableShutdownHooks(app);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const corsOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const storageUrl = process.env.STORAGE_PUBLIC_BASE_URL ?? '';

  // ── Helmet: strict CSP for all API routes ──────────────────────────────
  // Swagger UI (dev only) uses inline <script> and <style> tags, so we
  // relax script-src / style-src on the /api/docs route via a per-path
  // override appended after Helmet runs.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          connectSrc: ["'self'", ...corsOrigins],
          imgSrc: ["'self'", storageUrl, 'data:'],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false, // Swagger UI fetches same-origin assets
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // R2-hosted images
    }),
  );

  // ── Swagger CSP relaxation (dev only) ─────────────────────────────────
  // Swagger UI's HTML contains inline <script> (init) and <style> (layout)
  // that a strict CSP would block.  Override the header for /api/docs only.
  // In production Swagger is never mounted (see setupSwagger guard below).
  if (nodeEnv !== 'production') {
    const swaggerCSP = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "connect-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
    ].join('; ');

    app.use('/api/docs', (_req, res, next) => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      res.setHeader('Content-Security-Policy', swaggerCSP);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call
      next();
    });
  }

  app.use(cookieParser());

  // ── CORS: explicit allow-list, never wildcard ─────────────────────────
  // `origin` callback rejects any Origin not in the parsed list.  Missing
  // Origin (server-to-server, same-origin browser requests, health checks)
  // is allowed through — browsers always send Origin on cross-origin
  // requests, so a missing Origin means it's not a CORS concern.
  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  });

  app.useGlobalFilters(app.get(AllExceptionsFilter));
  app.useGlobalInterceptors(
    app.get(LoggingInterceptor),
    new TransformInterceptor(),
  );

  // Serve local uploads in dev — not needed on S3/R2 (bucket serves directly).
  if ((process.env.STORAGE_PROVIDER ?? 'local') === 'local') {
    const uploadDir = process.env.STORAGE_LOCAL_DIR ?? 'uploads';
    app.useStaticAssets(join(process.cwd(), uploadDir), { prefix: '/uploads' });
  }

  // ── Swagger: gated behind NODE_ENV ────────────────────────────────────
  // Never expose the full API schema in production (plan §9 / M8 item #2).
  if (nodeEnv !== 'production') {
    setupSwagger(app);
  }

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
