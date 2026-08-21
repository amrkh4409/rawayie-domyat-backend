// Prisma 7 config file — replaces the datasource `url` that used to live
// directly in schema.prisma. This file is read by the Prisma CLI
// (`prisma migrate dev/deploy`, `prisma studio`, `prisma db pull`, etc).
//
// It intentionally uses DIRECT_URL, not DATABASE_URL: the CLI needs a
// direct, session-based Postgres connection to run migrations reliably.
// Supabase's pooled connection (Supavisor, transaction mode) doesn't
// support the prepared-statement behavior migrations rely on.
//
// The app's *runtime* connection (DATABASE_URL, pooled) is configured
// separately in lib/prisma.ts via the @prisma/adapter-pg driver adapter —
// this file has no effect on that.

import 'dotenv/config';
import path from 'node:path';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: {
    path: path.join('prisma', 'migrations'),
    seed: 'npx ts-node prisma/seed.ts',
  },
  datasource: {
    url: env('DIRECT_URL'),
  },
});
