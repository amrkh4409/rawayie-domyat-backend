import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { MailService } from './mail.service';

const RESEND_CLIENT = 'RESEND_CLIENT';

@Module({
  providers: [
    {
      provide: RESEND_CLIENT,
      useFactory: (config: ConfigService) => {
        const apiKey = config.get<string>('mail.resendApiKey');
        return new Resend(apiKey);
      },
      inject: [ConfigService],
    },
    {
      provide: MailService,
      useFactory: (resend: Resend, config: ConfigService) => {
        return new MailService(resend, config);
      },
      inject: [RESEND_CLIENT, ConfigService],
    },
  ],
  exports: [MailService],
})
export class MailModule {}
