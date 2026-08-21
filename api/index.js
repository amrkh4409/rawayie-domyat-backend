// Vercel serverless entry point.
//
// Imports the COMPILED application (../dist) produced by
// `prisma generate && nest build` (see vercel.json). The compiled tree is
// self-contained: tsc emits relative specifiers into dist/generated/prisma,
// so the generated client travels with the bundle.
//
// Mirrors src/main.ts wiring (pipes, helmet CSP, cookie parsing, CORS
// allow-list, global filters/interceptors) minus what a serverless function
// cannot do: listen(), static uploads (S3/R2 used instead), Swagger
// (production-only here), and PM2 shutdown hooks.

const Module = require('module');
const path = require('path');

// @paralleldrive/cuid2, file-type and htmlparser2 are ESM-only, but the
// compiled app (dist/) is CommonJS and Vercel's runtime rejects require()
// of ESM. Redirect all three specifiers to committed CJS builds
// (esbuild --format=cjs) under vendor/. The static requires below are what
// makes Vercel's file tracer include the vendor files in the lambda bundle.
require('../vendor/cuid2/index.cjs');
require('../vendor/file-type/index.cjs');
require('../vendor/htmlparser2/index.cjs');

const esmRedirects = {
  '@paralleldrive/cuid2': path.join(__dirname, '..', 'vendor', 'cuid2', 'index.cjs'),
  'file-type': path.join(__dirname, '..', 'vendor', 'file-type', 'index.cjs'),
  htmlparser2: path.join(__dirname, '..', 'vendor', 'htmlparser2', 'index.cjs'),
};
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  const redirect = esmRedirects[request];
  if (redirect) {
    return redirect;
  }
  return resolveFilename.call(this, request, ...args);
};

const { NestFactory } = require('@nestjs/core');
const { ExpressAdapter } = require('@nestjs/platform-express');
const { ValidationPipe } = require('@nestjs/common');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { Logger } = require('nestjs-pino');
const {
  AllExceptionsFilter,
} = require('../dist/src/common/filters/all-exceptions.filter');
const {
  LoggingInterceptor,
} = require('../dist/src/common/interceptors/logging.interceptor');
const {
  TransformInterceptor,
} = require('../dist/src/common/interceptors/transform.interceptor');

let handlerPromise;

async function createHandler() {
  const { AppModule } = require('../dist/src/app.module');

  const adapter = new ExpressAdapter();
  const app = await NestFactory.create(AppModule, adapter, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const corsOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const storageUrl = process.env.STORAGE_PUBLIC_BASE_URL ?? '';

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
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(cookieParser());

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

  await app.init();
  return adapter.getInstance();
}

module.exports = async (req, res) => {
  if (!handlerPromise) {
    handlerPromise = createHandler().catch((err) => {
      handlerPromise = undefined;
      throw err;
    });
  }
  const server = await handlerPromise;
  return server(req, res);
};
