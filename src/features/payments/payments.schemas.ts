import { z } from 'zod';

export const paymentEventSchema = z.object({
  id: z.string().regex(/^[\w.:-]{1,200}$/, 'Expected up to 200 letters, digits, _ . : or -'),
  type: z.enum(['payment.succeeded', 'payment.failed']),
  tenantId: z.uuid(),
  bookingId: z.uuid(),
  amountCents: z.number().int().min(0).max(100_000_000),
});
export type PaymentEvent = z.infer<typeof paymentEventSchema>;
