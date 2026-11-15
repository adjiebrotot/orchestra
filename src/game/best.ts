import type { Level } from './chart.ts';
import type { Grade } from './judge.ts';

/** The key of the best scores in the local storage of the browser (design 2.9). */
const BEST_KEY = 'pawchestra-play-best-v1';

/** The key of the timing offset in the local storage of the browser (design 2.9). */
const OFFSET_KEY = 'pawchestra-play-offset-v1';

/** The best play of one seat at one level. */
export interface BestPlay {
  readonly score: number;
  readonly grade: Grade;
}

/** The best plays by {@link bestKey}. */
export type BestTable = Map<string, BestPlay>;

/** The grades, for the check of a stored value. */
const GRADES: readonly Grade[] = ['S', 'A', 'B', 'C', 'D'];

/**
 * Gives the key of one part of one piece at one level.
 *
 * @param piece The demo.
 * @param part The key of the part: `all` for the whole orchestra, else the seat.
 * @param level The level.
 * @returns The key.
 */
export function bestKey(piece: string, part: string, level: Level): string {
  return `${piece}|${part}|${level}`;
}

/**
 * Reads the best plays from the local storage. A private window or a blocked storage gives none,
 * and the game still works (design 2.7, 2.9).
 *
 * @param storage The local storage, or `null`.
 * @returns The best plays.
 */
export function readBest(storage: Storage | null): BestTable {
  const table: BestTable = new Map();
  let parsed: unknown;
  try {
    parsed = JSON.parse(storage?.getItem(BEST_KEY) ?? '{}');
  } catch {
    return table;
  }
  if (!(parsed instanceof Object) || Array.isArray(parsed)) {
    return table;
  }
  // The local storage is an I/O boundary: each value is checked before it goes into the table.
  for (const [key, value] of Object.entries(parsed)) {
    if (!(value instanceof Object) || !('score' in value) || !('grade' in value)) {
      continue;
    }
    const score = Number(value.score);
    const grade = GRADES.find((name) => name === value.grade);
    if (Number.isFinite(score) && grade) {
      table.set(key, { score, grade });
    }
  }
  return table;
}

/**
 * Writes the best plays into the local storage, if the browser permits it.
 *
 * @param storage The local storage, or `null`.
 * @param table The best plays.
 */
export function writeBest(storage: Storage | null, table: BestTable): void {
  try {
    storage?.setItem(BEST_KEY, JSON.stringify(Object.fromEntries(table)));
  } catch {
    // A full or blocked storage keeps the best plays of this visit only.
  }
}

/**
 * Reads the timing offset of the user, in milliseconds (design 2.9).
 *
 * @param storage The local storage, or `null`.
 * @returns The offset, 0 with no stored value.
 */
export function readOffset(storage: Storage | null): number {
  try {
    const value = Number(storage?.getItem(OFFSET_KEY) ?? 0);
    return Number.isFinite(value) ? Math.max(-150, Math.min(150, value)) : 0;
  } catch {
    return 0;
  }
}

/**
 * Writes the timing offset of the user.
 *
 * @param storage The local storage, or `null`.
 * @param offsetMs The offset, in milliseconds.
 */
export function writeOffset(storage: Storage | null, offsetMs: number): void {
  try {
    storage?.setItem(OFFSET_KEY, String(offsetMs));
  } catch {
    // A blocked storage keeps the offset of this visit only.
  }
}

/**
 * Gives the local storage of the window, or `null` when the browser blocks it.
 *
 * @param host The window.
 * @returns The storage, or `null`.
 */
export function localStorageOf(host: Window): Storage | null {
  try {
    return host.localStorage;
  } catch {
    return null;
  }
}
