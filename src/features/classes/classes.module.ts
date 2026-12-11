import { Module } from '@nestjs/common';
import { AbsencesModule } from '../absences/suspensions.js';
import { ClassClients } from './class-clients.js';
import { ClassSeats } from './class-seats.js';
import { ClassSessionsController } from './class-sessions.controller.js';
import { ClassSessionsRepository } from './class-sessions.repository.js';
import { ClassSessionsService } from './class-sessions.service.js';
import { EnrollmentService } from './enrollment.service.js';
import { OfferExpiryHandler } from './offer-expiry.handler.js';
import { SeatClaim } from './seat-claim.js';
import { WaitlistService } from './waitlist.service.js';

@Module({
  imports: [AbsencesModule],
  controllers: [ClassSessionsController],
  providers: [
    ClassSessionsRepository,
    ClassSessionsService,
    ClassClients,
    ClassSeats,
    SeatClaim,
    EnrollmentService,
    WaitlistService,
    OfferExpiryHandler,
  ],
  exports: [ClassSeats],
})
export class ClassesModule {}
