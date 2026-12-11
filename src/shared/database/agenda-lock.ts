import { sql } from 'drizzle-orm';
import type { Transaction } from './transaction.js';

// Only prevents deadlocks between overlapping writers; the exclusion constraints prevent the overlap.
export const lockAgenda = (tx: Transaction, professionalId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${professionalId}, 0))`);
