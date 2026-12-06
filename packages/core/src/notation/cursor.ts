import type { Timeline } from '../score/timeline.ts';
import type { CursorEntry, CursorPlace, ScoreLayout } from './types.ts';

/**
 * Gives each drawn note and rest its start and end in song seconds, sorted by start then voice
 * (design 11.6). Uses the tempo map of `timeline`, so the cursor follows every tempo change.
 */
export function cursorTable(tune: ScoreLayout, timeline: Timeline): CursorEntry[] {
  const wholeTicks = timeline.ticksPerQuarter * 4;
  const seconds = (wholeNotes: number): number =>
    timeline.tempoMap.toSeconds(wholeNotes * wholeTicks);
  const entries = tune.elements.map((element) => {
    const place = (tune.bars[element.bar]?.start ?? 0) + element.offset;
    return {
      startSec: seconds(place),
      endSec: seconds(place + element.length),
      startChar: element.startChar,
      voice: element.voice,
      bar: element.bar,
    };
  });
  let reachSec = 0;
  const table: CursorEntry[] = [];
  for (const entry of entries.toSorted((a, b) => a.startSec - b.startSec || a.voice - b.voice)) {
    reachSec = Math.max(reachSec, entry.endSec);
    table.push({
      startSec: entry.startSec,
      endSec: entry.endSec,
      reachSec,
      startChar: entry.startChar,
      voice: entry.voice,
      bar: entry.bar,
    });
  }
  return table;
}

/** Binary search for the first entry with `value(entry) > limit` (`value` never falls). */
function firstAbove(
  table: readonly CursorEntry[],
  value: (entry: CursorEntry) => number,
  limit: number,
): number {
  let low = 0;
  let high = table.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const entry = table[middle];
    if (entry && value(entry) > limit) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

/**
 * Gives the range of entries that sound at `songSec` (in seconds) and the bar of the last onset
 * (design 11.6).
 */
export function cursorAt(table: readonly CursorEntry[], songSec: number): CursorPlace {
  const first = firstAbove(table, (entry) => entry.reachSec, songSec);
  const end = firstAbove(table, (entry) => entry.startSec, songSec);
  return { first: Math.min(first, end), end, bar: table[end - 1]?.bar ?? 0 };
}
