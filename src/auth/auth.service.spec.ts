import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';

describe('AuthService', () => {
  let service: AuthService;

  const prismaMock = {
    user: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    refreshToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const jwtMock = {
    signAsync: jest.fn(),
    verifyAsync: jest.fn(),
    decode: jest.fn(),
  };

  const passwordMock = { hash: jest.fn(), verify: jest.fn() };

  const mailMock = {
    sendVerificationEmail: jest.fn(),
    sendPasswordResetEmail: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: PasswordService, useValue: passwordMock },
        { provide: JwtService, useValue: jwtMock },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              const values: Record<string, string> = {
                'jwt.accessSecret': 'test-access-secret',
                'jwt.refreshSecret': 'test-refresh-secret',
                'jwt.accessExpiresIn': '15m',
                'jwt.refreshExpiresIn': '30d',
                'jwt.emailVerifySecret': 'test-verify-secret',
                'jwt.passwordResetSecret': 'test-reset-secret',
                'jwt.emailVerifyExpiresIn': '24h',
                'jwt.passwordResetExpiresIn': '15m',
              };
              return values[key];
            }),
          },
        },
        { provide: MailService, useValue: mailMock },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('logout', () => {
    it('revokes the refresh token matching the presented token', async () => {
      prismaMock.refreshToken.findUnique.mockResolvedValue({ id: 'rt-1' });
      prismaMock.refreshToken.update.mockResolvedValue({});

      await service.logout('raw-token');

      expect(prismaMock.refreshToken.findUnique).toHaveBeenCalledWith({
        where: { tokenHash: expect.any(String) as string },
        select: { id: true },
      });
      expect(prismaMock.refreshToken.update).toHaveBeenCalledWith({
        where: { id: 'rt-1' },
        data: { revokedAt: expect.any(Date) as Date },
      });
    });

    it('is a no-op when the token is unknown or already rotated', async () => {
      prismaMock.refreshToken.findUnique.mockResolvedValue(null);

      await service.logout('unknown-token');

      expect(prismaMock.refreshToken.update).not.toHaveBeenCalled();
    });
  });

  describe('logoutAll', () => {
    it('revokes every non-revoked refresh token for the user', async () => {
      prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });

      await service.logoutAll('user-1');

      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) as Date },
      });
    });
  });

  describe('verifyEmail', () => {
    const payload = {
      sub: 'user-1',
      email: 'a@b.com',
      tokenType: 'email-verify',
    };

    beforeEach(() => {
      jwtMock.verifyAsync.mockResolvedValue(payload);
    });

    it('sets emailVerifiedAt for a valid token', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
        emailVerifiedAt: null,
      });
      prismaMock.user.update.mockResolvedValue({});

      await service.verifyEmail({ token: 'verify-token' });

      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { emailVerifiedAt: expect.any(Date) as Date },
      });
    });

    it('is idempotent when the email is already verified', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
        emailVerifiedAt: new Date(),
      });

      await service.verifyEmail({ token: 'verify-token' });

      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('rejects a token whose email no longer matches the user', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'changed@b.com',
        emailVerifiedAt: null,
      });

      await expect(
        service.verifyEmail({ token: 'verify-token' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects a tampered/expired token', async () => {
      jwtMock.verifyAsync.mockRejectedValue(new Error('jwt expired'));

      await expect(service.verifyEmail({ token: 'bad-token' })).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('forgotPassword', () => {
    it('signs a reset token and dispatches the email for a valid user', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
        isActive: true,
        isBanned: false,
      });
      jwtMock.signAsync.mockResolvedValue('reset-token');

      await service.forgotPassword({ email: 'a@b.com' });

      expect(jwtMock.signAsync).toHaveBeenCalledWith(
        { sub: 'user-1', email: 'a@b.com', tokenType: 'password-reset' },
        { secret: 'test-reset-secret', expiresIn: '15m' },
      );
      expect(mailMock.sendPasswordResetEmail).toHaveBeenCalledWith(
        'a@b.com',
        'reset-token',
        // No locale hints in the default RequestContext → undefined.
        undefined,
      );
    });

    it('silently does nothing for an unknown email (no enumeration)', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      await service.forgotPassword({ email: 'nobody@b.com' });

      expect(jwtMock.signAsync).not.toHaveBeenCalled();
      expect(mailMock.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('does not send for a banned account', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
        isActive: true,
        isBanned: true,
      });

      await service.forgotPassword({ email: 'a@b.com' });

      expect(mailMock.sendPasswordResetEmail).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    const payload = {
      sub: 'user-1',
      email: 'a@b.com',
      tokenType: 'password-reset',
    };

    beforeEach(() => {
      jwtMock.verifyAsync.mockResolvedValue(payload);
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
      });
      passwordMock.hash.mockResolvedValue('new-hash');
      prismaMock.user.update.mockResolvedValue({});
      prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 2 });
    });

    it('hashes the new password and revokes all refresh tokens atomically', async () => {
      await service.resetPassword({
        token: 'reset-token',
        newPassword: 'new-password-123',
      });

      expect(passwordMock.hash).toHaveBeenCalledWith('new-password-123');
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { passwordHash: 'new-hash' },
      });
      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) as Date },
      });
      expect(prismaMock.$transaction).toHaveBeenCalledWith([
        expect.anything(),
        expect.anything(),
      ]);
    });

    it('rejects a token from the wrong flow', async () => {
      jwtMock.verifyAsync.mockResolvedValue({
        ...payload,
        tokenType: 'email-verify',
      });

      await expect(
        service.resetPassword({ token: 'x', newPassword: 'new-password-123' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(passwordMock.hash).not.toHaveBeenCalled();
    });

    it('rejects a token whose user no longer exists', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      await expect(
        service.resetPassword({ token: 'x', newPassword: 'new-password-123' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
