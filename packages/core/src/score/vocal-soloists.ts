import type { SoloNote, SoloSeat } from './soloist.ts';

/** Thresholds for detecting vocal soloists beside a choir (design 3.8). */
const VOCAL_SOLOISTS_RULE = {
  /** In seconds. */
  stepSec: 0.1,
  voices: 4,
  /** Minimum share of sounding time with no other choir seat sounding. */
  alone: 0.75,
  /** Minimum share of sounding time with a single voice singing alone. */
  solo: 0.3,
} as const;

function countsOf(
  seats: readonly SoloSeat[],
  notes: readonly SoloNote[],
  steps: number,
): Uint8Array[] {
  const counts = seats.map(() => new Uint8Array(steps));
  const step = VOCAL_SOLOISTS_RULE.stepSec;
  for (const note of notes) {
    const count = counts[note.seatIndex];
    if (!count || seats[note.seatIndex]?.section !== 'choir') {
      continue;
    }
    const to = Math.min(steps, Math.round(note.endSec / step));
    for (let i = Math.max(0, Math.round(note.startSec / step)); i < to; i++) {
      count[i] = Math.min(255, (count[i] ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Finds the one choir seat of the vocal soloists, or `null` (design 3.8, 4.5). Without this rule,
 * the soloists of Ode to Joy would sing as 8 penguins in the choir row.
 */
export function findVocalSoloists(
  seats: readonly SoloSeat[],
  notes: readonly SoloNote[],
  durationSec: number,
): number | null {
  const rule = VOCAL_SOLOISTS_RULE;
  const choir = seats.flatMap((s, i) => (s.section === 'choir' && s.playerCount > 0 ? [i] : []));
  if (choir.length < 2) {
    return null;
  }
  const steps = Math.ceil(durationSec / rule.stepSec) + 1;
  const counts = countsOf(seats, notes, steps);
  const found = choir.filter((index) => {
    const own = counts[index];
    if (!own || (seats[index]?.voices ?? 0) > rule.voices) {
      return false;
    }
    let sounding = 0;
    let alone = 0;
    let solo = 0;
    for (let t = 0; t < steps; t++) {
      const count = own[t] ?? 0;
      if (count === 0) {
        continue;
      }
      sounding++;
      if (choir.every((other) => other === index || (counts[other]?.[t] ?? 0) === 0)) {
        alone++;
      }
      if (count === 1) {
        solo++;
      }
    }
    return sounding > 0 && alone >= rule.alone * sounding && solo >= rule.solo * sounding;
  });
  return found.length === 1 ? (found[0] ?? null) : null;
}
