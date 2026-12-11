import { Injectable } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
import { NotificationChannel, type Notification } from './notification.js';

// Below the job's expiry, so a hung server fails the attempt before the queue hands it to another worker.
const SEND_TIMEOUT_MS = 30_000;

@Injectable()
export class EmailChannel extends NotificationChannel {
  constructor(private readonly mailer: Mailer) {
    super();
  }

  async send({ id, recipient, subject, text }: Notification) {
    // The key fixes the Message-ID, so a redelivery can be recognised by the receiving side.
    const signal = AbortSignal.timeout(SEND_TIMEOUT_MS);
    await this.mailer.send({ to: recipient.email, subject, text, idempotencyKey: id, signal });
  }
}
