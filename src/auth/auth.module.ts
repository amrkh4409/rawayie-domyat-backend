import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { RefreshJwtStrategy } from './strategies/refresh-jwt.strategy';
import { RefreshJwtGuard } from './guards/refresh-jwt.guard';
import { MailModule } from '../mail/mail.module';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@Module({
  imports: [JwtModule.register({}), MailModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    JwtStrategy,
    RefreshJwtStrategy,
    RefreshJwtGuard,
    // Global authentication: every route requires a valid access token
    // unless it's opted out with @Public(). APP_GUARD registers the guard
    // app-wide no matter which module declares it; it lives here because the
    // 'jwt' Passport strategy it delegates to is provided by this module.
    //
    // Public routes are marked per-route (@Public() on register, login,
    // refresh, forgot/reset-password, and public GET content endpoints), NOT
    // at the AuthController level — that would also expose /auth/me, which
    // must stay protected.
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
  exports: [AuthService, PasswordService, MailModule],
})
export class AuthModule {}
