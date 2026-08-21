// audit-log/audit-log.module.ts
//
// @Global() — the AuditInterceptor (registered as APP_INTERCEPTOR in
// AppModule) needs AuditLogService available in every module's injector
// without explicit imports, same reasoning as PrismaModule.

import { Global, Module } from '@nestjs/common';
import { AuditLogService } from './audit-log.service';

@Global()
@Module({
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditLogModule {}
