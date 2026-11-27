import { Inject, Injectable } from '@nestjs/common';
import {
  LocksStorage,
  type LockAcquireResult,
  type LockStore,
} from '@nestjs/locks';
import { and, eq, gt, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { locks } from '../db/schema.js';

// `ttl` from now, on the database's clock: every process agrees on it
const expiresIn = (ttl: number) =>
  sql`clock_timestamp() + ${ttl} * interval '1 millisecond'`;

// The lock on `key`, if `owner` still holds it: checked in the same
// statement that writes, so a takeover can't slip in between
const heldBy = (key: string, owner: string) =>
  and(
    eq(locks.key, key),
    eq(locks.owner, owner),
    gt(locks.expiresAt, sql`clock_timestamp()`),
  );

// The store of @nestjs/locks, in our own Postgres (the package defines the
// contract and ships only an in-memory store). One row per lock key.
@Injectable()
export class DrizzleLockStore implements LockStore {
  constructor(
    @Inject(DRIZZLE) private readonly db: Db,
    storage: LocksStorage,
  ) {
    storage.registerSource(this);
  }

  // One statement: insert the lock, or take over a released or expired one.
  // Of any number of callers racing for a key, exactly one gets a row back.
  async acquire(
    key: string,
    owner: string,
    ttl: number,
  ): Promise<LockAcquireResult> {
    const [row] = await this.db
      .insert(locks)
      .values({
        key,
        owner,
        fencingToken: sql`nextval('locks_fencing_token_seq')`,
        expiresAt: expiresIn(ttl),
      })
      .onConflictDoUpdate({
        target: locks.key,
        // The token grows with every acquisition; the row's own token is the
        // floor, so a sequence that went back can't reissue an old one
        set: {
          owner,
          fencingToken: sql`greatest(nextval('locks_fencing_token_seq'), ${locks.fencingToken} + 1)`,
          expiresAt: expiresIn(ttl),
        },
        setWhere: sql`${locks.owner} is null or ${locks.expiresAt} <= clock_timestamp()`,
      })
      .returning({ fencingToken: locks.fencingToken });
    return row
      ? { acquired: true, fencingToken: row.fencingToken }
      : { acquired: false };
  }

  // The heartbeat: the package calls it every ttl / 3 while a run holds it
  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    const rows = await this.db
      .update(locks)
      .set({ expiresAt: expiresIn(ttl) })
      .where(heldBy(key, owner))
      .returning({ key: locks.key });
    return rows.length === 1;
  }

  // Keeps the row and clears the owner, so the next acquire always takes the
  // update path, whose token is drawn after the row is locked
  async release(key: string, owner: string): Promise<boolean> {
    const rows = await this.db
      .update(locks)
      .set({ owner: null })
      .where(heldBy(key, owner))
      .returning({ key: locks.key });
    return rows.length === 1;
  }
}
