import { sustainsAfterSeek } from '@pawchestra/core/score/program-map.ts';
import type { SynthEventTable } from './synth-events.ts';

/** The transport state of the processor between two blocks (design 6.4). */
export interface TransportState {
  readonly playing: boolean;
  /** Song seconds at the start of the next block. */
  readonly songSec: number;
  /** Above 0. It stays the same while paused. */
  readonly rate: number;
  /** The index of the next event to send. */
  readonly cursor: number;
  /**
   * The song time of the first sound of a play, while the count-in before it runs (design 6.5).
   * `null` when no start waits.
   */
  readonly startSec: number | null;
}

export type TransportCommand =
  | {
      readonly type: 'play';
      /** The count-in in song seconds (design 6.5). */
      readonly countInSec: number;
    }
  | { readonly type: 'pause' }
  | { readonly type: 'seek'; readonly songSec: number }
  | { readonly type: 'rate'; readonly rate: number };

/** Design 6.6. The app calculates `audible` from the mute and solo rules. */
export interface SeatCommand {
  readonly type: 'seat';
  readonly seatIndex: number;
  readonly audible: boolean;
}

interface TransportActions {
  /** Release all notes. */
  readonly release: boolean;
  /** Reset the synth, then send the events of {@link chaseEvents} at the cursor. */
  readonly chase: boolean;
}

interface CommandResult {
  readonly state: TransportState;
  readonly actions: TransportActions;
  /** True if the command changed the transport, so the processor posts a clock anchor. */
  readonly changed: boolean;
}

export interface BlockPlan {
  readonly state: TransportState;
  /** The first event of the block. */
  readonly from: number;
  /** The index after the last event of the block. */
  readonly to: number;
  /** True if the song ended in this block. The processor then releases all notes and pauses. */
  readonly ended: boolean;
  /**
   * True if this block reaches the start point of a play. The processor then starts the held
   * notes of {@link restartNotes} at `from` again, before the events of the block.
   */
  readonly restartHeld: boolean;
}

/**
 * The synth messages that make the sounding notes agree with the seat audibility flags
 * (design 6.6).
 */
interface AudibilityPlan {
  /** Note ons to end with a note off, in the order of the synth for each key. */
  readonly ends: Int32Array;
  /** Note ons to send, in event order. */
  readonly starts: Int32Array;
  /**
   * The channels whose notes all belong to silent seats. The processor stops all notes of these
   * channels, so that a sustain pedal does not keep them.
   */
  readonly stopChannels: Int32Array;
  /**
   * The other channels with notes of a seat that became silent. A sustain pedal that is down can
   * still hold the ended notes of that seat, so the processor releases the held notes of these
   * channels.
   */
  readonly releaseChannels: Int32Array;
}

export const INITIAL_TRANSPORT: TransportState = {
  playing: false,
  songSec: 0,
  rate: 1,
  cursor: 0,
  startSec: null,
};

const NOTE_OFF = 0x80;

const NOTE_ON = 0x90;

const CONTROL_CHANGE = 0xb0;

const PROGRAM_CHANGE = 0xc0;

const CHANNEL_PRESSURE = 0xd0;

const PITCH_BEND = 0xe0;

/** Controllers whose order matters, so a chase sends each one (bank, data entry, RPN, NRPN). */
const ORDERED_CONTROLLERS = new Set([0, 6, 32, 38, 96, 97, 98, 99, 100, 101, 121]);

/** Controllers that CC 121 (reset all controllers) resets, after RP-015. */
const RESET_BY_CC_121 = [1, 11, 64, 65, 66, 67];

const RESET_ALL_CONTROLLERS = 121;

const NO_ACTIONS: TransportActions = { release: false, chase: false };

/**
 * Finds the index of the first event with `timeSec >= songSec`, or the event count. `timeSec` is
 * in ascending order.
 */
export function eventIndexAt(timeSec: Float64Array, songSec: number): number {
  let low = 0;
  let high = timeSec.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((timeSec[middle] ?? Infinity) < songSec) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** Applies one transport command (design 6.5). `timeSec` is in ascending order. */
export function applyCommand(
  state: TransportState,
  command: TransportCommand,
  timeSec: Float64Array,
  durationSec: number,
): CommandResult {
  switch (command.type) {
    case 'play': {
      if (state.playing) {
        return { state, actions: NO_ACTIONS, changed: false };
      }
      const countIn = command.countInSec > 0 ? command.countInSec : 0;
      if (state.songSec >= durationSec) {
        return {
          state: { ...state, playing: true, songSec: -countIn, cursor: 0, startSec: 0 },
          actions: { release: true, chase: true },
          changed: true,
        };
      }
      return {
        state: {
          ...state,
          playing: true,
          songSec: state.songSec - countIn,
          startSec: state.songSec,
        },
        actions: NO_ACTIONS,
        changed: true,
      };
    }
    case 'pause': {
      if (!state.playing) {
        return { state, actions: NO_ACTIONS, changed: false };
      }
      const { startSec } = state;
      const songSec = startSec !== null && state.songSec < startSec ? startSec : state.songSec;
      return {
        state: { ...state, playing: false, songSec, startSec: null },
        actions: { release: true, chase: false },
        changed: true,
      };
    }
    case 'seek': {
      const songSec = Math.min(Math.max(command.songSec, 0), durationSec);
      return {
        state: {
          ...state,
          songSec,
          cursor: eventIndexAt(timeSec, songSec),
          startSec: state.playing ? songSec : null,
        },
        actions: { release: true, chase: true },
        changed: true,
      };
    }
    case 'rate': {
      if (!(command.rate > 0) || command.rate === state.rate) {
        return { state, actions: NO_ACTIONS, changed: false };
      }
      return { state: { ...state, rate: command.rate }, actions: NO_ACTIONS, changed: true };
    }
  }
}

/**
 * Selects the events of one block before the song time at the block end. `timeSec` is in ascending
 * order, and `blockSec` is in context seconds.
 */
export function planBlock(
  state: TransportState,
  timeSec: Float64Array,
  blockSec: number,
  durationSec: number,
): BlockPlan {
  const from = state.cursor;
  if (!state.playing) {
    return { state, from, to: from, ended: false, restartHeld: false };
  }
  const endSec = state.songSec + blockSec * state.rate;
  const restartHeld = state.startSec !== null && state.startSec < endSec;
  const startSec = restartHeld ? null : state.startSec;
  let to = from;
  while (to < timeSec.length && (timeSec[to] ?? Infinity) < endSec) {
    to += 1;
  }
  // The song ends at the last note off (design 6.5). A later event, such as a pedal up, does not
  // keep the transport in play, because the app pauses at the song length.
  if (endSec >= durationSec && (timeSec[to] ?? Infinity) > durationSec) {
    return {
      state: { ...state, playing: false, songSec: durationSec, cursor: to, startSec: null },
      from,
      to,
      ended: true,
      // The end releases all notes, so a held note that starts again would only click.
      restartHeld: false,
    };
  }
  return {
    state: { ...state, songSec: endSec, cursor: to, startSec },
    from,
    to,
    ended: false,
    restartHeld,
  };
}

/**
 * Lists the event indices, in event order, that restore the channel state at `cursor` after a
 * synth reset (design 6.5). The program changes and the controllers of
 * {@link ORDERED_CONTROLLERS} keep their order. For each other controller, the pitch bend, and
 * the channel pressure, only the last value of each channel remains.
 */
export function chaseEvents(table: SynthEventTable, cursor: number): Int32Array {
  const ordered: number[] = [];
  const last = new Map<string, number>();
  for (let i = 0; i < cursor; i++) {
    const kind = table.kind[i];
    const channel = table.channel[i];
    const data1 = table.data1[i];
    if (kind === PROGRAM_CHANGE) {
      ordered.push(i);
    } else if (kind === CONTROL_CHANGE && data1 !== undefined) {
      if (ORDERED_CONTROLLERS.has(data1)) {
        ordered.push(i);
      } else {
        last.set(`${channel}:${kind}:${data1}`, i);
      }
      if (data1 === RESET_ALL_CONTROLLERS) {
        for (const controller of RESET_BY_CC_121) {
          last.delete(`${channel}:${CONTROL_CHANGE}:${controller}`);
        }
        last.delete(`${channel}:${PITCH_BEND}:0`);
        last.delete(`${channel}:${CHANNEL_PRESSURE}:0`);
      }
    } else if (kind === PITCH_BEND || kind === CHANNEL_PRESSURE) {
      last.set(`${channel}:${kind}:0`, i);
    }
  }
  return Int32Array.from([...ordered, ...last.values()].toSorted((a, b) => a - b));
}

function isNoteEnd(table: SynthEventTable, index: number): boolean {
  const kind = table.kind[index];
  return kind === NOTE_OFF || (kind === NOTE_ON && table.data2[index] === 0);
}

function noteKey(table: SynthEventTable, index: number): number {
  return (table.channel[index] ?? 0) * 128 + (table.data1[index] ?? 0);
}

/**
 * Pairs each note end with its note on, first in, first out for each channel and key, as the
 * synth pairs them (design 3.3, 6.5). Gives the note-on index for each note end, or -1 for an
 * event that is not a note end or has no open note on.
 */
export function notePairs(table: SynthEventTable, channelCount: number): Int32Array {
  const count = table.timeSec.length;
  const pairs = new Int32Array(count).fill(-1);
  /** The next open note on of the same key, in a list for each key. */
  const next = new Int32Array(count).fill(-1);
  const first = new Int32Array(channelCount * 128).fill(-1);
  const last = new Int32Array(channelCount * 128).fill(-1);
  for (let i = 0; i < count; i++) {
    const key = noteKey(table, i);
    if (isNoteEnd(table, i)) {
      const on = first[key] ?? -1;
      pairs[i] = on;
      if (on >= 0) {
        first[key] = next[on] ?? -1;
      }
    } else if (table.kind[i] === NOTE_ON) {
      if ((first[key] ?? -1) < 0) {
        first[key] = i;
      } else {
        next[last[key] ?? 0] = i;
      }
      last[key] = i;
    }
  }
  return pairs;
}

/**
 * Finds the event indices of the held note ons at `cursor`, in event order. Note offs end note
 * ons first in, first out, as in the synth (design 3.3).
 */
export function heldNotes(table: SynthEventTable, cursor: number): Int32Array {
  const open = new Map<number, number[]>();
  for (let i = 0; i < cursor; i++) {
    const key = noteKey(table, i);
    if (isNoteEnd(table, i)) {
      open.get(key)?.shift();
    } else if (table.kind[i] === NOTE_ON) {
      const notes = open.get(key);
      if (notes) {
        notes.push(i);
      } else {
        open.set(key, [i]);
      }
    }
  }
  return Int32Array.from([...open.values()].flat().toSorted((a, b) => a - b));
}

function isSilent(table: SynthEventTable, index: number, silent: Uint8Array): boolean {
  return silent[table.seatIndex[index] ?? -1] === 1;
}

/**
 * Finds the event indices of the held note ons to start again at `cursor`, in event order
 * (design 6.5, 6.6). `silent` has 1 for each silent seat, by seat index.
 */
export function restartNotes(
  table: SynthEventTable,
  cursor: number,
  channelCount: number,
  silent: Uint8Array,
): Int32Array {
  const programs = new Uint8Array(channelCount);
  for (let i = 0; i < cursor; i++) {
    if (table.kind[i] === PROGRAM_CHANGE) {
      programs[table.channel[i] ?? 0] = table.data1[i] ?? 0;
    }
  }
  return heldNotes(table, cursor).filter((index) => {
    const channel = table.channel[index] ?? 0;
    return (
      !isSilent(table, index, silent) &&
      channel % 16 !== 9 &&
      sustainsAfterSeek(programs[channel] ?? 0)
    );
  });
}

/**
 * Lists the seat indices of the note ons on each channel, in ascending order with no repeat
 * (design 6.6). A note with no seat gives -1, which is never silent.
 */
export function channelSeats(table: SynthEventTable, channelCount: number): readonly Int16Array[] {
  const seats = Array.from({ length: channelCount }, () => new Set<number>());
  for (let i = 0; i < table.timeSec.length; i++) {
    if (table.kind[i] === NOTE_ON && !isNoteEnd(table, i)) {
      seats[table.channel[i] ?? 0]?.add(table.seatIndex[i] ?? -1);
    }
  }
  return seats.map((set) => Int16Array.from([...set].toSorted((a, b) => a - b)));
}

/**
 * Plans the synth messages after a change of the seat audibility flags while the song plays
 * (design 6.5, 6.6). The synth ends the notes of a key oldest first, and a new note becomes the
 * newest, so the plan can end and start again an audible note to keep the event order. `sounding`
 * has 1 for each sounding note on, and `silent` has 1 for each silent seat.
 */
export function audibilityPlan(
  table: SynthEventTable,
  cursor: number,
  seatsOfChannels: readonly Int16Array[],
  sounding: Uint8Array,
  silent: Uint8Array,
  silenced: readonly number[],
): AudibilityPlan {
  const channelCount = seatsOfChannels.length;
  const restart = new Set(restartNotes(table, cursor, channelCount, silent));
  const byKey = new Map<number, number[]>();
  for (const index of heldNotes(table, cursor)) {
    const key = noteKey(table, index);
    const notes = byKey.get(key);
    if (notes) {
      notes.push(index);
    } else {
      byKey.set(key, [index]);
    }
  }
  const stopChannels = silentChannels(seatsOfChannels, silent);
  const ends: number[] = [];
  const starts: number[] = [];
  for (const notes of byKey.values()) {
    const now = notes.filter((index) => sounding[index] === 1);
    const wanted = notes.filter(
      (index) => !isSilent(table, index, silent) && (sounding[index] === 1 || restart.has(index)),
    );
    // End the fewest oldest notes, so that the notes that stay are the first wanted notes.
    let ended = 0;
    while (now.slice(ended).some((index, i) => wanted[i] !== index)) {
      ended += 1;
    }
    ends.push(...now.slice(0, ended));
    starts.push(...wanted.slice(now.length - ended));
  }
  return {
    ends: Int32Array.from(ends),
    starts: Int32Array.from(starts.toSorted((a, b) => a - b)),
    stopChannels,
    releaseChannels: Int32Array.from(
      seatsOfChannels.flatMap((seats, channel) =>
        !stopChannels.includes(channel) &&
        silenced.some((seat) => silent[seat] === 1 && seats.includes(seat))
          ? [channel]
          : [],
      ),
    ),
  };
}

function silentChannels(seatsOfChannels: readonly Int16Array[], silent: Uint8Array): Int32Array {
  const channels: number[] = [];
  seatsOfChannels.forEach((seats, channel) => {
    if (seats.length > 0 && seats.every((seat) => silent[seat] === 1)) {
      channels.push(channel);
    }
  });
  return Int32Array.from(channels);
}

/**
 * Decides if the processor sends an event, and changes `sounding` in place (design 6.6). A note
 * end is sent only if its note on sounds; else it would end a later note on the same key, because
 * the synth pairs note ends first in, first out.
 */
export function takeEvent(
  table: SynthEventTable,
  index: number,
  pairs: Int32Array,
  sounding: Uint8Array,
  silent: Uint8Array,
): boolean {
  if (isNoteEnd(table, index)) {
    const on = pairs[index] ?? -1;
    if (on < 0) {
      return true;
    }
    if (sounding[on] === 1) {
      sounding[on] = 0;
      return true;
    }
    return false;
  }
  if (table.kind[index] === NOTE_ON) {
    if (isSilent(table, index, silent)) {
      return false;
    }
    sounding[index] = 1;
  }
  return true;
}
