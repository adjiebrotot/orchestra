import { drumPart, RHYTHM_CHANNEL } from './drum-map.ts';
import { MAX_PLAYERS } from './players.ts';
import { programPlace, sectionByPitch } from './program-map.ts';
import { runAll } from './steps.ts';
import type { Steps } from './steps.ts';
import type { ProgramPlace } from './program-map.ts';
import type { Note, Timeline } from './timeline.ts';
import { SECTION_ORDER } from './types.ts';
import type { Seat, SectionId } from './types.ts';

type NotePlace = Exclude<ProgramPlace, { readonly kind: 'channel' }>;

const STRINGS: NotePlace = { kind: 'divided', bands: 'strings' };

export type SeatPlan = Omit<Seat, 'playerCount'>;

/** Design 3.7. */
export interface Seating {
  /** Ordered by `SECTION_ORDER`, then by the first `(port, channel)`. */
  readonly seats: readonly SeatPlan[];
  /** Index into `seats` for each note of `Timeline.notes`, including sound-only notes. */
  readonly noteSeats: readonly number[];
}

/**
 * Assigns each note a section and a seat keyed by `(port, channel, section)` (design 3.5 to 3.7).
 * Above 60 seats with players, the smallest seats move to the sound-only seat.
 */
export function assignSeats(timeline: Timeline): Seating {
  return runAll(assignSeatsSteps(timeline));
}

/** Like {@link assignSeats}, in steps (design 7.2). */
export function* assignSeatsSteps(timeline: Timeline): Steps<Seating> {
  const notes = timeline.notes;
  const mapped = noteSections(notes);
  yield;
  const channelKeys = notes.map((note, i) => seatKey(note, mapped[i] ?? 'sound-only'));
  yield;
  const mergedKeys =
    timeline.format === 1 ? mergeArticulations(notes, mapped, channelKeys) : channelKeys;
  yield;
  const { keys, sections } = limitSeats(notes, mapped, mergedKeys);
  yield;
  const ordered = orderSeats(groupSeats(notes, sections, keys));
  const seatOfKey = new Map(ordered.map((item, i) => [item.key, i]));
  const counts = new Map<SectionId, number>();
  const seats = ordered.map(({ group }): SeatPlan => {
    const indexInSection = counts.get(group.section) ?? 0;
    counts.set(group.section, indexInSection + 1);
    return {
      section: group.section,
      sources: [...group.sources]
        .toSorted((a, b) => a - b)
        .map((synthChannel) => ({
          port: Math.floor(synthChannel / 16),
          channel: synthChannel % 16,
        })),
      indexInSection,
      programs: group.programs,
      kits: group.kits,
    };
  });
  return { seats, noteSeats: keys.map((key) => seatOfKey.get(key) ?? 0) };
}

interface SeatGroup {
  readonly section: SectionId;
  /** `port * 16 + channel`. */
  readonly sources: Set<number>;
  /** In the order of first use. */
  readonly programs: number[];
  /** In the order of first use. */
  readonly kits: number[];
  noteCount: number;
}

interface KeyedGroup {
  readonly key: number;
  readonly group: SeatGroup;
}

function groupSeats(
  notes: readonly Note[],
  sections: readonly SectionId[],
  keys: readonly number[],
): Map<number, SeatGroup> {
  const groups = new Map<number, SeatGroup>();
  notes.forEach((note, i) => {
    const key = keys[i] ?? 0;
    let group = groups.get(key);
    if (!group) {
      group = {
        section: sections[i] ?? 'sound-only',
        sources: new Set(),
        programs: [],
        kits: [],
        noteCount: 0,
      };
      groups.set(key, group);
    }
    group.sources.add(note.port * 16 + note.channel);
    group.noteCount += 1;
    const list = note.channel === RHYTHM_CHANNEL ? group.kits : group.programs;
    if (!list.includes(note.program)) {
      list.push(note.program);
    }
  });
  return groups;
}

function orderSeats(groups: ReadonlyMap<number, SeatGroup>): KeyedGroup[] {
  return [...groups.entries()]
    .map(([key, group]) => ({ key, group, first: Math.min(...group.sources) }))
    .toSorted(
      (a, b) =>
        SECTION_ORDER.indexOf(a.group.section) - SECTION_ORDER.indexOf(b.group.section) ||
        a.first - b.first,
    );
}

interface NoteKeys {
  readonly keys: readonly number[];
  readonly sections: readonly SectionId[];
}

/**
 * Moves the smallest seats above {@link MAX_PLAYERS} to `sound-only` (later seat first on ties,
 * design 3.7).
 */
function limitSeats(
  notes: readonly Note[],
  sections: readonly SectionId[],
  keys: readonly number[],
): NoteKeys {
  const seated = orderSeats(groupSeats(notes, sections, keys)).filter(
    (item) => item.group.section !== 'sound-only',
  );
  const excess = seated.length - MAX_PLAYERS;
  if (excess <= 0) {
    return { keys, sections };
  }
  const moving = new Set(
    seated
      .map((item, order) => ({ key: item.key, order, count: item.group.noteCount }))
      .toSorted((a, b) => a.count - b.count || b.order - a.order)
      .slice(0, excess)
      .map((item) => item.key),
  );
  const soundOnly = -1 - SECTION_ORDER.indexOf('sound-only');
  return {
    keys: keys.map((key) => (moving.has(key) ? soundOnly : key)),
    sections: sections.map((section, i) => (moving.has(keys[i] ?? 0) ? 'sound-only' : section)),
  };
}

/** Sections that merge all channels into one seat (design 3.5, 3.7). */
const ONE_SEAT: ReadonlySet<SectionId> = new Set<SectionId>([
  'piano',
  'harp',
  'timpani',
  'sound-only',
]);

/**
 * Encodes `(port, channel, section)` as one number; {@link ONE_SEAT} sections get negative keys.
 */
function seatKey(note: Note, section: SectionId): number {
  const index = SECTION_ORDER.indexOf(section);
  if (ONE_SEAT.has(section)) {
    return -1 - index;
  }
  return (note.port * 16 + note.channel) * SECTION_ORDER.length + index;
}

/**
 * Merges channels of the same section within one format-1 track (design 3.7). Never merges a
 * rhythm channel with a melodic channel, because their percussion players differ (design 3.8).
 */
function mergeArticulations(
  notes: readonly Note[],
  sections: readonly SectionId[],
  keys: readonly number[],
): number[] {
  const parents = new Map<number, number>();
  const root = (key: number): number => {
    let current = key;
    let parent = parents.get(current);
    while (parent !== undefined) {
      current = parent;
      parent = parents.get(current);
    }
    return current;
  };
  /** The first seat key of each (track, section, rhythm) group. */
  const firsts = new Map<number, number>();
  notes.forEach((note, i) => {
    const section = SECTION_ORDER.indexOf(sections[i] ?? 'sound-only');
    const rhythm = note.channel === RHYTHM_CHANNEL ? 1 : 0;
    const group = (note.track * SECTION_ORDER.length + section) * 2 + rhythm;
    const key = keys[i] ?? 0;
    const first = firsts.get(group);
    if (first === undefined) {
      firsts.set(group, key);
      return;
    }
    const a = root(first);
    const b = root(key);
    if (a !== b) {
      parents.set(Math.max(a, b), Math.min(a, b));
    }
  });
  return keys.map(root);
}

function noteSections(notes: readonly Note[]): SectionId[] {
  const places = channelPlaces(notes);
  return notes.map((note, i) => {
    if (note.channel === RHYTHM_CHANNEL) {
      return drumPart(note.program, note.pitch) === 'timpani' ? 'timpani' : 'percussion';
    }
    const place = places[i] ?? STRINGS;
    return place.kind === 'section' ? place.section : sectionByPitch(place.bands, note.pitch);
  });
}

/**
 * Resolves programs 44 and 45 to the nearest other program on their channel (earlier first, else
 * later). With no other program, it uses the pitch bands of the strings (design 3.5).
 */
function channelPlaces(notes: readonly Note[]): NotePlace[] {
  const places = notes.map((note) => programPlace(note.program));
  const channels = new Map<number, number[]>();
  notes.forEach((note, i) => {
    const synthChannel = note.port * 16 + note.channel;
    const list = channels.get(synthChannel);
    if (list) {
      list.push(i);
    } else {
      channels.set(synthChannel, [i]);
    }
  });
  const resolved = new Map<number, NotePlace>();
  for (const list of channels.values()) {
    for (const order of [list, list.toReversed()]) {
      let other: NotePlace | undefined;
      for (const i of order) {
        const place = places[i];
        if (place && place.kind !== 'channel') {
          other = place;
        } else if (other && !resolved.has(i)) {
          resolved.set(i, other.kind === 'divided' ? STRINGS : other);
        }
      }
    }
  }
  return places.map((place, i) =>
    place.kind === 'channel' ? (resolved.get(i) ?? STRINGS) : place,
  );
}
