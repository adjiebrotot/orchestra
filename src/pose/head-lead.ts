import { MathUtils } from 'three';
import { lastAtOrBefore } from './blend.ts';
import { beatLengthAt } from './count-in.ts';
import { HAND_MOTION } from './hand-notes.ts';
import { LOOK_PLAN, overshoot } from './looks.ts';
import type { Passages } from './passages.ts';
import { hashUnit, mixHash } from './random.ts';
import { STRIKE_MOTION } from './strikes.ts';

/**
 * The lead of the head into a phrase (design 5.1): a player with a free head and its hands on the
 * instrument nods a little toward the instrument before the hands start the approach to the first
 * note after a rest, and the head comes back while the phrase runs. A real player looks at the
 * place of the first note before the hands go there.
 */
export const HEAD_LEAD = {
  /** A rest of at least this number of beats before a phrase gives a lead. */
  restBeats: 2,
  /** The seeded size of the nod, in radians. */
  size: { min: 2 * MathUtils.DEG2RAD, max: 4 * MathUtils.DEG2RAD },
  /** The seeded time from the start of the nod to the start of the approach of the hands. */
  leadSec: { min: 0.3, max: 0.5 },
} as const;

/** The seeded lead of the head of one player into its phrases. */
export interface HeadLead {
  /** The song time at which the head starts each lead, sorted. */
  readonly starts: Float64Array;
  /** The first note of the phrase of each lead, in the order of `starts`. */
  readonly entries: Float64Array;
  /** The size of the nod, in radians. */
  readonly size: number;
}

/** The lead of a player with no lead: no phrases. */
export const NO_HEAD_LEAD: HeadLead = {
  starts: new Float64Array(),
  entries: new Float64Array(),
  size: 0,
};

/** The slot of the seeded values of the lead, for {@link mixHash}. */
const LEAD_SLOT = 9;

/**
 * Plans the lead of the head of a keyboard, harp, or percussion player (design 5.1). Each phrase
 * after a rest of at least {@link HEAD_LEAD.restBeats} beats gets a lead, and the first phrase too.
 * The hands of a keyboard or a harp start their approach `HAND_MOTION.moveSec` before the note.
 * A lift of the mallets from rest starts one beat before the note, and at most
 * `STRIKE_MOTION.leadSec` before it.
 *
 * @param passages The passages of the player.
 * @param beats The times of the conducted beats, sorted.
 * @param percussion True for a percussion player.
 * @param seed The seed of the player.
 * @returns The lead.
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

/**
 * Gives the weight of one lead at a song time: the head turns down in `LOOK_PLAN.turnSec` from
 * the start of the lead, and back in the same time from the first note, each with the curve of a
 * look ({@link overshoot}).
 *
 * @param start The start of the lead.
 * @param entry The first note of the phrase.
 * @param time The song time.
 * @returns The weight, about 0 to 1.1.
 */
function leadWeight(start: number, entry: number, time: number): number {
  const turn = LOOK_PLAN.turnSec;
  if (time < start || time > entry + turn) {
    return 0;
  }
  return time < entry ? overshoot((time - start) / turn) : 1 - overshoot((time - entry) / turn);
}

/**
 * Gives the nod of the lead of the head at a song time (design 5.1).
 *
 * @param lead The lead of the player ({@link planHeadLead}).
 * @param time The song time of the note layer of the player.
 * @returns The nod toward the instrument, in radians: 0 out of a lead.
 */
export function headLeadAt(lead: HeadLead, time: number): number {
  const i = lastAtOrBefore(lead.starts, time);
  if (i < 0) {
    return 0;
  }
  const now = leadWeight(lead.starts[i] ?? 0, lead.entries[i] ?? 0, time);
  const before = i > 0 ? leadWeight(lead.starts[i - 1] ?? 0, lead.entries[i - 1] ?? 0, time) : 0;
  return lead.size * Math.max(now, before);
}
