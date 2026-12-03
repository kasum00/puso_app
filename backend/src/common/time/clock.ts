/** Injectable clock so tests can control time (expiry, TTLs). */
export abstract class Clock {
  abstract now(): Date
}

export class SystemClock extends Clock {
  now(): Date {
    return new Date()
  }
}
