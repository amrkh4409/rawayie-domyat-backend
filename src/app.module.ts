import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import configuration from './config/configuration';
import { validate } from './config/env.validation';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { CategoriesModule } from './categories/categories.module';
import { TagsModule } from './tags/tags.module';
import { ArticlesModule } from './articles/articles.module';
import { MediaModule } from './media/media.module';
import { CommentsModule } from './comments/comments.module';
import { BookmarksModule } from './bookmarks/bookmarks.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { PlaceCategoriesModule } from './place-categories/place-categories.module';
import { PlacesModule } from './places/places.module';
import { TransportModule } from './transport/transport.module';
import { MenusModule } from './menus/menus.module';
import { SettingsModule } from './settings/settings.module';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: configuration,
      validate,
    }),

    // Structured JSON logging via pino. pino-http automatically logs every
    // incoming request / outgoing response; sensitive headers and body fields
    // are redacted so secrets never land in log storage.
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const nodeEnv = config.get<string>('NODE_ENV', 'development');
        return {
          pinoHttp: {
            level: nodeEnv === 'production' ? 'info' : 'debug',
            // Pretty-print in dev, JSON in production (for log aggregators).
            transport:
              nodeEnv !== 'production'
                ? { target: 'pino-pretty', options: { colorize: true } }
                : undefined,
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'req.headers["x-csrf-token"]',
                // Redact any key matching password/token in request bodies.
                'req.body.password',
                'req.body.newPassword',
                'req.body.currentPassword',
                'req.body.token',
                'req.body.refreshToken',
              ],
              censor: '[REDACTED]',
            },
          },
        };
      },
    }),

    EventEmitterModule.forRoot(),

    // Global rate limiting per §4.5: every route gets a 100 req/min per-IP
    // budget unless it tightens (or loosens) it with @Throttle() — the auth
    // strict tiers live in src/config/throttle.config.ts. Storage is backed
    // by Redis so limits survive restarts and work across multiple processes.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redisUrl = config.get<string>('REDIS_URL');
        const nodeEnv = config.get<string>('NODE_ENV', 'development');
        return {
          throttlers: [{ ttl: 60_000, limit: 100 }],
          storage:
            redisUrl && nodeEnv === 'production'
              ? new ThrottlerStorageRedisService(redisUrl)
              : undefined,
        };
      },
    }),

    PrismaModule,
    HealthModule,
    AuthModule,
    UsersModule,
    CategoriesModule,
    TagsModule,
    ArticlesModule,
    MediaModule,
    CommentsModule,
    BookmarksModule,
    NotificationsModule,
    AuditLogModule,
    DashboardModule,
    PlaceCategoriesModule,
    PlacesModule,
    TransportModule,
    MenusModule,
    SettingsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // ThrottlerGuard runs globally so abusive traffic is rejected before it
    // reaches a controller. It is registered before AuthModule's APP_GUARD
    // (JwtAuthGuard) is applied in the request pipeline.
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
    // Registered here so main.ts can resolve them from the DI container
    // (they need nestjs-pino Logger injected via constructor).
    LoggingInterceptor,
    AllExceptionsFilter,
  ],
})
export class AppModule {}
