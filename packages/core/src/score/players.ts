import { drumPart, ORCHESTRA_KIT, PERCUSSION_PARTS, RHYTHM_CHANNEL } from './drum-map.ts';
import type { PercussionPart } from './drum-map.ts';
import { techniqueOf } from './program-map.ts';
import type { SeatPlan, Seating } from './seats.ts';
import { findSoloist } from './soloist.ts';
import type { Steps } from './steps.ts';
import { findVocalSoloists } from './vocal-soloists.ts';
import type { Note, Timeline } from './timeline.ts';
import type { PlayerNote, Seat, SectionCounts, SectionId, SectionSize } from './types.ts';

/** Design 3.8. */
export interface PlayerAssignment {
  /** Independent of the section size setting. */
  readonly orchestral: boolean;
  readonly soloist: number | null;
  readonly vocalSoloists: number | null;
  readonly seats: readonly Seat[];
  /** Sorted by `startSec`. Sound-only notes give none. */
  readonly notes: readonly PlayerNote[];
}

/** The most players for one seat (design 3.8). Other sections have one player. */
const CAPS: ReadonlyMap<SectionId, number> = new Map<SectionId, number>([
  ['violin', 6],
  ['viola', 4],
  ['cello', 4],
  ['contrabass', 3],
  ['flute', 3],
  ['oboe', 3],
  ['clarinet', 3],
  ['bassoon', 3],
  ['horn', 4],
  ['trumpet', 3],
  ['trombone', 3],
  ['tuba', 1],
  ['choir', 8],
]);

/** Base section sizes in an orchestral file (design 3.8). */
const BASE_SIZES: ReadonlyMap<SectionId, number> = new Map<SectionId, number>([
  ['violin', 4],
  ['viola', 3],
  ['cello', 3],
  ['contrabass', 2],
  ['choir', 8],
]);

/**
 * Sections that make a file orchestral. Timpani counts only via {@link hasTimpani} (design 3.8).
 */
const ORCHESTRAL_SECTIONS: ReadonlySet<SectionId> = new Set<SectionId>([
  'flute',
  'oboe',
  'clarinet',
  'bassoon',
  'horn',
  'trumpet',
  'trombone',
  'tuba',
]);

const TIMPANI_PROGRAM = 47;

/** Ensembles and contrabass (design 3.8). */
const ORCHESTRAL_PROGRAMS: ReadonlySet<number> = new Set([43, 44, 45, 48, 49, 50, 51]);

/** The most players for one seat that the panel "Orchestra" can set (design 3.8). */
export const MAX_SEAT_COUNT = 12;

/** Excludes the conductor (design 3.7, 3.8). */
export const MAX_PLAYERS = 60;

/** Overlaps up to this length, in seconds, count as legato or a grace note rather than a chord. */
const OVERLAP_SEC = 0.05;

type Allocation = 'single' | 'drums' | 'parts' | 'divisi' | 'none';

/**
 * Gives each seat its player count and each note its players, in steps (design 3.8, 7.2).
 *
 * @param timeline The notes of the file.
 * @param seating The seats and the seat of each note, from `assignSeats()`.
 * @param sectionSize The value of the setting "Section size" (2.8, 3.8).
 * @param counts The player counts of the panel "Orchestra" (3.8).
 * @returns The steps, which return the seats with their player counts and the player notes.
 */
export function* assignPlayersSteps(
  timeline: Timeline,
  seating: Seating,
  sectionSize: SectionSize,
  counts: SectionCounts = {},
): Steps<PlayerAssignment> {
  const notes = timeline.notes;
  const orchestral = isOrchestral(notes, seating.seats);
  const divisi = sectionSize === 'full' || (sectionSize === 'auto' && orchestral);
  const seatNotes = seating.seats.map((): number[] => []);
  seating.noteSeats.forEach((seat, i) => seatNotes[seat]?.push(i));
  const plans: SeatCount[] = [];
  for (const [s, seat] of seating.seats.entries()) {
    yield;
    plans.push(setCount(planSeat(seat, notes, seatNotes[s] ?? [], divisi), counts));
  }
  yield;
  // The soloist rule runs before the soloist gets its one player, so that it finds a solo line
  // of a string section, which the size rule gives a full section.
  const soloSeats = seating.seats.map((seat, s) => ({
    ...seat,
    playerCount: plans[s]?.count ?? 0,
    voices: plans[s]?.allocation === 'single' ? 1 : (plans[s]?.onePerPart ?? 0),
    perVoice: plans[s]?.allocation === 'parts',
  }));
  const soloNotes = notes.map((note, i) => ({ ...note, seatIndex: seating.noteSeats[i] ?? 0 }));
  // A section with a count of the panel keeps that count, so it has no soloist.
  const free = (seat: number | null): number | null => {
    const section = seat === null ? undefined : seating.seats[seat]?.section;
    return section !== undefined && counts[section] !== undefined ? null : seat;
  };
  const soloist = free(findSoloist(soloSeats, soloNotes, timeline.durationSec));
  yield;
  const solo = soloist === null ? undefined : plans[soloist];
  if (soloist !== null && solo && solo.count > 1) {
    plans[soloist] = { ...solo, allocation: 'parts', count: 1, onePerPart: 1 };
  }
  // The vocal soloists sing with one singer for each voice, as the choir of "One per part".
  const vocalSoloists = free(findVocalSoloists(soloSeats, soloNotes, timeline.durationSec));
  const vocal = vocalSoloists === null ? undefined : plans[vocalSoloists];
  if (vocalSoloists !== null && vocal) {
    plans[vocalSoloists] = { ...vocal, allocation: 'parts', count: vocal.onePerPart };
  }
  yield;
  const final = removePlayers(plans);
  const players = notes.map((): readonly number[] => []);
  for (const [s, plan] of plans.entries()) {
    yield;
    for (const [i, list] of playersOf(plan, notes, seatNotes[s] ?? [], final[s] ?? 0)) {
      players[i] = list;
    }
  }
  yield;
  const playerNotes: PlayerNote[] = [];
  notes.forEach((note, i) => {
    const seatIndex = seating.noteSeats[i] ?? 0;
    for (const player of players[i] ?? []) {
      playerNotes.push({
        seatIndex,
        player,
        pitch: note.pitch,
        velocity: note.velocity,
        startSec: note.startSec,
        endSec: note.endSec,
        technique: note.channel === RHYTHM_CHANNEL ? 'normal' : techniqueOf(note.program),
        synthChannel: note.synthChannel,
      });
    }
  });
  return {
    orchestral,
    soloist,
    vocalSoloists,
    seats: seating.seats.map((seat, s) => ({ ...seat, playerCount: final[s] ?? 0 })),
    notes: playerNotes,
  };
}

/** GM1 toms map to the timpani seat, but do not make a file orchestral (design 3.8). */
function isOrchestral(notes: readonly Note[], seats: readonly SeatPlan[]): boolean {
  return (
    seats.some((seat) => ORCHESTRAL_SECTIONS.has(seat.section) || hasTimpani(seat)) ||
    notes.some((note) => note.channel !== RHYTHM_CHANNEL && ORCHESTRAL_PROGRAMS.has(note.program))
  );
}

function hasTimpani(seat: SeatPlan): boolean {
  return (
    seat.section === 'timpani' &&
    (seat.programs.includes(TIMPANI_PROGRAM) || seat.kits.includes(ORCHESTRA_KIT))
  );
}

interface SeatCount {
  readonly section: SectionId;
  readonly allocation: Allocation;
  readonly count: number;
  readonly onePerPart: number;
  readonly parts: readonly PercussionPart[];
}

function planSeat(
  seat: SeatPlan,
  notes: readonly Note[],
  indices: readonly number[],
  divisi: boolean,
): SeatCount {
  const section = seat.section;
  const base = { section, onePerPart: 1, parts: [] };
  if (section === 'sound-only') {
    return { ...base, allocation: 'none', count: 0, onePerPart: 0 };
  }
  if (
    seat.sources.some((source) => source.channel === RHYTHM_CHANNEL) &&
    section === 'percussion'
  ) {
    const used = new Set(indices.map((i) => notePart(notes[i])));
    const parts = PERCUSSION_PARTS.filter((part) => used.has(part));
    return { ...base, allocation: 'drums', count: parts.length, onePerPart: parts.length, parts };
  }
  const cap = CAPS.get(section);
  if (cap === undefined) {
    return { ...base, allocation: 'single', count: 1 };
  }
  const onePerPart = Math.min(polyphony(notes, indices), cap);
  const size = BASE_SIZES.get(section);
  if (divisi && size !== undefined) {
    return { ...base, allocation: 'divisi', count: size, onePerPart };
  }
  return { ...base, allocation: 'parts', count: onePerPart, onePerPart };
}

/**
 * Applies the player count of the panel "Orchestra" to the plan of a seat (design 3.8). The count
 * 0 gives the seat no players. A seat of one player or of drum parts keeps its plan for any
 * other count, because its notes go to fixed players. Another seat takes the count: divisi
 * when the count is larger than the count of "One per part", so each player plays.
 *
 * @param plan The plan of the seat after the rules of 3.8.
 * @param counts The player counts of the panel.
 * @returns The plan with the count of the panel.
 */
function setCount(plan: SeatCount, counts: SectionCounts): SeatCount {
  const wanted = counts[plan.section];
  if (wanted === undefined || plan.allocation === 'none') {
    return plan;
  }
  const count = Math.min(MAX_SEAT_COUNT, Math.max(0, Math.round(wanted)));
  if (count === 0) {
    return { ...plan, allocation: 'none', count: 0, onePerPart: 0 };
  }
  if (plan.allocation === 'single' || plan.allocation === 'drums') {
    return plan;
  }
  return {
    ...plan,
    allocation: count > plan.onePerPart ? 'divisi' : 'parts',
    count,
    onePerPart: Math.min(plan.onePerPart, count),
  };
}

function notePart(note: Note | undefined): PercussionPart {
  const part = note ? drumPart(note.program, note.pitch) : 'small-percussion';
  return part === 'timpani' ? 'small-percussion' : part;
}

/** Trims players down to {@link MAX_PLAYERS}, preferring the later seat on ties (design 3.8). */
function removePlayers(plans: readonly SeatCount[]): number[] {
  const counts = plans.map((plan) => plan.count);
  let total = counts.reduce((sum, count) => sum + count, 0);
  const steps: readonly ((plan: SeatCount, count: number) => boolean)[] = [
    (plan, count) => BASE_SIZES.has(plan.section) && count > plan.onePerPart,
    (plan, count) => !BASE_SIZES.has(plan.section) && count > 1,
    (...[, count]) => count > 1,
  ];
  for (const removable of steps) {
    while (total > MAX_PLAYERS) {
      let largest = -1;
      plans.forEach((plan, s) => {
        const count = counts[s] ?? 0;
        if (removable(plan, count) && count >= (counts[largest] ?? 0)) {
          largest = s;
        }
      });
      if (largest < 0) {
        break;
      }
      counts[largest] = (counts[largest] ?? 1) - 1;
      total -= 1;
    }
  }
  return counts;
}

function polyphony(notes: readonly Note[], indices: readonly number[]): number {
  let most = 0;
  for (const { chord, sounding } of chords(notes, indices)) {
    most = Math.max(most, chord.length + sounding.length);
  }
  return most;
}

interface Chord {
  readonly chord: readonly number[];
  readonly sounding: readonly number[];
}

/** Groups notes within {@link OVERLAP_SEC} into chords alongside earlier still-sounding notes. */
function* chords(notes: readonly Note[], indices: readonly number[]): Generator<Chord> {
  let sounding: number[] = [];
  let n = 0;
  while (n < indices.length) {
    const startSec = notes[indices[n] ?? 0]?.startSec ?? 0;
    const chord: number[] = [];
    while (n < indices.length && joins(notes, chord, startSec, indices[n] ?? 0)) {
      chord.push(indices[n] ?? 0);
      n += 1;
    }
    sounding = sounding.filter((i) => (notes[i]?.endSec ?? 0) - startSec > OVERLAP_SEC);
    yield { chord, sounding };
    sounding.push(...chord);
  }
}

function joins(
  notes: readonly Note[],
  chord: readonly number[],
  startSec: number,
  note: number,
): boolean {
  const noteStart = notes[note]?.startSec ?? 0;
  if (chord.length === 0 || noteStart === startSec) {
    return true;
  }
  return (
    noteStart - startSec <= OVERLAP_SEC &&
    chord.every((i) => (notes[i]?.endSec ?? 0) - noteStart > OVERLAP_SEC)
  );
}

function playersOf(
  plan: SeatCount,
  notes: readonly Note[],
  indices: readonly number[],
  count: number,
): Map<number, readonly number[]> {
  const result = new Map<number, readonly number[]>();
  switch (plan.allocation) {
    case 'none':
      break;
    case 'single':
      for (const i of indices) {
        result.set(i, [0]);
      }
      break;
    case 'drums':
      for (const i of indices) {
        const rank = plan.parts.indexOf(notePart(notes[i]));
        result.set(i, [Math.min(Math.max(rank, 0), count - 1)]);
      }
      break;
    case 'parts':
    case 'divisi':
      for (const { chord, sounding } of chords(notes, indices)) {
        // One order and one division for each chord and the earlier notes that sound. Thus two
        // notes of a chord share a player only when the chord and these earlier notes have
        // more notes than players (design 3.8).
        const ranked = byPitch(notes, [...sounding, ...chord]);
        const rank = new Map(ranked.map((i, r) => [i, r]));
        const busy = new Set(sounding.flatMap((i) => result.get(i) ?? []));
        for (const i of byPitch(notes, chord)) {
          const r = rank.get(i) ?? 0;
          const list =
            plan.allocation === 'divisi'
              ? divide(r, ranked.length, count)
              : [freePlayer(r, ranked.length, count, busy)];
          list.forEach((player) => busy.add(player));
          result.set(i, list);
        }
      }
      break;
  }
  return result;
}

function byPitch(notes: readonly Note[], indices: readonly number[]): number[] {
  return indices.toSorted((a, b) => (notes[b]?.pitch ?? 0) - (notes[a]?.pitch ?? 0));
}

/**
 * Picks the player nearest to `rank` that is not in `busy`, preferring the higher player on ties.
 */
function freePlayer(
  rank: number,
  notes: number,
  players: number,
  busy: ReadonlySet<number>,
): number {
  const wanted = notes <= players ? rank : Math.floor((rank * players) / notes);
  for (let distance = 0; distance < players; distance += 1) {
    for (const player of [wanted - distance, wanted + distance]) {
      if (player >= 0 && player < players && !busy.has(player)) {
        return player;
      }
    }
  }
  return wanted;
}

/** Divides `players` across `notes` for divisi, highest note first (design 3.8). */
function divide(rank: number, notes: number, players: number): number[] {
  if (notes > players) {
    return [Math.floor((rank * players) / notes)];
  }
  const size = Math.floor(players / notes);
  const extra = players % notes;
  const first = rank * size + Math.min(rank, extra);
  const length = size + (rank < extra ? 1 : 0);
  return Array.from({ length }, (...[, k]) => first + k);
}
