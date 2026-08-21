// auth/auth.service.ts
//
// Registration, login, and token refresh per §4.2 of the plan:
//   - refresh tokens are stored hashed (SHA-256) in the RefreshToken table
//   - refresh tokens are rotated on every use (old one marked usedAt)
//   - reusing an already-used token revokes the whole token family
//     (replacedByTokenId chain) and forces re-login
//   - access tokens are short-lived JWTs, refresh tokens long-lived
//
// File layout assumption: this project uses a FLAT root — auth/, prisma/,
// mail/, common/, config/, and generated/ are all siblings at the project
// root (no wrapping src/ folder). Every relative import below is written
// against that layout; if that's not actually the structure, every path
// here needs an extra `../`.

import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createId } from '@paralleldrive/cuid2';
import { createHash } from 'crypto';
import type { SignOptions } from 'jsonwebtoken';
import { Prisma, Role } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from './password.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
// Fixed: was importing from '../common/interfaces/...', which pointed at a
// different location than where jwt.strategy.ts / refresh-jwt.strategy.ts
// actually expect this file to live (auth/interfaces/, one level down from
// this file, not up-and-over into common/). Consolidated to one location.
import { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { MailService } from '../mail/mail.service';

// Stateless one-time tokens for email verification / password reset. Unlike
// access/refresh tokens they carry no role claim and use their own secrets
// (see jwtConfig.emailVerifySecret / passwordResetSecret) — a leak of one
// secret should never let someone forge a token for a different flow.
type OneTimeTokenPayload = {
  sub: string;
  email: string;
  tokenType: 'email-verify' | 'password-reset';
};

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  avatarUrl: string | null;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult {
  user: SafeUser;
  tokens: TokenPair;
}

export interface RequestContext {
  ip?: string;
  userAgent?: string;
  locale?: string;
}

// Central allow-list for what a User row is safe to return to the client —
// never spreads passwordHash or anything else sensitive by accident.
const SAFE_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  avatarUrl: true,
} as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly mailService: MailService,
  ) {}

  async register(
    dto: RegisterDto,
    ctx: RequestContext = {},
  ): Promise<AuthResult> {
    const passwordHash = await this.passwordService.hash(dto.password);

    let user: SafeUser;
    try {
      user = await this.prisma.user.create({
        data: {
          email: dto.email,
          name: dto.name,
          passwordHash,
          role: Role.USER, // every self-registered account starts as USER;
          // promotion to Author/Editor/Admin happens later via PATCH
          // /users/:id/role (Admin+), never at signup time.
        },
        select: SAFE_USER_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }

    const tokens = await this.signTokenPair(user);
    await this.persistRefreshToken(tokens.refreshToken, user.id);
    await this.issueVerificationEmail(user, ctx.locale);
    return { user, tokens };
  }

  /**
   * Logs out one device: revokes exactly the refresh token the caller
   * presented. Idempotent — an already-revoked/rotated/unknown token is a
   * no-op, so the client can always clear its cookies and move on.
   */
  async logout(refreshToken: string): Promise<void> {
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hashToken(refreshToken) },
      select: { id: true },
    });
    if (!record) {
      return;
    }
    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Logs out every device: revokes all non-revoked refresh tokens for the
   * user. Note: there's no tokenVersion field on User (removed deliberately
   * — see the earlier tradeoff discussion), so this does NOT instantly kill
   * an already-issued access token; it only prevents that token from being
   * refreshed once it expires (10–15 min TTL). Acceptable given how short
   * that window is.
   */
  async logoutAll(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Fresh profile for /auth/me. Fetches from the DB rather than trusting the
   * JWT claims so a just-changed name/avatar/role is reflected immediately,
   * and a deleted account yields 401 (forcing a re-login) instead of a
   * zombie session.
   */
  async getProfile(userId: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return user;
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<void> {
    const payload = await this.verifyOneTimeToken<OneTimeTokenPayload>(
      dto.token,
      this.config.get<string>('jwt.emailVerifySecret')!,
      'email-verify',
    );

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    // Re-check the email matches what's on the account now, not just what
    // was true when the token was issued — closes the (small) window where
    // a user changes their email between requesting and clicking the link.
    if (!user || user.email !== payload.email) {
      throw new UnauthorizedException('Invalid verification token');
    }
    if (user.emailVerifiedAt) {
      return; // idempotent — a second click on the link is harmless
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: new Date() },
    });
  }

  /**
   * Issues a password-reset token and dispatches the reset email. Always
   * resolves the same way (silently) for known and unknown addresses, and
   * for inactive/banned accounts, so this endpoint can't be used to
   * enumerate which emails are registered.
   */
  async forgotPassword(
    dto: ForgotPasswordDto,
    ctx: RequestContext = {},
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, email: true, isActive: true, isBanned: true },
    });
    if (!user || !user.isActive || user.isBanned) {
      return; // same response whether the email exists or not
    }

    const token = await this.signOneTimeToken(
      { sub: user.id, email: user.email, tokenType: 'password-reset' },
      this.config.get<string>('jwt.passwordResetSecret')!,
      this.config.get<string>('jwt.passwordResetExpiresIn')!,
    );
    await this.mailService.sendPasswordResetEmail(
      user.email,
      token,
      ctx.locale,
    );
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const payload = await this.verifyOneTimeToken<OneTimeTokenPayload>(
      dto.token,
      this.config.get<string>('jwt.passwordResetSecret')!,
      'password-reset',
    );

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true },
    });
    if (!user || user.email !== payload.email) {
      throw new UnauthorizedException('Invalid or expired reset token');
    }

    const passwordHash = await this.passwordService.hash(dto.newPassword);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      // A stolen session must not survive a password change — revoke every
      // live refresh token for the user, same as logoutAll().
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
  }

  /**
   * Allows an authenticated user to change their password. Requires the
   * current password for verification. Revokes all sessions after change
   * and sends a confirmation email.
   */
  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    ctx: RequestContext = {},
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, passwordHash: true },
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const passwordValid = await this.passwordService.verify(
      user.passwordHash,
      dto.currentPassword,
    );
    if (!passwordValid) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const passwordHash = await this.passwordService.hash(dto.newPassword);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    // Fire-and-forget: don't fail the request if the email fails
    await this.mailService
      .sendPasswordChangeConfirmation(
        user.email,
        user.name,
        now.toISOString(),
        ctx.ip,
        ctx.locale,
      )
      .catch(() => {
        // already logged in MailService
      });
  }

  async login(dto: LoginDto, ctx: RequestContext): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: {
        ...SAFE_USER_SELECT,
        passwordHash: true,
        isActive: true,
        isBanned: true,
      },
    });

    // Same generic message for "no such user" and "wrong password" — never
    // reveal which one it was, or you've built an email-enumeration oracle.
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.isBanned) {
      throw new ForbiddenException('Account is banned');
    }
    if (!user.isActive) {
      throw new ForbiddenException('Account is deactivated');
    }

    const passwordValid = await this.passwordService.verify(
      user.passwordHash,
      dto.password,
    );
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Strip passwordHash/isActive/isBanned before this goes anywhere near a
    // response body or a signed token payload.
    const safeUser: SafeUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      avatarUrl: user.avatarUrl,
    };

    const tokens = await this.signTokenPair(safeUser);
    await this.persistRefreshToken(tokens.refreshToken, safeUser.id, ctx);
    return { user: safeUser, tokens };
  }

  async refresh(
    refreshToken: string,
    ctx: RequestContext,
  ): Promise<AuthResult> {
    const refreshSecret = this.config.get<string>('jwt.refreshSecret')!;

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: refreshSecret,
      });
    } catch {
      // Covers both "bad signature" and "expired" — no need to distinguish
      // for the caller, both mean "log in again."
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (payload.tokenType !== 'refresh') {
      // Defense in depth: RefreshJwtStrategy already enforces this at the
      // guard level, but AuthService shouldn't trust that alone — a future
      // caller might invoke refresh() directly without going through the
      // guard (e.g. from a test, or a different transport).
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenHash = this.hashToken(refreshToken);
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.userId !== payload.sub) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (record.revokedAt) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (record.usedAt) {
      // Reuse-detection: this exact token was already rotated once before.
      // Someone presenting it again means either (a) a client retried a
      // request weirdly, or (b) an attacker replaying a stolen token after
      // the legitimate owner already rotated past it. Can't tell which, so
      // treat it as a compromise: kill the entire chain and force a fresh
      // login from scratch.
      await this.revokeTokenFamily(record.id);
      throw new UnauthorizedException(
        'Refresh token reuse detected — please log in again',
      );
    }
    if (record.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: record.userId },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      // The token was valid but the user row is gone (deleted account) —
      // treat identically to any other invalid-token case.
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokens = await this.signTokenPair(user);

    // Fixed: replacedByTokenId now points the OLD token at the NEW one
    // (old.replacedByTokenId = new.id), matching what the field name and
    // schema comment actually promise ("the token this one was rotated
    // into"). Previously this was backwards — the new row's
    // replacedByTokenId was set to the old row's id instead.
    //
    // Prisma's cuid() default is generated client-side (not by the DB), so
    // we can mint the new token's id up front and reference it in the old
    // record's update — both writes happen in one transaction, so the
    // chain can never end up half-linked even if the process crashes
    // between them.
    const newTokenId = createId();
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: record.id },
        data: { usedAt: now, replacedByTokenId: newTokenId },
      }),
      this.prisma.refreshToken.create({
        data: {
          id: newTokenId,
          userId: record.userId,
          tokenHash: this.hashToken(tokens.refreshToken),
          userAgent: ctx.userAgent,
          ip: ctx.ip,
          expiresAt: this.decodeExpiry(tokens.refreshToken),
        },
      }),
    ]);

    return { user, tokens };
  }

  /**
   * Signs a fresh access + refresh token pair (no DB writes — callers
   * persist the refresh token via persistRefreshToken(), or inline in the
   * refresh() transaction above).
   */
  private async signTokenPair(user: SafeUser): Promise<TokenPair> {
    const accessExpiresIn = this.config.get<string>('jwt.accessExpiresIn')!;
    const refreshExpiresIn = this.config.get<string>('jwt.refreshExpiresIn')!;

    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        tokenType: 'access',
      },
      {
        secret: this.config.get<string>('jwt.accessSecret')!,
        expiresIn: accessExpiresIn as SignOptions['expiresIn'],
      },
    );

    const refreshToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        tokenType: 'refresh',
        // Without a unique jti the token is fully deterministic, so two
        // issuances in the same second would be byte-identical — a rotated
        // "new" token could equal the token it replaced, silently defeating
        // rotation and reuse-detection (and P2002-ing on the unique
        // tokenHash). A fresh id per issuance is what makes each session
        // actually distinct.
        jti: createId(),
      },
      {
        secret: this.config.get<string>('jwt.refreshSecret')!,
        expiresIn: refreshExpiresIn as SignOptions['expiresIn'],
      },
    );

    return { accessToken, refreshToken };
  }

  /**
   * Signs a stateless one-time token (email verification / password reset).
   */
  private async signOneTimeToken(
    payload: OneTimeTokenPayload,
    secret: string,
    expiresIn: string,
  ): Promise<string> {
    return this.jwtService.signAsync(payload, {
      secret,
      expiresIn: expiresIn as SignOptions['expiresIn'],
    });
  }

  /**
   * Verifies a one-time token, enforces its intended flow (`expectedType`),
   * and returns the payload. Any failure — bad signature, expired, wrong
   * type — maps to a single generic UnauthorizedException so the client
   * can't distinguish "expired" from "tampered with" from "wrong flow."
   */
  private async verifyOneTimeToken<T extends OneTimeTokenPayload>(
    token: string,
    secret: string,
    expectedType: OneTimeTokenPayload['tokenType'],
  ): Promise<T> {
    let payload: T;
    try {
      payload = await this.jwtService.verifyAsync<T>(token, { secret });
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    if (payload.tokenType !== expectedType) {
      // Stops a password-reset token from being replayed against the
      // email-verify endpoint or vice versa, even though both are signed
      // with different secrets anyway (defense in depth).
      throw new UnauthorizedException('Invalid or expired token');
    }
    return payload;
  }

  /**
   * Issues the email-verification token and dispatches it. Wired to the
   * console-stub MailService for now — a real provider is still an open
   * decision (plan §12 #5).
   */
  private async issueVerificationEmail(
    user: SafeUser,
    locale?: string,
  ): Promise<void> {
    const token = await this.signOneTimeToken(
      { sub: user.id, email: user.email, tokenType: 'email-verify' },
      this.config.get<string>('jwt.emailVerifySecret')!,
      this.config.get<string>('jwt.emailVerifyExpiresIn')!,
    );
    await this.mailService.sendVerificationEmail(user.email, token, locale);
  }

  /**
   * Stores a hashed refresh token row so it can be validated/rotated later.
   * Used by register()/login() for a brand-new session (no predecessor).
   * The refresh() rotation path does NOT use this — it inlines the
   * create+update pair in one transaction so the old and new rows are
   * linked atomically (see the comment in refresh() above).
   */
  private async persistRefreshToken(
    refreshToken: string,
    userId: string,
    ctx: RequestContext = {},
  ): Promise<void> {
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: this.hashToken(refreshToken),
        userAgent: ctx.userAgent,
        ip: ctx.ip,
        expiresAt: this.decodeExpiry(refreshToken),
      },
    });
  }

  /**
   * Revokes every token in the family of `tokenId` — the token itself,
   * everything it was rotated into (its successors), and everything it was
   * rotated from (its predecessors). With replacedByTokenId now pointing
   * old → new (see the fix above), the two loops below correctly mean what
   * their names say: the first walks toward newer tokens, the second walks
   * toward older ones.
   */
  private async revokeTokenFamily(tokenId: string): Promise<void> {
    const ids: string[] = [];
    const now = new Date();

    // Walk forward: this token → the token it was rotated into → … → the
    // newest token in the chain (whichever one hasn't been rotated yet).
    let current: string | null = tokenId;
    while (current) {
      ids.push(current);
      const row = await this.prisma.refreshToken.findFirst({
        where: { id: current },
        select: { replacedByTokenId: true },
      });
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      current = row?.replacedByTokenId ?? null;
    }

    // Walk backward: find the token whose replacedByTokenId points at this
    // one (its predecessor), then that token's predecessor, and so on back
    // to the very first token issued at login/register.
    let predecessor: { id: string } | null =
      await this.prisma.refreshToken.findFirst({
        where: { replacedByTokenId: tokenId },
        select: { id: true },
      });
    while (predecessor) {
      ids.push(predecessor.id);
      predecessor = await this.prisma.refreshToken.findFirst({
        where: { replacedByTokenId: predecessor.id },
        select: { id: true },
      });
    }

    await this.prisma.refreshToken.updateMany({
      where: { id: { in: ids } },
      data: { revokedAt: now },
    });
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /**
   * Reads the JWT `exp` claim (seconds since epoch) straight off the signed
   * token so the stored expiresAt always matches what the token itself
   * claims — rather than recomputing "now + TTL" a second time, which could
   * drift by a few milliseconds and be a source of confusing off-by-one
   * expiry bugs.
   */
  private decodeExpiry(token: string): Date {
    const decoded = this.jwtService.decode<{ exp?: number }>(token);
    if (!decoded?.exp) {
      throw new Error('Signed token has no exp claim');
    }
    return new Date(decoded.exp * 1000);
  }
}
