export interface Notification {
  /** The outbox event id: the same value on every redelivery. */
  id: string;
  recipient: { email: string };
  subject: string;
  text: string;
}

/** One way to reach a person. Replacing or adding a channel touches only the module that lists them. */
export abstract class NotificationChannel {
  abstract send(notification: Notification): Promise<void>;
}

export const NOTIFICATION_CHANNELS = Symbol('NOTIFICATION_CHANNELS');
