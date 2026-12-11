import { Injectable, Logger } from '@nestjs/common';
import { NotificationChannel, type Notification } from './notification.js';

/** Stands in for WhatsApp until Sprint 6: it records that a message would go out, and sends nothing. */
@Injectable()
export class WhatsAppMockChannel extends NotificationChannel {
  private readonly logger = new Logger('WhatsAppMock');

  send({ id }: Notification) {
    this.logger.log(JSON.stringify({ event: 'whatsapp_mock', notification_id: id }));
    return Promise.resolve();
  }
}
