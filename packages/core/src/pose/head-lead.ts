import { MathUtils } from 'three';
import { lastAtOrBefore } from './blend.ts';
import { beatLengthAt } from './count-in.ts';
import { HAND_MOTION } from './hand-notes.ts';
import { LOOK_PLAN, overshoot } from './looks.ts';
import type { Passages } from './passages.ts';
import { hashUnit, mixHash } from './random.ts';
import { STRIKE_MOTION } from './strikes.ts';

/**
 * The lead of the head into a phrase (design 5.1). A real player looks at the place of the first
 * note before the hands go there.
 */
const HEAD_LEAD = {
  restBeats: 2,
  size: { min: 2 * MathUtils.DEG2RAD, max: 4 * MathUtils.DEG2RAD },
  /** The seeded time from the start of the nod to the start of the approach of the hands. */
  leadSec: { min: 0.3, max: 0.5 },
} as const;

export interface HeadLead {
  /** The song time at which the head starts each lead, sorted. */
  readonly starts: Float64Array;
  /** The first note of the phrase of each lead, in the order of `starts`. */
  readonly entries: Float64Array;
  /** In radians. */
  readonly size: number;
}

export const NO_HEAD_LEAD: HeadLead = {
  starts: new Float64Array(),
  entries: new Float64Array(),
  size: 0,
};

const LEAD_SLOT = 9;

/**
 * Plans the lead of the head of a keyboard, harp, or percussion player (design 5.1). `beats` is
 * sorted.
 */
export function planHeadLead(
  passages: Passages,
  beats: Float64Array,
  percussion: boolean,
  seed: number,
): HeadLead {
  const h = HEAD_LEAD;
  const s = mixHash(seed, LEAD_SLOT);
  const lead = h.leadSec.min + hashUnit(s, 0) * (h.leadSec.max - h.leadSec.min);
  const starts: number[] = [];
  const entries: number[] = [];
  for (const [i, entry] of passages.starts.entries()) {
    const beat = beatLengthAt(beats, entry);
    const end = passages.ends[i - 1];
    if (end !== undefined && entry - end < h.restBeats * beat) {
      continue;
    }
    const approach = percussion ? Math.min(beat, STRIKE_MOTION.leadSec) : HAND_MOTION.moveSec;
    starts.push(entry - approach - lead);
    entries.push(entry);
  }
  return {
    starts: Float64Array.from(starts),
    entries: Float64Array.from(entries),
    size: h.size.min + hashUnit(s, 1) * (h.size.max - h.size.min),
  };
}

function leadWeight(start: number, entry: number, time: number): number {
  const turn = LOOK_PLAN.turnSec;
  if (time < start || time > entry + turn) {
    return 0;
  }
  return time < entry ? overshoot((time - start) / turn) : 1 - overshoot((time - entry) / turn);
}

/** Gives the nod toward the instrument at song time `time`, in radians (design 5.1). */
export function headLeadAt(lead: HeadLead, time: number): number {
  const i = lastAtOrBefore(lead.starts, time);
  if (i < 0) {
    return 0;
  }
  const now = leadWeight(lead.starts[i] ?? 0, lead.entries[i] ?? 0, time);
  const before = i > 0 ? leadWeight(lead.starts[i - 1] ?? 0, lead.entries[i - 1] ?? 0, time) : 0;
  return lead.size * Math.max(now, before);
}
