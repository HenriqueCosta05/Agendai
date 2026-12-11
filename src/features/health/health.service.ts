import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { problem } from '../../shared/errors/problem.js';

const READY_TIMEOUT_MS = 3_000;

const within = <T>(work: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });

@Injectable()
export class HealthService {
  private checking?: Promise<void>;

  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async assertReady() {
    try {
      await within(this.ping(), READY_TIMEOUT_MS);
    } catch {
      // A hung query must not be what every later caller waits for, after the database is back.
      this.checking = undefined;
      throw problem(503, 'DATABASE_UNAVAILABLE', 'The database does not answer');
    }
  }

  // Anyone may call /ready, so concurrent callers share one query.
  private ping() {
    this.checking ??= this.db
      .execute(sql`SELECT 1`)
      .then(() => undefined)
      .finally(() => (this.checking = undefined));
    return this.checking;
  }
}
