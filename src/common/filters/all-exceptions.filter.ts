import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException
        ? exception.getResponse()
        : { message: 'Internal server error' };

    const { message, error } = this.extract(exceptionResponse);

    // Structured log: 5xx at error (with stack trace), 4xx at warn.
    const logCtx = {
      method: request.method,
      url: request.url,
      status,
      err:
        status >= 500 && exception instanceof Error
          ? {
              message: exception.message,
              stack: exception.stack,
              name: exception.name,
            }
          : undefined,
    };

    if (status >= 500) {
      this.logger.error(
        logCtx,
        '%s %s - %d - %s',
        request.method,
        request.url,
        status,
        message,
      );
    } else {
      this.logger.warn(
        logCtx,
        '%s %s - %d - %s',
        request.method,
        request.url,
        status,
        message,
      );
    }

    response.status(status).json({
      statusCode: status,
      message,
      error,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }

  private extract(exceptionResponse: string | object): {
    message: string;
    error: string;
  } {
    if (typeof exceptionResponse === 'string') {
      return { message: exceptionResponse, error: 'Http Exception' };
    }

    const body = exceptionResponse as Record<string, unknown>;
    const rawMessage = body.message;
    const message = Array.isArray(rawMessage)
      ? rawMessage.join(', ')
      : typeof rawMessage === 'string'
        ? rawMessage
        : 'Internal server error';
    const error =
      typeof body.error === 'string' ? body.error : 'Internal Server Error';

    return { message, error };
  }
}
