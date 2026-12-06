import type { Seating } from '@pawchestra/core/score/seats.ts';
import { runAll } from '@pawchestra/core/score/steps.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import type { Note, Timeline } from '@pawchestra/core/score/timeline.ts';
import { abcAccidental, abcNoteName, estimateKey, keyInfo, signature, spellPitch } from './key.ts';
import type { KeyInfo } from './key.ts';
import { PAGE_BARS, SCORE_LIMITS, TEMPO_RANGE } from './profile.ts';
import type { Clef, Meter, Transcript } from './types.ts';

/** The pitch that splits a piano or a harp seat into two voices: middle C goes up (11.3). */
const SPLIT_PITCH = 60;

/** A voice whose median pitch is below this key gets the bass clef (design 11.3). */
const BASS_CLEF_PITCH = 60;

/**
 * The triplet grid of a quarter note wins only when the summed distance of its onsets is smaller
 * than that of the sixteenth grid by this share of a quarter note (design 11.3).
 */
const TRIPLET_MARGIN = 0.05;

/** A note that sounds for less than this share of the time to the next onset is staccato. */
const STACCATO_SHARE = 0.5;

/**
 * A bar whose mean tempo differs from the tempo in effect by more than this share starts with a
 * `[Q:]` field (design 11.3).
 */
const TEMPO_STEP = 0.04;

/**
 * The velocity that abcjs plays for each dynamic mark on a beat that is not the first beat
 * (`setDynamics()` of abcjs 6.7.2). The mean velocity of a bar gives the nearest mark.
 */
const VELOCITY_MARKS = [
  ['pp', 35],
  ['p', 50],
  ['mp', 65],
  ['mf', 80],
  ['f', 95],
  ['ff', 110],
] as const;

/** The units of the grid in one whole note: a sixteenth note is 3 units, a triplet eighth 4. */
const UNITS = 48;

/** The units of one quarter note. */
const QUARTER = UNITS / 4;

/** The units of one sixteenth note, the step of the plain grid. */
const SIXTEENTH = UNITS / 16;

/** The units of one triplet eighth note, the step of the triplet grid. */
const TRIPLET = QUARTER / 3;

/** The note values of one written element, in sixteenth notes, the largest first. */
const NOTE_VALUES = [16, 12, 8, 6, 4, 3, 2, 1];

/** The note values of a unit of a meter of the profile (design 11.2). */
const METER_UNITS: ReadonlySet<number> = new Set([2, 4, 8, 16]);

/** The rhythm channel of each port, 0 to 15 (design 3.4). */
const RHYTHM_CHANNEL = 9;

/** The sections whose seats give two voices: the notes from {@link SPLIT_PITCH} up, and below. */
const TWO_STAVES: ReadonlySet<string> = new Set(['piano', 'harp']);

/** One bar of the text, in units of the grid. */
interface TextBar {
  readonly start: number;
  readonly length: number;
  readonly meter: Meter;
}

/** One voice of the transcript before its text. */
interface VoicePlan {
  readonly seat: number;
  readonly id: string;
  readonly name: string;
  readonly clef: Clef;
  readonly program: number;
  readonly percussion: boolean;
  readonly notes: readonly Note[];
}

/** One note of a voice on the grid. */
interface GridNote {
  /** The onset, in units. */
  readonly start: number;
  /** The end, in units. */
  end: number;
  readonly pitch: number;
  readonly velocity: number;
  /** The sounding length in ticks. */
  readonly ticks: number;
  staccato: boolean;
}

/** One window of a quarter note in a bar. Only a full window can take the triplet grid. */
interface GridWindow {
  readonly start: number;
  readonly length: number;
  triplet: boolean;
}

/** One sounding pitch in a segment of a voice. */
interface SegmentPitch {
  readonly pitch: number;
  /** True if a note starts at the segment. */
  readonly attack: boolean;
  readonly staccato: boolean;
}

/** A span of a voice in which the same pitches sound, or a rest. */
interface Segment {
  readonly start: number;
  readonly end: number;
  readonly pitches: readonly SegmentPitch[];
}

/**
 * Writes the score text of a MIDI file (design 11.3). It is a pure function of the timeline and
 * the seats, so a file gives the same text each time.
 *
 * @param timeline The timeline of the file, with the ticks of each note.
 * @param seating The seats of the file, and the seat of each note.
 * @param names The name of each seat, as in the seat list (2.8).
 * @returns The text and the seat of each voice, or `null` for a file above `SCORE_LIMITS`.
 */
export function transcribe(
  timeline: Timeline,
  seating: Seating,
  names: readonly string[],
): Transcript | null {
  return runAll(transcribeSteps(timeline, seating, names));
}

/**
 * Writes the score text of a MIDI file as {@link transcribe} does, in steps (design 7.2). A step
 * writes one voice.
 *
 * @param timeline The timeline of the file, with the ticks of each note.
 * @param seating The seats of the file, and the seat of each note.
 * @param names The name of each seat, as in the seat list (2.8).
 * @returns The steps, which return the transcript or `null`.
 */
export function* transcribeSteps(
  timeline: Timeline,
  seating: Seating,
  names: readonly string[],
): Steps<Transcript | null> {
  const unitTicks = (timeline.ticksPerQuarter * 4) / UNITS;
  const endTick = timeline.notes.reduce((end, note) => Math.max(end, note.endTick), 0);
  const bars = textBars(timeline, endTick / unitTicks);
  const voices = planVoices(timeline, seating, names);
  if (bars.length > SCORE_LIMITS.bars || voices.length > SCORE_LIMITS.voices) {
    return null;
  }

  const key = estimateKey(pitchWeights(timeline.notes));
  const drumKey = keyInfo('C');
  const bodies: string[][] = [];
  for (const voice of voices) {
    yield;
    const windows = gridWindows(bars);
    const notes = gridNotes(voice.notes, bars, windows, unitTicks);
    bodies.push(writeBars(notes, bars, windows, voice.percussion ? drumKey : key));
  }
  const tempos = barTempos(timeline, bars, unitTicks);
  return {
    text: writeText(timeline, key, voices, bars, tempos, bodies),
    seats: voices.map((voice) => voice.seat),
  };
}

/**
 * Gives the bars of the text from the time signatures of the file, from tick 0 (design 11.3). A
 * time signature inside a bar acts from the next bar. A meter that the profile cannot write
 * becomes the same length in sixteenth notes, in parts of at most 12.
 */
function textBars(timeline: Timeline, endUnit: number): TextBar[] {
  const tpq = timeline.ticksPerQuarter;
  const signatures = timeline.timeSignatures;
  const bars: TextBar[] = [];
  let start = 0;
  let next = 0;
  do {
    const tick = (start * tpq * 4) / UNITS;
    while ((signatures[next + 1]?.tick ?? Number.POSITIVE_INFINITY) <= tick + 1e-6) {
      next++;
    }
    const current = signatures[next] ?? { numerator: 4, denominator: 4 };
    for (const meter of profileMeters(current.numerator, current.denominator)) {
      const length = (meter.beats * UNITS) / meter.unit;
      bars.push({ start, length, meter });
      start += length;
    }
  } while (start < endUnit - 1e-6 && bars.length <= SCORE_LIMITS.bars);
  return bars;
}

/** Gives the meters of the profile for one bar of a time signature (design 11.2). */
function profileMeters(numerator: number, denominator: number): Meter[] {
  if (numerator <= 12 && METER_UNITS.has(denominator)) {
    return [{ beats: numerator, unit: denominator }];
  }
  const sixteenths = Math.max(1, Math.round((numerator * 16) / denominator));
  const parts = Math.ceil(sixteenths / 12);
  const meters: Meter[] = [];
  let left = sixteenths;
  for (let part = parts; part > 0; part--) {
    const size = Math.round(left / part);
    meters.push(simpleMeter(size));
    left -= size;
  }
  return meters;
}

/** Writes a length of at most 12 sixteenth notes as a meter with the largest unit. */
function simpleMeter(sixteenths: number): Meter {
  for (const unit of [4, 8]) {
    const beats = (sixteenths * unit) / 16;
    if (Number.isInteger(beats) && beats <= 12) {
      return { beats, unit };
    }
  }
  return { beats: sixteenths, unit: 16 };
}

/** Gives the voices of the seats with notes, in the order of the seats (design 11.3). */
function planVoices(timeline: Timeline, seating: Seating, names: readonly string[]): VoicePlan[] {
  const seatNotes = seating.seats.map((): Note[] => []);
  for (const [i, note] of timeline.notes.entries()) {
    seatNotes[seating.noteSeats[i] ?? 0]?.push(note);
  }
  const counts = new Map<string, number>();
  const voices: VoicePlan[] = [];
  const add = (seat: number, notes: readonly Note[], percussion: boolean): void => {
    const section = seating.seats[seat]?.section ?? 'sound-only';
    if (notes.length === 0) {
      return;
    }
    const prefix = section === 'sound-only' ? 'other' : section;
    const count = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, count);
    const first = notes[0];
    voices.push({
      seat,
      id: `${prefix}${count}`,
      name: cleanName(names[seat] ?? section),
      clef: percussion ? 'perc' : section === 'viola' ? 'alto' : medianClef(notes),
      program: first?.program ?? 0,
      percussion,
      notes,
    });
  };
  for (const [seat, notes] of seatNotes.entries()) {
    const melodic = notes.filter((note) => note.channel !== RHYTHM_CHANNEL);
    const rhythm = notes.filter((note) => note.channel === RHYTHM_CHANNEL);
    if (TWO_STAVES.has(seating.seats[seat]?.section ?? '')) {
      add(
        seat,
        melodic.filter((note) => note.pitch >= SPLIT_PITCH),
        false,
      );
      add(
        seat,
        melodic.filter((note) => note.pitch < SPLIT_PITCH),
        false,
      );
    } else {
      add(seat, melodic, false);
    }
    add(seat, rhythm, true);
  }
  return voices;
}

/** Removes the characters that the profile refuses in a name (design 11.2). */
function cleanName(name: string): string {
  let clean = '';
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    clean += code < 0x20 || code === 0x7f || '<>"'.includes(char) ? ' ' : char;
  }
  return clean.trim();
}

/** Gives the clef of the median pitch of a melodic voice (design 11.3). */
function medianClef(notes: readonly Note[]): Clef {
  const pitches = notes.map((note) => note.pitch).toSorted((a, b) => a - b);
  const median = pitches[Math.floor(pitches.length / 2)] ?? SPLIT_PITCH;
  return median < BASS_CLEF_PITCH ? 'bass' : 'treble';
}

/** Gives the weight of each pitch class: the summed ticks of the melodic notes (design 11.3). */
function pitchWeights(notes: readonly Note[]): number[] {
  const weights = Array.from({ length: 12 }, () => 0);
  for (const note of notes) {
    if (note.channel !== RHYTHM_CHANNEL) {
      const pc = note.pitch % 12;
      weights[pc] = (weights[pc] ?? 0) + Math.max(1, note.endTick - note.startTick);
    }
  }
  return weights;
}

/** Gives the windows of a quarter note of each bar, from the start of the bar. */
function gridWindows(bars: readonly TextBar[]): GridWindow[] {
  const windows: GridWindow[] = [];
  for (const bar of bars) {
    for (let offset = 0; offset < bar.length; offset += QUARTER) {
      const length = Math.min(QUARTER, bar.length - offset);
      windows.push({ start: bar.start + offset, length, triplet: false });
    }
  }
  return windows;
}

/** Finds the window that holds a place, with a binary search. Each place finds a window. */
function windowAt(windows: readonly GridWindow[], place: number): GridWindow {
  let low = 0;
  let high = windows.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((windows[middle]?.start ?? 0) <= place) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return windows[low] ?? { start: 0, length: QUARTER, triplet: false };
}

/** Rounds a place to the grid of its window. */
function snap(window: GridWindow, place: number): number {
  const step = window.triplet ? TRIPLET : SIXTEENTH;
  return window.start + Math.round((place - window.start) / step) * step;
}

/**
 * Puts the notes of a voice on the grid (design 11.3). In each quarter note, the onsets go to the
 * nearer of the sixteenth grid and the triplet grid. The function marks each window of the
 * triplet grid. A note lasts to the next onset when that
 * onset comes within one quarter note, and a short note there is staccato. A note that still
 * sounds at the next onset keeps its length, so that a tie joins it to the next chord.
 */
function gridNotes(
  notes: readonly Note[],
  bars: readonly TextBar[],
  windows: readonly GridWindow[],
  unitTicks: number,
): GridNote[] {
  const last = bars.at(-1);
  const total = last ? last.start + last.length : QUARTER;
  const onsets = new Map<GridWindow, number[]>();
  for (const note of notes) {
    const place = note.startTick / unitTicks;
    const window = windowAt(windows, place);
    const list = onsets.get(window);
    if (list) {
      list.push(place - window.start);
    } else {
      onsets.set(window, [place - window.start]);
    }
  }
  for (const [window, places] of onsets) {
    if (window.length === QUARTER) {
      const plain = places.reduce((sum, p) => sum + distance(p, SIXTEENTH), 0);
      const triplet = places.reduce((sum, p) => sum + distance(p, TRIPLET), 0);
      window.triplet = triplet < plain - TRIPLET_MARGIN * QUARTER;
    }
  }

  const placed = notes.map((note): GridNote => {
    const raw = note.startTick / unitTicks;
    let start = snap(windowAt(windows, raw), raw);
    const lastStep = windowAt(windows, total - 1).triplet ? TRIPLET : SIXTEENTH;
    start = Math.min(start, total - lastStep);
    const startWindow = windowAt(windows, start);
    const step = startWindow.triplet ? TRIPLET : SIXTEENTH;
    const rawEnd = Math.min(note.endTick / unitTicks, total);
    const end = Math.min(total, Math.max(snap(windowAt(windows, rawEnd), rawEnd), start + step));
    return {
      start,
      end,
      pitch: note.pitch,
      velocity: note.velocity,
      ticks: note.endTick - note.startTick,
      staccato: false,
    };
  });

  const starts = [...new Set(placed.map((note) => note.start))].toSorted((a, b) => a - b);
  for (const note of placed) {
    const next = starts[firstAfter(starts, note.start)];
    if (next !== undefined && next - note.start <= QUARTER && note.end <= next) {
      note.staccato = note.ticks < STACCATO_SHARE * (next - note.start) * unitTicks;
      note.end = next;
    }
  }
  return placed.toSorted((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/** Finds the first entry of a rising list above a value, with a binary search. */
function firstAfter(values: readonly number[], value: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((values[middle] ?? 0) > value) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

/** Gives the distance of a place to the nearest point of a grid. */
function distance(place: number, step: number): number {
  return Math.abs(place - Math.round(place / step) * step);
}

/**
 * Cuts a voice into segments: the spans between each onset, each end, each bar line, and each
 * edge of a triplet window. In a segment, the same pitches sound, or the voice rests.
 */
function segments(
  notes: readonly GridNote[],
  bars: readonly TextBar[],
  triplets: readonly GridWindow[],
): Segment[] {
  const windows = triplets;
  const last = bars.at(-1);
  const total = last ? last.start + last.length : QUARTER;
  const edges = new Set<number>([0, total]);
  for (const bar of bars) {
    edges.add(bar.start);
  }
  for (const note of notes) {
    edges.add(note.start).add(note.end);
  }
  for (const window of windows) {
    edges.add(window.start).add(window.start + window.length);
  }
  const sorted = [...edges].filter((edge) => edge <= total).toSorted((a, b) => a - b);

  const result: Segment[] = [];
  let active: GridNote[] = [];
  let next = 0;
  for (const [i, start] of sorted.entries()) {
    const end = sorted[i + 1];
    if (end === undefined) {
      break;
    }
    active = active.filter((note) => note.end > start);
    while (next < notes.length && (notes[next]?.start ?? 0) <= start) {
      const note = notes[next++];
      if (note && note.end > start) {
        active.push(note);
      }
    }
    const pitches = new Map<number, SegmentPitch>();
    for (const note of active) {
      const attack = note.start === start;
      const before = pitches.get(note.pitch);
      if (!before || (attack && !before.attack)) {
        pitches.set(note.pitch, { pitch: note.pitch, attack, staccato: note.staccato });
      }
    }
    const list = [...pitches.values()].toSorted((a, b) => a.pitch - b.pitch);
    result.push({ start, end, pitches: list });
  }
  return result;
}

/** The state of the writer of one voice: the accidentals of the bar and the dynamics. */
interface WriteState {
  readonly key: KeyInfo;
  /** The alteration of each letter of the key signature. */
  readonly alters: readonly number[];
  /** The alteration in effect of each letter and octave in the bar. */
  readonly bar: Map<string, number>;
  /** The mark in effect, or '' before the first note. */
  mark: string;
}

/**
 * Writes the bars of one voice (design 11.3). The elements of a beat stand together, so that
 * abcjs beams them, and a space starts each beat.
 *
 * @returns The text of each bar, with no bar line.
 */
function writeBars(
  notes: readonly GridNote[],
  bars: readonly TextBar[],
  windows: readonly GridWindow[],
  key: KeyInfo,
): string[] {
  const tripletWindows = windows.filter((window) => window.triplet);
  const triplets = new Set(tripletWindows.map((window) => window.start));
  const tripletEnds = new Set([...triplets].map((start) => start + QUARTER));
  const all = segments(notes, bars, tripletWindows);
  const shortHeader = (bars[0]?.length ?? UNITS) < UNITS;
  const state: WriteState = { key, alters: signature(key.fifths), bar: new Map(), mark: '' };
  const texts: string[] = [];
  let index = 0;
  let noteIndex = 0;
  let inTriplet = false;
  for (const bar of bars) {
    state.bar.clear();
    const end = bar.start + bar.length;
    const parts: string[] = [];
    const attacks: GridNote[] = [];
    while (noteIndex < notes.length && (notes[noteIndex]?.start ?? end) < end) {
      const note = notes[noteIndex++];
      if (note) {
        attacks.push(note);
      }
    }
    let pending = attacks.length > 0 ? markOf(attacks) : '';
    if (pending === state.mark) {
      pending = '';
    }
    while (index < all.length && (all[index]?.start ?? end) < end) {
      const segment = all[index];
      const following = all[index + 1];
      index++;
      if (!segment) {
        continue;
      }
      inTriplet = triplets.has(segment.start) || (inTriplet && !tripletEnds.has(segment.start));
      const attacked = segment.pitches.some((pitch) => pitch.attack);
      let decoration = '';
      if (pending !== '' && attacked) {
        decoration = `!${pending}!`;
        state.mark = pending;
        pending = '';
      }
      const pieces = inTriplet
        ? Array.from({ length: (segment.end - segment.start) / TRIPLET }, () => TRIPLET)
        : splitLength(segment.end - segment.start, segment.pitches.length === 0 && shortHeader);
      let place = segment.start;
      for (const [i, piece] of pieces.entries()) {
        const lastPiece = i === pieces.length - 1;
        const text = writeElement(segment, following, piece, inTriplet, lastPiece, state);
        const beat = (place - bar.start) % QUARTER === 0;
        const open = triplets.has(place) ? '(3' : '';
        const lead = i === 0 ? decoration : '';
        const staccato = i === 0 && lastPiece && isStaccato(segment, following) ? '.' : '';
        parts.push(`${beat && parts.length > 0 ? ' ' : ''}${open}${lead}${staccato}${text}`);
        place += piece;
      }
    }
    texts.push(parts.join(''));
  }
  return texts;
}

/**
 * Splits a length in units into note values, the largest first.
 *
 * @param units The length, in units.
 * @param noWhole True to write no whole note. abcjs 6.7.2 gives a whole rest the length of the
 *   meter of the header when that meter is shorter than a whole note, also after a `[M:]` field.
 * @returns The length of each piece, in units.
 */
function splitLength(units: number, noWhole: boolean): number[] {
  const pieces: number[] = [];
  let left = Math.round(units / SIXTEENTH);
  while (left > 0) {
    const value = NOTE_VALUES.find((item) => item <= left && !(noWhole && item === 16)) ?? 1;
    pieces.push(value * SIXTEENTH);
    left -= value;
  }
  return pieces;
}

/** Gives the mark of the mean velocity of the onsets of a bar (design 11.3). */
function markOf(notes: readonly GridNote[]): string {
  const mean = notes.reduce((sum, note) => sum + note.velocity, 0) / notes.length;
  let best: string = VELOCITY_MARKS[0][0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [mark, velocity] of VELOCITY_MARKS) {
    if (Math.abs(velocity - mean) < bestDistance) {
      bestDistance = Math.abs(velocity - mean);
      best = mark;
    }
  }
  return best;
}

/** Tells if a pitch of a segment goes on in the next segment with a tie. */
function tiedOn(pitch: number, following: Segment | undefined): boolean {
  return following?.pitches.some((item) => item.pitch === pitch && !item.attack) ?? false;
}

/** Tells if a segment gets a staccato dot: each onset is staccato, and no pitch goes on. */
function isStaccato(segment: Segment, following: Segment | undefined): boolean {
  const attacks = segment.pitches.filter((pitch) => pitch.attack);
  return (
    attacks.length > 0 &&
    attacks.every((pitch) => pitch.staccato) &&
    !segment.pitches.some((pitch) => tiedOn(pitch.pitch, following))
  );
}

/** Writes one element of a segment: a note, a chord, or a rest, with its length and its ties. */
function writeElement(
  segment: Segment,
  following: Segment | undefined,
  units: number,
  triplet: boolean,
  lastPiece: boolean,
  state: WriteState,
): string {
  const sixteenths = triplet ? 2 : Math.round(units / SIXTEENTH);
  const length = sixteenths === 1 ? '' : String(sixteenths);
  if (segment.pitches.length === 0) {
    return `z${length}`;
  }
  const names = segment.pitches.map((item) => {
    const tie = !lastPiece || tiedOn(item.pitch, following) ? '-' : '';
    return { name: pitchText(item.pitch, state), tie };
  });
  const [single] = names;
  if (single && names.length === 1) {
    return `${single.name}${length}${single.tie}`;
  }
  return `[${names.map((item) => `${item.name}${item.tie}`).join('')}]${length}`;
}

/**
 * Writes one pitch in ABC, with an accidental when the alteration in effect in the bar differs.
 * An accidental acts on the same letter and octave until the end of the bar, as in abcjs.
 */
function pitchText(pitch: number, state: WriteState): string {
  const spelling = spellPitch(pitch, state.key);
  const name = abcNoteName(spelling);
  const now = state.bar.get(name) ?? state.alters[spelling.letter] ?? 0;
  if (now === spelling.alter) {
    return name;
  }
  state.bar.set(name, spelling.alter);
  return `${abcAccidental(spelling.alter)}${name}`;
}

/**
 * Gives the tempo of each bar of the text, in quarter notes for each minute (design 11.3): the
 * tempo at tick 0 for the first bar, then the mean tempo of a bar when it differs from the tempo
 * in effect by more than {@link TEMPO_STEP}.
 */
function barTempos(timeline: Timeline, bars: readonly TextBar[], unitTicks: number): number[] {
  const clamp = (bpm: number): number =>
    Math.min(TEMPO_RANGE.max, Math.max(TEMPO_RANGE.min, Math.round(bpm)));
  const map = timeline.tempoMap;
  let current = clamp(60_000_000 / map.tempoAt(0));
  return bars.map((bar, i) => {
    const seconds =
      map.toSeconds((bar.start + bar.length) * unitTicks) - map.toSeconds(bar.start * unitTicks);
    const mean = seconds > 0 ? clamp(((bar.length / QUARTER) * 60) / seconds) : current;
    if (i > 0 && Math.abs(mean - current) > TEMPO_STEP * current) {
      current = mean;
    }
    return current;
  });
}

/** Writes the full score text: the header and the systems of {@link PAGE_BARS} bars. */
function writeText(
  timeline: Timeline,
  key: KeyInfo,
  voices: readonly VoicePlan[],
  bars: readonly TextBar[],
  tempos: readonly number[],
  bodies: readonly (readonly string[])[],
): string {
  const first = bars[0]?.meter ?? { beats: 4, unit: 4 };
  const lines = [
    'X:1',
    `T:${cleanName(timeline.sequenceName)}`,
    `M:${first.beats}/${first.unit}`,
    'L:1/16',
    `Q:1/4=${tempos[0] ?? 120}`,
    `K:${key.name}`,
  ];
  for (const voice of voices) {
    lines.push(`V:${voice.id} name="${voice.name}" clef=${voice.clef}`);
    if (voice.percussion) {
      lines.push('%%MIDI channel 10', `%%MIDI program ${voice.program}`);
    } else {
      lines.push(`%%MIDI program ${voice.program}`);
    }
  }
  for (let start = 0; start < bars.length; start += PAGE_BARS) {
    const end = Math.min(bars.length, start + PAGE_BARS);
    lines.push(`% bars ${start + 1}-${end}`);
    for (const [v, voice] of voices.entries()) {
      const cells: string[] = [];
      for (let b = start; b < end; b++) {
        const bar = bars[b];
        const before = bars[b - 1];
        const fields: string[] = [];
        if (voice.percussion && b === start) {
          fields.push('[K:C]');
        }
        if (
          bar &&
          before &&
          (bar.meter.beats !== before.meter.beats || bar.meter.unit !== before.meter.unit)
        ) {
          fields.push(`[M:${bar.meter.beats}/${bar.meter.unit}]`);
        }
        if (v === 0 && b > 0 && tempos[b] !== tempos[b - 1]) {
          fields.push(`[Q:1/4=${tempos[b] ?? 120}]`);
        }
        cells.push([...fields, bodies[v]?.[b] ?? ''].join(' ').trim());
      }
      const close = end === bars.length ? ' |]' : ' |';
      lines.push(`[V:${voice.id}] ${cells.join(' | ')}${close}`);
    }
  }
  return `${lines.join('\n')}\n`;
}
