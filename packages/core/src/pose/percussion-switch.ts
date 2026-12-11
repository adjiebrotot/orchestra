import { lastAtOrBefore } from './blend.ts';
import type { NoteGroup } from './note-groups.ts';
import { smoothstep } from '../math.ts';
import { STRIKE_MOTION } from './strikes.ts';

/**
 * The MIDI key of the tambourine (design 4.6). The other keys of the player strike the triangle.
 */
export const TAMBOURINE_KEY = 54;

/**
 * The timing of a switch between the triangle and the held tambourine (design 5.3,
 * `docs/reference/percussion-technique.md` 8). The sources give no time for a change, but a
 * common mistake of an orchestrator is too little time for it (Hugill).
 */
const SWITCH_MOTION = {
  /** The paws leave the play place this time after the end of the last note. */
  afterSec: 0.2,
  /** The move of the paws from the play place to the table, and back. */
  reachSec: 0.45,
  /** The time at the table, in which the paws put down one instrument and take the other. */
  stillSec: 0.6,
} as const;

function switchRestSec(): number {
  const m = SWITCH_MOTION;
  return m.afterSec + 2 * m.reachSec + m.stillSec + STRIKE_MOTION.leadSec;
}

/** The switches of a small percussion player (design 5.3). */
export interface SwitchTrack {
  /** The start of the move to the table of each switch, sorted. */
  readonly starts: Float64Array;
  /** 1 for a switch to the tambourine, 0 for a switch to the triangle. */
  readonly tambourine: Uint8Array;
  /** True when the left paw holds the tambourine before the first switch. */
  readonly first: boolean;
}

/**
 * A chord with the triangle strikes the triangle, because the triangle sounds over the tambourine.
 */
export function onlyTambourine(group: NoteGroup): boolean {
  return group.low === TAMBOURINE_KEY && group.high === TAMBOURINE_KEY;
}

export interface InstrumentRun {
  readonly tambourine: boolean;
  /** In seconds. */
  readonly start: number;
  readonly end: number;
  /** True for a run of the tambourine that the left paw holds. */
  readonly held: boolean;
}

/**
 * Finds the runs of one instrument of a small percussion player from `groups`, sorted by start
 * (design 5.3). A tambourine run that is not held plays on the trap table with the tip of the
 * beater, and the left paw keeps the triangle.
 */
export function instrumentRuns(groups: readonly NoteGroup[]): InstrumentRun[] {
  const runs: { tambourine: boolean; start: number; end: number }[] = [];
  for (const g of groups) {
    const tambourine = onlyTambourine(g);
    const last = runs.at(-1);
    if (last && last.tambourine === tambourine) {
      last.end = Math.max(last.end, g.end);
    } else {
      runs.push({ tambourine, start: g.start, end: g.end });
    }
  }
  const least = switchRestSec();
  return runs.map((run, k) => {
    const before = runs[k - 1];
    const after = runs[k + 1];
    const fits =
      (!before || run.start - before.end >= least) && (!after || after.start - run.end >= least);
    return {
      tambourine: run.tambourine,
      start: run.start,
      end: run.end,
      held: run.tambourine && fits,
    };
  });
}

/** Finds the switches of a small percussion player from its runs (design 5.3). */
export function buildSwitchTrack(runs: readonly InstrumentRun[]): SwitchTrack {
  const m = SWITCH_MOTION;
  const length = 2 * m.reachSec + m.stillSec;
  const rows: [number, number][] = [];
  const add = (end: number, start: number, tambourine: boolean): void => {
    const middle = (end + m.afterSec + start - STRIKE_MOTION.leadSec) / 2;
    rows.push([middle - length / 2, tambourine ? 1 : 0]);
  };
  for (const [k, run] of runs.entries()) {
    if (!run.held) {
      continue;
    }
    const before = runs[k - 1];
    const after = runs[k + 1];
    if (before) {
      add(before.end, run.start, true);
    }
    if (after) {
      add(run.end, after.start, false);
    }
  }
  return {
    starts: Float64Array.from(rows, (r) => r[0]),
    tambourine: Uint8Array.from(rows, (r) => r[1]),
    first: runs[0]?.held ?? false,
  };
}

export interface SwitchState {
  /** The weight of the place at the table, from 0 at the play place to 1 at the table. */
  table: number;
  /**
   * The share of the move of the left paw at the table from the place of the instrument that it
   * puts down to the place of the instrument that it takes, from 0 to 1.
   */
  across: number;
  toTambourine: boolean;
  /** The place of the tambourine, the triangle, and the beater: 1 in the paw, 0 on the table. */
  readonly held: Float32Array;
}

export function createSwitchState(): SwitchState {
  return { table: 0, across: 0, toTambourine: false, held: Float32Array.from([0, 1, 1]) };
}

/** Calculates the switch state at `time`, the song time of the note layer (design 5.3). */
export function switchStateAt(track: SwitchTrack, time: number, out: SwitchState): void {
  const { reachSec, stillSec } = SWITCH_MOTION;
  const i = lastAtOrBefore(track.starts, time);
  const start = track.starts[i];
  const tambourineAfter = (k: number): boolean => (k < 0 ? track.first : track.tambourine[k] === 1);
  out.table = 0;
  out.across = 0;
  out.toTambourine = start !== undefined && track.tambourine[i] === 1;
  let tambourine = tambourineAfter(i - 1);
  let triangle = !tambourine;
  if (start !== undefined) {
    const put = start + reachSec;
    const take = put + stillSec;
    const end = take + reachSec;
    if (time < put) {
      out.table = smoothstep((time - start) / reachSec);
    } else if (time < take) {
      out.table = 1;
      out.across = smoothstep((time - put) / stillSec);
      tambourine = false;
      triangle = false;
    } else if (time < end) {
      out.table = smoothstep((end - time) / reachSec);
      tambourine = tambourineAfter(i);
      triangle = !tambourine;
    } else {
      tambourine = tambourineAfter(i);
      triangle = !tambourine;
    }
    if (time >= take) {
      out.across = 1;
    }
  }
  let beater = !tambourineAfter(i - 1);
  if (start !== undefined && time >= start + reachSec + stillSec / 2) {
    beater = !tambourineAfter(i);
  }
  out.held[0] = tambourine ? 1 : 0;
  out.held[1] = triangle ? 1 : 0;
  out.held[2] = beater ? 1 : 0;
}
