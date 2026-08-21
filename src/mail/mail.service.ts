import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import * as fs from 'fs';
import * as path from 'path';

const TEMPLATES_DIR = path.join(__dirname, 'templates');

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly from: string;
  private readonly frontendUrl: string;
  private readonly isTest: boolean;

  constructor(
    private readonly resend: Resend,
    private readonly config: ConfigService,
  ) {
    this.from = this.config.get<string>('mail.from') ?? 'onboarding@resend.dev';
    this.frontendUrl =
      this.config.get<string>('mail.frontendUrl') ?? 'http://localhost:3000';
    this.isTest = this.config.get<string>('app.nodeEnv') === 'test';
  }

  async sendVerificationEmail(
    to: string,
    token: string,
    locale: string = 'EN',
  ): Promise<void> {
    if (this.isTest) {
      this.logger.log(
        `[email-stub] sendVerificationEmail to=${to} locale=${locale}`,
      );
      this.logger.log(
        `  confirm at: POST /auth/verify-email { "token": "${token}" }`,
      );
      return;
    }

    const actionUrl = `${this.frontendUrl}/verify-email?token=${token}`;
    const html = this.renderTemplate('verify-account', locale, {
      title: locale === 'AR' ? 'تعميد حسابك' : 'Verify Your Account',
      message:
        locale === 'AR' ? 'شكراً لتسجيلك!' : 'Thank you for registering!',
      description:
        locale === 'AR'
          ? 'انقر على الزر أدناه للتعميد على بريدك الإلكتروني وتفعيل حسابك.'
          : 'Click the button below to verify your email address and activate your account.',
      actionUrl,
      actionText: locale === 'AR' ? 'تعميد البريد' : 'Verify Email',
      code: token,
      footer:
        locale === 'AR'
          ? 'إذا لم تقم بإنشاء حساب، يمكنك تجاهل هذا البريد بأمان.'
          : 'If you did not create an account, you can safely ignore this email.',
    });

    const subject =
      locale === 'AR' ? 'تعميد بريدك الإلكتروني' : 'Verify your email address';
    const { error } = await this.resend.emails.send({
      from: this.from,
      to,
      subject,
      html,
    });

    if (error) {
      this.logger.warn(
        `Failed to send verification email to ${to}: ${error.message}`,
      );
    } else {
      this.logger.log(`Verification email sent to ${to} [${locale}]`);
    }
  }

  async sendPasswordResetEmail(
    to: string,
    token: string,
    locale: string = 'EN',
  ): Promise<void> {
    if (this.isTest) {
      this.logger.log(
        `[email-stub] sendPasswordResetEmail to=${to} locale=${locale}`,
      );
      this.logger.log(
        `  reset at: POST /auth/reset-password { "token": "${token}", "newPassword": "..." }`,
      );
      return;
    }

    const actionUrl = `${this.frontendUrl}/reset-password?token=${token}`;
    const html = this.renderTemplate('forgot-password', locale, {
      title:
        locale === 'AR' ? 'إعادة تعيين كلمة المرور' : 'Reset Your Password',
      message:
        locale === 'AR'
          ? 'تم طلب إعادة تعيين كلمة المرور'
          : 'Password reset requested',
      description:
        locale === 'AR'
          ? 'انقر على الزر أدناه لتعيين كلمة مرور جديدة. تنتهي صلاحية هذا الرابط خلال 15 دقيقة.'
          : 'Click the button below to set a new password. This link expires in 15 minutes.',
      actionUrl,
      actionText: locale === 'AR' ? 'إعادة التعيين' : 'Reset Password',
      code: token,
      expiresIn: locale === 'AR' ? '15 دقيقة' : '15 minutes',
      footer:
        locale === 'AR'
          ? 'إذا لم تطلب إعادة تعيين كلمة المرور، يمكنك تجاهل هذا البريد بأمان.'
          : 'If you did not request a password reset, you can safely ignore this email.',
    });

    const subject =
      locale === 'AR' ? 'إعادة تعيين كلمة المرور' : 'Reset your password';
    const { error } = await this.resend.emails.send({
      from: this.from,
      to,
      subject,
      html,
    });

    if (error) {
      this.logger.warn(
        `Failed to send password reset email to ${to}: ${error.message}`,
      );
    } else {
      this.logger.log(`Password reset email sent to ${to} [${locale}]`);
    }
  }

  async sendPasswordChangeConfirmation(
    to: string,
    name: string | null,
    changeTime: string,
    ip?: string,
    locale: string = 'EN',
  ): Promise<void> {
    if (this.isTest) {
      this.logger.log(
        `[email-stub] sendPasswordChangeConfirmation to=${to} locale=${locale}`,
      );
      return;
    }

    const html = this.renderTemplate('change-password', locale, {
      title: locale === 'AR' ? 'تم تغيير كلمة المرور' : 'Password Changed',
      message:
        locale === 'AR'
          ? 'تم تغيير كلمة المرور بنجاح'
          : 'Your password has been changed',
      description:
        locale === 'AR'
          ? 'هذا تعميد على تغيير كلمة المرور بنجاح.'
          : 'This is a confirmation that your password was successfully changed.',
      name,
      changeTime,
      ip,
      footer:
        locale === 'AR'
          ? 'إذا لم تقم بهذا التغيير، يرجى التواصل مع الدعم فوراً.'
          : 'If you did not make this change, please contact support immediately.',
    });

    const subject =
      locale === 'AR'
        ? 'تم تغيير كلمة المرور'
        : 'Your password has been changed';
    const { error } = await this.resend.emails.send({
      from: this.from,
      to,
      subject,
      html,
    });

    if (error) {
      this.logger.warn(
        `Failed to send password change confirmation to ${to}: ${error.message}`,
      );
    } else {
      this.logger.log(`Password change confirmation sent to ${to} [${locale}]`);
    }
  }

  private renderTemplate(
    templateName: string,
    locale: string,
    data: Record<string, unknown>,
  ): string {
    // Try locale-specific template first (e.g. verify-account.ar.hbs),
    // fall back to the default (e.g. verify-account.hbs which is EN).
    const localeKey = locale.toLowerCase();
    let filePath = path.join(TEMPLATES_DIR, `${templateName}.${localeKey}.hbs`);
    if (!fs.existsSync(filePath)) {
      filePath = path.join(TEMPLATES_DIR, `${templateName}.hbs`);
    }

    const raw = fs.readFileSync(filePath, 'utf-8');

    let html = raw;
    for (const [key, value] of Object.entries(data)) {
      const val = value ?? '';
      const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      html = html.replace(regex, String(val));
    }

    // Remove conditionals: {{#if key}}...{{/if}}
    html = html.replace(
      /\{\{#if (\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g,
      (_match, key, block) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access
        return data[key] ? block : '';
      },
    );

    return html;
  }
}
