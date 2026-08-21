// common/interceptors/audit.interceptor.ts
//
// Metadata-gated audit logger. After a route handler succeeds, if the
// handler is decorated with @Audited(), the interceptor appends an
// audit log entry as a fire-and-forget side effect. The .catch()
// ensures a failed audit write never fails the request that triggered
// it — same principle as the notification-listener error handling from
// M6 step 7.

import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import { AuditLogService } from '../../audit-log/audit-log.service';
import {
  AUDITED_KEY,
  type AuditedConfig,
} from '../decorators/audited.decorator';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly auditLog: AuditLogService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const config = this.reflector.get<AuditedConfig>(
      AUDITED_KEY,
      context.getHandler(),
    );

    if (!config) return next.handle();

    const request = context.switchToHttp().getRequest();
    const { user, params, ip } = request;

    return next.handle().pipe(
      tap(() => {
        this.auditLog
          .record({
            actorId: user?.sub ?? null,
            action: config.action,
            entityType: config.entityType,
            entityId: params[config.idParam ?? 'id'],
            ip,
          })
          .catch((err: Error) =>
            this.logger.warn(`Audit log write failed: ${err.message}`),
          );
      }),
    );
  }
}
