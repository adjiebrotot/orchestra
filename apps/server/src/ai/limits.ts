import { createHmac } from 'node:crypto';

import { and, count, eq, gte, inArray } from 'drizzle-orm';

import { AI_LIMITS } from '@pawchestra/core/contract/api.ts';
import type { Db } from '../db/client.ts';
import type { AiKeySource } from '../db/schema.ts';
import { aiUsage } from '../db/schema.ts';
import type { ServerEnv } from '../env.ts';

const FREE_SOURCES: readonly AiKeySource[] = ['server', 'fake'];

const MINUTE_MS = 60_000;

/** The counts of the AI requests of one user (design 11.8). */
interface UsageCounts {
  readonly minute: number;
  readonly day: number;
  readonly freeDay: number;
  readonly freeTotal: number;
}

/**
 * Gives the account key of the usage rows (design 11.8). A delete of the account keeps the rows,
 * so a new account with the same address gets the same counts.
 */
export function accountKey(env: ServerEnv, email: string): string {
  return createHmac('sha256', env.authSecret).update(email.trim().toLowerCase()).digest('hex');
}

/** The daily limits count from UTC, so they reset at the same time for each user. */
export function startOfDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** True if the server can serve a request with no key of the user (design 11.8, 10.11). */
export function hasFreeRequests(env: ServerEnv): boolean {
  return env.aiFake || env.aiGatewayKey !== null || env.openRouterKey !== null;
}

function freeLimits(env: ServerEnv): FreeLimits {
  return {
    perDay: env.aiFreePerDay ?? AI_LIMITS.freePerDay,
    totalPerDay: env.aiFreeTotalPerDay ?? AI_LIMITS.freeTotalPerDay,
  };
}

interface FreeLimits {
  readonly perDay: number;
  readonly totalPerDay: number;
}

/** A row counts from the start of its request, so two requests at the same time both count. */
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

/** Gives the free requests that remain today for a user (design 11.8). */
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
