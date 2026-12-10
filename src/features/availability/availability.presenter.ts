import { isWithinBookingWindow } from '../../shared/time/booking-window.js';
import { toZonedIso } from '../../shared/time/calendar.js';
import type { AvailableSlot, ServiceAvailability } from './availability.calculator.js';

export type AvailabilityView = Omit<ServiceAvailability, 'slots'> & {
  slots: { professionalId: string; startsAt: string; endsAt: string }[];
};

interface Presentation {
  timeZone: string;
  now: Date;
}

const toSlotView = (slot: AvailableSlot, timeZone: string) => ({
  professionalId: slot.professionalId,
  startsAt: toZonedIso(slot.startsAt, timeZone),
  endsAt: toZonedIso(slot.endsAt, timeZone),
});

/** Keeps only the slots that can be booked now, written with the unit's offset. */
export const toAvailabilityView = (
  availability: ServiceAvailability[],
  { timeZone, now }: Presentation,
): AvailabilityView[] =>
  availability.map((service) => ({
    ...service,
    slots: service.slots
      .filter((slot) => isWithinBookingWindow(slot.startsAt, now))
      .map((slot) => toSlotView(slot, timeZone)),
  }));
