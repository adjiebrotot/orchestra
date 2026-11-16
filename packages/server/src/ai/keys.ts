import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import type { AiProvider } from '../../../../src/library/api.ts';

/** The cipher of the stored AI keys (design 11.8). */
const CIPHER = 'aes-256-gcm';

/** The length of the random nonce of AES-GCM, in bytes. */
const NONCE_BYTES = 12;

/** The length of the authentication tag of AES-GCM, in bytes. */
const TAG_BYTES = 16;

/** The number of characters of a key that a route gives. */
const SHOWN_CHARS = 4;

/** A key that {@link sealKey} encrypted: the columns `nonce` and `secret` of `ai_key`. */
export interface SealedKey {
  /** The random nonce. */
  readonly nonce: Uint8Array;
  /** The encrypted key, and the authentication tag at its end. */
  readonly secret: Uint8Array;
}

/**
 * Gives the additional data of the encryption: the user id and the service. A row then opens
 * only for its own user and service, also when a person copies it to a different row.
 *
 * @param userId The id of the user.
 * @param provider The AI service.
 * @returns The bytes of the additional data.
 */
function additionalData(userId: string, provider: AiProvider): Buffer {
  return Buffer.from(`${userId}\n${provider}`, 'utf8');
}

/**
 * Encrypts the AI key of a user with AES-256-GCM (design 11.8). The nonce is random for each
 * key, and the user id and the service are the additional data.
 *
 * @param secret The 32 bytes of `PAWCHESTRA_KEY_SECRET`.
 * @param userId The id of the user.
 * @param provider The AI service.
 * @param key The API key.
 * @returns The nonce and the encrypted key with its tag.
 */
export function sealKey(
  secret: Uint8Array,
  userId: string,
  provider: AiProvider,
  key: string,
): SealedKey {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, secret, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(additionalData(userId, provider));
  const sealed = Buffer.concat([cipher.update(key, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { nonce: new Uint8Array(nonce), secret: new Uint8Array(sealed) };
}

/**
 * Decrypts the AI key of a user that {@link sealKey} encrypted.
 *
 * @param secret The 32 bytes of `PAWCHESTRA_KEY_SECRET`.
 * @param userId The id of the user.
 * @param provider The AI service.
 * @param sealed The nonce and the encrypted key with its tag.
 * @returns The API key, or `null` when the row does not open: a different secret, user, or
 *   service, or changed bytes.
 */
export function openKey(
  secret: Uint8Array,
  userId: string,
  provider: AiProvider,
  sealed: SealedKey,
): string | null {
  if (sealed.secret.length < TAG_BYTES) {
    return null;
  }

  const body = sealed.secret.subarray(0, sealed.secret.length - TAG_BYTES);
  const tag = sealed.secret.subarray(sealed.secret.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv(CIPHER, secret, sealed.nonce, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(additionalData(userId, provider));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Gives the part of a key that the routes and `Me.keys` show: its last four characters.
 *
 * @param key The API key.
 * @returns The last four characters.
 */
export function lastChars(key: string): string {
  return key.slice(-SHOWN_CHARS);
}
