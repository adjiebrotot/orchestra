import { describe, expect, it } from 'vitest';

import type { Score } from '../score/types.ts';
import { demoShotScenes } from './test-shots.ts';
import type { ShotScene } from './test-shots.ts';

const SCENES = await demoShotScenes();

/**
 * The rules of the measure of the entries (design 5.6). The test reads the notes of the score
 * with its own code, so that a change of the entry rule of the planner does not change the
 * measure.
 */
const MEASURE = {
  /** In full bars. */
  restBars: 2,
  restSec: 4,
  passageSec: 8,
  /** The notes of the passage cover this part of that time, or more. */
  passageShare: 0.3,
  /** A cut from this part of a bar before an entry is a cut at the entry. */
  beforeBars: 0.25,
  /** A cut until this part of a bar after an entry is a cut at the entry. */
  afterBars: 1,
} as const;

/** The seats that enter together: within a quarter of a bar of the first one. */
interface EntryEvent {
  /** In song seconds. */
  readonly start: number;
  /** The length of the bar at the start, in seconds. */
  readonly bar: number;
  readonly seats: readonly number[];
}

interface SeatEntry {
  /** In song seconds. */
  readonly start: number;
  readonly seat: number;
}

interface EntryCuts {
  readonly file: string;
  readonly events: number;
  readonly cut: number;
}

/** Counts the full bars in a rest: the downbeats in it, less the bar of its end. */
function fullBars(downbeats: readonly number[], from: number, to: number): number {
  const before = (time: number): number => downbeats.filter((d) => d <= time).length;
  return before(to) - before(from - 1e-9) - 1;
}

function barAt(downbeats: readonly number[], time: number): number {
  const i = Math.max(
    0,
    Math.min(downbeats.filter((d) => d <= time).length - 1, downbeats.length - 2),
  );
  return (downbeats[i + 1] ?? 0) - (downbeats[i] ?? 0);
}

function coveredPart(score: Score, seat: number, from: number, to: number): number {
  const spans = score.notes
    .filter((n) => n.seatIndex === seat && n.endSec > from && n.startSec < to)
    .map((n) => [Math.max(from, n.startSec), Math.min(to, n.endSec)] as const)
    .toSorted((a, b) => a[0] - b[0]);
  let covered = 0;
  let end = from;
  for (const [start, stop] of spans) {
    covered += Math.max(0, stop - Math.max(start, end));
    end = Math.max(end, stop);
  }
  return covered / (to - from);
}

/** The song start counts as the end of a rest. */
function entryEvents(score: Score): EntryEvent[] {
  const m = MEASURE;
  const downbeats = score.beats.filter((b) => b.indexInBar === 0).map((b) => b.timeSec);
  const lastEnd = new Map<number, number>();
  const entries: SeatEntry[] = [];
  for (const note of score.notes) {
    const seat = note.seatIndex;
    if ((score.seats[seat]?.playerCount ?? 0) === 0) {
      continue;
    }
    const end = lastEnd.get(seat) ?? 0;
    const rested =
      note.startSec - end >= m.restSec - 1e-9 &&
      fullBars(downbeats, end, note.startSec) >= m.restBars;
    if (
      rested &&
      coveredPart(score, seat, note.startSec, note.startSec + m.passageSec) >= m.passageShare
    ) {
      entries.push({ start: note.startSec, seat });
    }
    lastEnd.set(seat, Math.max(end, note.endSec));
  }

  const events: EntryEvent[] = [];
  for (const entry of entries.toSorted((a, b) => a.start - b.start || a.seat - b.seat)) {
    const event = events.at(-1);
    if (event && entry.start - event.start <= m.beforeBars * event.bar + 1e-9) {
      events[events.length - 1] = { ...event, seats: [...event.seats, entry.seat] };
    } else {
      events.push({ start: entry.start, bar: barAt(downbeats, entry.start), seats: [entry.seat] });
    }
  }
  return events;
}

function entryCutsOf(scene: ShotScene): EntryCuts {
  const m = MEASURE;
  const { shots } = scene.plan;
  const lastStart = shots.at(-1)?.startSec ?? Infinity;
  const events = entryEvents(scene.score).filter(
    (event) => event.start < lastStart - m.beforeBars * event.bar,
  );
  const cut = events.filter((event) => {
    const shot = shots.find((s) => s.startSec >= event.start - m.beforeBars * event.bar - 1e-6);
    return (
      shot !== undefined &&
      shot.startSec <= event.start + m.afterBars * event.bar + 1e-6 &&
      shot.seats.some((seat) => event.seats.includes(seat))
    );
  }).length;
  return { file: scene.file, events: events.length, cut };
}

describe('the cuts at the entries of the demos (design 5.6)', () => {
  it('cuts to a seat that enters, within one bar, at half of the entries or more', () => {
    const counts = SCENES.map(entryCutsOf);
    const events = counts.reduce((sum, c) => sum + c.events, 0);
    const cut = counts.reduce((sum, c) => sum + c.cut, 0);
    const text = counts.map((c) => `${c.file} ${c.cut}/${c.events}`).join(', ');
    expect(events, text).toBeGreaterThan(80);
    expect(cut / events, text).toBeGreaterThanOrEqual(0.5);
  });
});
