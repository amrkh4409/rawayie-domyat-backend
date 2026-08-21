// audit-log/audit-log.service.ts
//
// Append-only audit trail. Write calls happen automatically — every
// controller or service that mutates state calls `record()` as a side
// effect. Reading happens through DashboardController's
// /dashboard/audit-log route, not through a dedicated audit-log controller.

import { Injectable } from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Append a row to the audit_logs table. Fire-and-forget — callers
   * should not await this in hot paths.
   *
   * actorId accepts null deliberately — the schema's SetNull cascade
   * means a log entry outlives the actor's account, and some future
   * system-triggered actions (a scheduled job publishing a SCHEDULED
   * article) won't have a human actor at all.
   */
  async record(entry: {
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string;
    metadata?: Record<string, unknown>;
    ip?: string;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: entry as Prisma.AuditLogCreateInput,
    });
  }
}
