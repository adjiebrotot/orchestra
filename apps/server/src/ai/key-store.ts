import { and, eq } from 'drizzle-orm';

import type { AiKeyInfo, AiProvider } from '@pawchestra/core/contract/api.ts';
import { AI_PROVIDERS } from '@pawchestra/core/contract/api.ts';
import type { Db } from '../db/client.ts';
import { aiKey } from '../db/schema.ts';
import { lastChars, openKey, sealKey } from './keys.ts';

/** Gives the stored AI keys of a user with their last four characters only (design 11.8). */
export async function keyInfos(db: Db, userId: string): Promise<AiKeyInfo[]> {
  const rows = await db
    .select({ provider: aiKey.provider, last4: aiKey.last4 })
    .from(aiKey)
    .where(eq(aiKey.userId, userId));
  return AI_PROVIDERS.flatMap((provider) =>
    rows.filter((row) => row.provider === provider).map((row) => ({ provider, last4: row.last4 })),
  );
}

export async function storeKey(
  db: Db,
  secret: Uint8Array,
  userId: string,
  provider: AiProvider,
  key: string,
): Promise<AiKeyInfo> {
  const sealed = sealKey(secret, userId, provider, key);
  const values = { ...sealed, last4: lastChars(key), updatedAt: new Date() };
  await db
    .insert(aiKey)
    .values({ userId, provider, ...values })
    .onConflictDoUpdate({ target: [aiKey.userId, aiKey.provider], set: values });
  return { provider, last4: values.last4 };
}

export async function removeKey(db: Db, userId: string, provider: AiProvider): Promise<void> {
  await db.delete(aiKey).where(and(eq(aiKey.userId, userId), eq(aiKey.provider, provider)));
}

/** A row that does not open, such as a row of an older secret, counts as no key. */
export async function openedKeys(
  db: Db,
  secret: Uint8Array,
  userId: string,
): Promise<Map<AiProvider, string>> {
  const rows = await db
    .select({ provider: aiKey.provider, nonce: aiKey.nonce, secret: aiKey.secret })
    .from(aiKey)
    .where(eq(aiKey.userId, userId));
  const keys = new Map<AiProvider, string>();
  for (const row of rows) {
    const key = openKey(secret, userId, row.provider, row);
    if (key !== null) {
      keys.set(row.provider, key);
    }
  }
  return keys;
}
