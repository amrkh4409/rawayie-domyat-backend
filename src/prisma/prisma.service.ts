// prisma/prisma.service.ts
//
// Wraps PrismaClient for NestJS's DI/lifecycle system. Under Prisma 7 the
// client must be constructed with a driver adapter (see lib/prisma.ts for
// the standalone version) — this service does the same thing but hooks
// into Nest's OnModuleInit/OnModuleDestroy so the pool opens when the app
// starts and closes cleanly when it stops.
//
// Import PrismaService anywhere you need DB access — inject it into a
// module's service, never call `new PrismaService()` directly.

import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from 'generated/prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      // Fail fast at boot rather than on the first query — matches the
      // "validate env at startup" principle from the security plan.
      throw new Error(
        'DATABASE_URL is not set — check your .env file (see .env.example)',
      );
    }

    // Runtime connection always uses the POOLED Supabase URL. The direct
    // URL is only ever used by prisma.config.ts for CLI migrations, never
    // by the running app.

    const adapter = new PrismaPg({
      connectionString,
      connectionTimeoutMillis: 2000,
    });

    super({
      adapter,
      log:
        process.env.NODE_ENV === 'production'
          ? ['warn', 'error']
          : ['query', 'warn', 'error'],
    });
  }

  async onModuleInit() {
    await this.$connect();
    this.logger.log('Connected to the database');
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Disconnected from the database');
  }

  /**
   * Call from main.ts if you need Nest to shut down cleanly on OS signals
   * (SIGINT/SIGTERM) — e.g. under PM2. Without this, PM2's restart/stop
   * won't wait for in-flight queries to finish before the process exits.
   *
   *   const app = await NestFactory.create(AppModule);
   *   app.get(PrismaService).enableShutdownHooks(app);
   */
  enableShutdownHooks(app: { close: () => Promise<void> }) {
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    process.on('beforeExit', async () => {
      await app.close();
    });
  }
}
