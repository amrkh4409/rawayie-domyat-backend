// dashboard/dashboard.module.ts
//
// Dashboard endpoints for the admin panel. Imports AuditLogModule so
// the service can read audit_logs. DashboardController itself only
// reads — no audit writes happen here.

import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [AuditLogModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
