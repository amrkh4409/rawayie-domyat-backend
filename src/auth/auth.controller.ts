// auth/auth.controller.ts
//
// All /auth endpoints per plan §6.1. Design notes:
//   - register/login/refresh issue the access+refresh+csrf cookies via
//     setAuthCookies(); logout/logout-all clear them.
//   - Every route is protected by the global JwtAuthGuard unless marked
//     @Public() (see auth.module.ts). Public here: register, login, refresh,
//     verify-email, forgot-password, reset-password — all the flows a
//     visitor performs before they HAVE a token.
//   - The four highest-abuse surfaces — login, register, refresh,
//     forgot-password — carry stricter per-IP rate limits via @Throttle()
//     (values in src/config/throttle.config.ts, rationale §4.5).
//   - logout/logout-all are cookie-authenticated state changes, so they also
//     require a matching CSRF header (CsrfGuard, plan §3.6). The public
//     flows do NOT — they are unauthenticated by definition and simply
//     cannot be CSRF-forged into a useful action.
//   - /auth/refresh is @Public() but guarded by RefreshJwtGuard: it must be
//     reachable when the access token is expired, and it authenticates via
//     the refresh_token cookie instead.

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { RefreshJwtGuard } from './guards/refresh-jwt.guard';
import { resolveRequestLocale } from '../common/decorators/locale.decorator';
import {
  clearAuthCookies,
  generateCsrfToken,
  REFRESH_TOKEN_COOKIE,
  setAuthCookies,
} from './cookies';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import {
  AUTH_FORGOT_PASSWORD_THROTTLE,
  AUTH_LOGIN_THROTTLE,
  AUTH_REGISTER_THROTTLE,
  AUTH_REFRESH_THROTTLE,
} from '../config/throttle.config';

// cookie-parser mounts request.cookies; the intersection keeps cookie reads
// typed (unknown) so nothing slips through as an unchecked `any`.
type AuthRequest = Request & { cookies?: Record<string, unknown> };

// OpenAPI security requirement name for the access-token cookie scheme (see
// common/swagger.ts). Access-protected routes accept BOTH transports — bearer
// header (API clients) or the access_token cookie (browser) — so they carry
// @ApiBearerAuth() + @ApiCookieAuth('access_token') as an OR list.
const ACCESS_COOKIE_SECURITY = 'access_token';
const REFRESH_COOKIE_SECURITY = 'refresh_token';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({ default: AUTH_REGISTER_THROTTLE })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Register a new user' })
  @ApiCreatedResponse({
    description: 'User created; access/refresh/csrf cookies set',
  })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Email already registered' })
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, tokens } = await this.authService.register(
      dto,
      this.requestContext(req),
    );
    setAuthCookies(res, { ...tokens, csrfToken: generateCsrfToken() });
    // Tokens ride in cookies; the body carries only the safe user profile.
    return { user };
  }

  @Public()
  @Throttle({ default: AUTH_LOGIN_THROTTLE })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log in with email + password' })
  @ApiOkResponse({ description: 'Logged in; access/refresh/csrf cookies set' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password' })
  @ApiForbiddenResponse({ description: 'Account is banned or deactivated' })
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, tokens } = await this.authService.login(
      dto,
      this.requestContext(req),
    );
    setAuthCookies(res, { ...tokens, csrfToken: generateCsrfToken() });
    return { user };
  }

  @Public()
  @UseGuards(RefreshJwtGuard)
  @Throttle({ default: AUTH_REFRESH_THROTTLE })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate the refresh token' })
  @ApiCookieAuth(REFRESH_COOKIE_SECURITY)
  @ApiOkResponse({ description: 'New access/refresh/csrf cookies set' })
  @ApiUnauthorizedResponse({
    description: 'Invalid/expired/rotated refresh token',
  })
  @Post('refresh')
  async refresh(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken: unknown = req.cookies?.[REFRESH_TOKEN_COOKIE];
    if (typeof refreshToken !== 'string') {
      // RefreshJwtGuard already 401s a cookie-less request in production;
      // this is defense-in-depth in case refresh() is ever invoked without
      // going through the guard.
      throw new UnauthorizedException('Missing refresh token');
    }
    const { user, tokens } = await this.authService.refresh(
      refreshToken,
      this.requestContext(req),
    );
    setAuthCookies(res, { ...tokens, csrfToken: generateCsrfToken() });
    return { user };
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Log out the current device' })
  @ApiNoContentResponse({
    description: 'Refresh token revoked; cookies cleared',
  })
  @Post('logout')
  async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const refreshToken: unknown = req.cookies?.[REFRESH_TOKEN_COOKIE];
    // Idempotent: missing/unknown token is a no-op, and cookies are cleared
    // regardless so the client always ends up logged out.
    if (typeof refreshToken === 'string') {
      await this.authService.logout(refreshToken);
    }
    clearAuthCookies(res);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Log out every device' })
  @ApiNoContentResponse({ description: 'All refresh tokens revoked' })
  @Post('logout-all')
  async logoutAll(
    @CurrentUser() user: JwtPayload,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logoutAll(user.sub);
    clearAuthCookies(res);
  }

  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Confirm an email address' })
  @ApiNoContentResponse({ description: 'Email verified (or already verified)' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Invalid or expired token' })
  @Post('verify-email')
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    await this.authService.verifyEmail(dto);
  }

  @Public()
  @Throttle({ default: AUTH_FORGOT_PASSWORD_THROTTLE })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Request a password-reset email' })
  @ApiNoContentResponse({
    description: 'Reset email dispatched (if account exists)',
  })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @Post('forgot-password')
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Req() req: AuthRequest,
  ): Promise<void> {
    await this.authService.forgotPassword(dto, this.requestContext(req));
  }

  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Set a new password with a reset token' })
  @ApiNoContentResponse({ description: 'Password changed; sessions revoked' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Invalid or expired token' })
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.authService.resetPassword(dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Get the current user profile' })
  @ApiOkResponse({ description: 'Safe profile for the authenticated user' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @Get('me')
  async me(@CurrentUser() user: JwtPayload) {
    return this.authService.getProfile(user.sub);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Change your password' })
  @ApiNoContentResponse({
    description: 'Password changed; all sessions revoked',
  })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Current password is incorrect' })
  @Patch('change-password')
  async changePassword(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ChangePasswordDto,
    @Req() req: AuthRequest,
  ): Promise<void> {
    await this.authService.changePassword(
      user.sub,
      dto,
      this.requestContext(req),
    );
  }

  /**
   * Minimal RequestContext for AuthService: the parts worth recording on a
   * refresh-token row (which device/IP minted it). user-agent may be absent
   * or an array (RFC allows multiples) — normalize to a single string.
   * Locale is resolved from ?locale= query param or Accept-Language header.
   */
  private requestContext(req: AuthRequest) {
    const userAgent = req.headers['user-agent'];
    const resolved = resolveRequestLocale(req);
    return {
      ip: req.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
      locale: typeof resolved === 'string' ? resolved : undefined,
    };
  }
}
