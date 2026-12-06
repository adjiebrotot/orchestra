import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import type { AiProvider } from '@pawchestra/core/contract/api.ts';

/** The cipher of the stored AI keys (design 11.8). */
const CIPHER = 'aes-256-gcm';

/** In bytes. */
const NONCE_BYTES = 12;

/** In bytes. */
const TAG_BYTES = 16;

const SHOWN_CHARS = 4;

interface SealedKey {
  readonly nonce: Uint8Array;
  /** The encrypted key, and the authentication tag at its end. */
  readonly secret: Uint8Array;
}

/** A row opens only for its own user and service, also when copied to a different row. */
function additionalData(userId: string, provider: AiProvider): Buffer {
  return Buffer.from(`${userId}\n${provider}`, 'utf8');
}

/** Encrypts the AI key of a user with AES-256-GCM (design 11.8). */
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

export function lastChars(key: string): string {
  return key.slice(-SHOWN_CHARS);
}
