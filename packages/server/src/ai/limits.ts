import { createHmac } from 'node:crypto';

import { and, count, eq, gte, inArray } from 'drizzle-orm';

import { AI_LIMITS } from '../../../../src/library/api.ts';
import type { Db } from '../db/client.ts';
import type { AiKeySource } from '../db/schema.ts';
import { aiUsage } from '../db/schema.ts';
import type { ServerEnv } from '../env.ts';

/** The key sources that the free limit counts: the key of the server, and the offline model. */
const FREE_SOURCES: readonly AiKeySource[] = ['server', 'fake'];

/** One minute, in milliseconds. */
const MINUTE_MS = 60_000;

/** The counts of the AI requests of one user, for the limits of design 11.8. */
export interface UsageCounts {
  /** The requests of the account in the last minute, with each key. */
  readonly minute: number;
  /** The requests of the user since the start of the day, with each key. */
  readonly day: number;
  /** The free requests of the user since the start of the day. */
  readonly freeDay: number;
  /** The free requests of all users since the start of the day. */
  readonly freeTotal: number;
}

/**
 * Gives the account key of the usage rows (design 11.8): the HMAC-SHA256 of the email address in
 * lower case, keyed with the secret of the sessions. The limits count the rows of this key. A
 * delete of the account keeps the rows, so a new account with the same address gets the same
 * counts. Only the server can join a key with an address.
 *
 * @param env The settings of the server.
 * @param email The email address of the user.
 * @returns The key, as hex.
 */
export function accountKey(env: ServerEnv, email: string): string {
  return createHmac('sha256', env.authSecret).update(email.trim().toLowerCase()).digest('hex');
}

/**
 * Gives the start of the day of a time in UTC. The daily limits count from this time, so they
 * reset at the same time for each user.
 *
 * @param now The time.
 * @returns The start of its day.
 */
export function startOfDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Tells if the server can serve a request with no key of the user: with an AI key of its own, or
 * with the offline model (design 11.8, 10.11).
 *
 * @param env The settings of the server.
 * @returns True if the free requests are on.
 */
export function hasFreeRequests(env: ServerEnv): boolean {
  return env.aiFake || env.aiGatewayKey !== null || env.openRouterKey !== null;
}

/**
 * Gives the free limits of the settings: `AI_FREE_PER_DAY` and `AI_FREE_TOTAL_PER_DAY`, or the
 * values of `AI_LIMITS`.
 *
 * @param env The settings of the server.
 * @returns The free requests of one user and of all users for each day.
 */
export function freeLimits(env: ServerEnv): FreeLimits {
  return {
    perDay: env.aiFreePerDay ?? AI_LIMITS.freePerDay,
    totalPerDay: env.aiFreeTotalPerDay ?? AI_LIMITS.freeTotalPerDay,
  };
}

/** The free requests of the settings for each day. */
export interface FreeLimits {
  /** The free requests of one user. */
  readonly perDay: number;
  /** The free requests of all users. */
  readonly totalPerDay: number;
}

/**
 * Counts the AI requests of an account key and the free requests of all users. A row counts from
 * the start of its request, so two requests at the same time both count.
 *
 * @param db The database.
 * @param account The account key of the user ({@link accountKey}).
 * @param now The time of the request.
 * @returns The counts.
 */
export async function usageCounts(db: Db, account: string, now: Date): Promise<UsageCounts> {
  const day = startOfDay(now);
  const minuteAgo = new Date(now.getTime() - MINUTE_MS);
  const ofUser = and(eq(aiUsage.accountKey, account), gte(aiUsage.createdAt, day));
  const free = inArray(aiUsage.keySource, [...FREE_SOURCES]);
  const [minute, dayRows, freeDay, freeTotal] = await Promise.all([
    db
      .select({ n: count() })
      .from(aiUsage)
      .where(and(eq(aiUsage.accountKey, account), gte(aiUsage.createdAt, minuteAgo))),
    db.select({ n: count() }).from(aiUsage).where(ofUser),
    db.select({ n: count() }).from(aiUsage).where(and(ofUser, free)),
    db
      .select({ n: count() })
      .from(aiUsage)
      .where(and(gte(aiUsage.createdAt, day), free)),
  ]);
  return {
    minute: minute[0]?.n ?? 0,
    day: dayRows[0]?.n ?? 0,
    freeDay: freeDay[0]?.n ?? 0,
    freeTotal: freeTotal[0]?.n ?? 0,
  };
}

/**
 * Gives the free requests that remain today for a user (`Me.freeLeft`, design 11.8).
 *
 * @param env The settings of the server.
 * @param counts The counts of the user.
 * @returns The number of free requests, or 0 with no free requests on the server.
 */
export function freeLeftOf(env: ServerEnv, counts: UsageCounts): number {
  if (!hasFreeRequests(env)) {
    return 0;
  }
  const limits = freeLimits(env);
  return Math.max(
    0,
    Math.min(limits.perDay - counts.freeDay, limits.totalPerDay - counts.freeTotal),
  );
}
