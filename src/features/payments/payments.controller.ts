import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiReceivePayment } from './payments.docs.js';
import { paymentEventSchema, type PaymentEvent } from './payments.schemas.js';
import { PaymentsService } from './payments.service.js';
import { WebhookSignatureGuard } from './webhook-signature.guard.js';

// The payment provider has no account here: the signature is its credential.
@Public()
@UseGuards(WebhookSignatureGuard)
@Controller('webhooks/payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @HttpCode(200)
  @ApiReceivePayment()
  receive(@Body({ schema: paymentEventSchema }) event: PaymentEvent) {
    return this.paymentsService.receive(event);
  }
}
