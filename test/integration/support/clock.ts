import { Clock } from '../../../src/shared/time/clock.js';

/** A Monday, so tests book dates relative to a fixed present. */
export const NOW = new Date('2027-03-22T00:00:00Z');

/** A clock that moves only when a test moves it. */
export class TestClock extends Clock {
  private current = NOW;

  override now(): Date {
    return new Date(this.current);
  }

  set(instant: Date | string) {
    this.current = new Date(instant);
  }

  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}
