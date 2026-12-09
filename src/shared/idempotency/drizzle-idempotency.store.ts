import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  IdempotencyStorage,
  type IdempotencyAcquireResult,
  type IdempotencyStore,
  type IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { createHash } from 'node:crypto';
import { idempotencyKeys } from '../database/schema.js';

const now = sql`now()`;
const after = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;
// A key can be longer than a btree index entry may be, so its digest is stored.
const digest = (key: string) => createHash('sha256').update(key).digest('hex');
const live = (key: string) => and(eq(idempotencyKeys.key, digest(key)), gt(idempotencyKeys.expiresAt, now));
const ownedBy = (key: string, owner: string) => and(live(key), eq(idempotencyKeys.owner, owner));

interface Lock {
  key: string;
  owner: string;
  fingerprint: string;
}

/** Records in PostgreSQL, timed by the database clock so every instance agrees on what has expired. */
@Injectable()
export class DrizzleIdempotencyStore implements IdempotencyStore {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, fingerprint: string, lockTtl: number): Promise<IdempotencyAcquireResult> {
    // A record can expire or be released between the two statements, so the pair is tried again.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (await this.take({ key, owner, fingerprint }, lockTtl)) {
        await this.purgeExpired();
        return { state: 'acquired' };
      }
      const found = await this.findLive(key);
      if (found) {
        return found;
      }
    }
    throw new Error('Could not acquire the idempotency key');
  }

  async complete(key: string, owner: string, response: IdempotencyStoredPayload, ttl: number): Promise<boolean> {
    const updated = await this.db
      .update(idempotencyKeys)
      .set({ owner: null, response: { ...response }, expiresAt: after(ttl) })
      .where(ownedBy(key, owner))
      .returning({ key: idempotencyKeys.key });
    return updated.length === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const deleted = await this.db
      .delete(idempotencyKeys)
      .where(ownedBy(key, owner))
      .returning({ key: idempotencyKeys.key });
    return deleted.length === 1;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const updated = await this.db
      .update(idempotencyKeys)
      .set({ expiresAt: after(lockTtl) })
      .where(ownedBy(key, owner))
      .returning({ key: idempotencyKeys.key });
    return updated.length === 1;
  }

  // One statement: inserts a free key or takes over an expired one, so only one concurrent caller wins.
  private async take(lock: Lock, lockTtl: number) {
    const expiresAt = after(lockTtl);
    const taken = await this.db
      .insert(idempotencyKeys)
      .values({ ...lock, key: digest(lock.key), expiresAt })
      .onConflictDoUpdate({
        target: idempotencyKeys.key,
        set: { owner: lock.owner, fingerprint: lock.fingerprint, response: null, expiresAt },
        setWhere: lte(idempotencyKeys.expiresAt, now),
      })
      .returning({ key: idempotencyKeys.key });
    return taken.length === 1;
  }

  private async findLive(key: string): Promise<IdempotencyAcquireResult | undefined> {
    const [row] = await this.db.select().from(idempotencyKeys).where(live(key));
    if (!row) {
      return undefined;
    }
    if (!row.response) {
      return { state: 'in-flight', fingerprint: row.fingerprint };
    }
    const response = row.response as unknown as IdempotencyStoredPayload;
    return { state: 'completed', fingerprint: row.fingerprint, response };
  }

  private async purgeExpired() {
    const expired = this.db
      .select({ key: idempotencyKeys.key })
      .from(idempotencyKeys)
      .where(lte(idempotencyKeys.expiresAt, now))
      .limit(100)
      .for('update', { skipLocked: true });
    await this.db.delete(idempotencyKeys).where(inArray(idempotencyKeys.key, expired));
  }
}
