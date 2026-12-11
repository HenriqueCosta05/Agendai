import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailModule, SmtpTransport } from '@nestjs/mail';
import type { Env } from '../../shared/config/env.schema.js';
import { EmailChannel } from './email.channel.js';
import { NOTIFICATION_CHANNELS, type NotificationChannel } from './notification.js';
import { Notifier } from './notifier.js';
import { ReminderHandler } from './reminder.handler.js';
import { WaitlistOfferHandler } from './waitlist-offer.handler.js';
import { WhatsAppMockChannel } from './whatsapp-mock.channel.js';

const mailOptions = (config: ConfigService<Env, true>) => ({
  transport: new SmtpTransport({
    url: config.get('SMTP_URL', { infer: true }) || 'smtp://127.0.0.1:1025',
    startTls: config.get('SMTP_STARTTLS', { infer: true }),
    timeouts: { connect: '10s', greeting: '10s', command: '10s', data: '20s' },
  }),
  from: config.get('MAIL_FROM', { infer: true }),
  // The queue owns retries, so a failed send fails the job at once.
  retry: false as const,
});

@Module({
  imports: [MailModule.forRootAsync({ inject: [ConfigService], useFactory: mailOptions })],
  providers: [
    EmailChannel,
    WhatsAppMockChannel,
    {
      provide: NOTIFICATION_CHANNELS,
      inject: [EmailChannel, WhatsAppMockChannel],
      useFactory: (...channels: NotificationChannel[]) => channels,
    },
    Notifier,
    ReminderHandler,
    WaitlistOfferHandler,
  ],
  exports: [Notifier],
})
export class NotificationsModule {}
