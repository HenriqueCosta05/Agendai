import { Injectable } from '@nestjs/common';

/** The current time, injected so that every rule that depends on it can be tested at a fixed instant. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}
