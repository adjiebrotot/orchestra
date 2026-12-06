import type { MixName } from '@pawchestra/audio/output-chain.ts';

/**
 * Mirrors `MIX_BUSES` of `packages/audio/src/output-chain.ts` so the app reads `?mix=` with no
 * audio import (design 6.8).
 */
const MIX_NAMES: readonly MixName[] = ['hall', 'cinematic'];

export const DEFAULT_MIX: MixName = 'hall';

export function isMixName(text: string): text is MixName {
  return MIX_NAMES.some((name) => name === text);
}

/** Reads `?mix=` for listening tests of the two mix presets (design 6.8). */
export function mixOfQuery(search: string): MixName {
  const text = new URLSearchParams(search).get('mix');
  return text !== null && isMixName(text) ? text : DEFAULT_MIX;
}
