import type { Timeline } from '@pawchestra/core/score/timeline.ts';
import type { CursorEntry, CursorPlace, ScoreLayout } from './types.ts';

/**
 * Gives each drawn note and rest its start and its end in song seconds (design 11.6). The place
 * of an element is its bar and its offset in the bar, in whole notes. The tick is that place
 * times the ticks of a whole note, and the tempo map of the bytes that play gives the seconds.
 * Thus the cursor follows each tempo change of the sound, also for a played file whose notes are
 * not on the grid.
 *
 * @param tune The layout of the score text, or its tune.
 * @param timeline The timeline of the bytes that play.
 * @returns The entries, sorted by their start, then by their voice.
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

/**
 * Finds the first entry whose value passes a limit, with a binary search.
 *
 * @param table The entries.
 * @param value The value of an entry, which never falls along the table.
 * @param limit The limit.
 * @returns The index of the first entry above the limit, or the length of the table.
 */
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
 * Gives the range of the entries that sound at a song time, and the bar of the last onset
 * (design 11.6). It is a pure function of the table and the song time of `Player.now()`, the
 * clock of the poses. Thus a seek, a pause, and the speed are always correct.
 *
 * @param table The entries of {@link cursorTable}.
 * @param songSec The song time, in seconds.
 * @returns The range and the bar.
 */
export function cursorAt(table: readonly CursorEntry[], songSec: number): CursorPlace {
  const first = firstAbove(table, (entry) => entry.reachSec, songSec);
  const end = firstAbove(table, (entry) => entry.startSec, songSec);
  return { first: Math.min(first, end), end, bar: table[end - 1]?.bar ?? 0 };
}
