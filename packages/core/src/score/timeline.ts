import { parseMidi } from '../midi/parse.ts';
import { CONTROL_CHANGE, NOTE_OFF, NOTE_ON, PROGRAM_CHANGE } from '../midi/types.ts';
import type { ChannelKind, MidiChannelEvent, MidiFile } from '../midi/types.ts';
import { runAll } from './steps.ts';
import type { Steps } from './steps.ts';
import { TempoMap, eventsOfType } from './tempo-map.ts';
import type { FileError } from './types.ts';

/** A note on with velocity 0 is normalized to a note off (0x80) with velocity 0 (design 3.1). */
interface TimedEvent {
  readonly timeSec: number;
  /** `port * 16 + channel` (design 3.4). */
  readonly synthChannel: number;
  readonly kind: ChannelKind;
  readonly data1: number;
  readonly data2: number;
  /** Index into {@link Timeline.notes} for note events, else -1. */
  readonly note: number;
}

/** Design 3.3. */
export interface Note {
  readonly track: number;
  /** Dense port index ordered by MIDI port number (design 3.4). */
  readonly port: number;
  /** 0 to 15; channel 9 is a rhythm channel (design 3.4). */
  readonly channel: number;
  /** `port * 16 + channel` (design 3.4). */
  readonly synthChannel: number;
  /** 0 to 127. */
  readonly pitch: number;
  /** 1 to 127. */
  readonly velocity: number;
  readonly startSec: number;
  /** At key release, at least `startSec`. */
  readonly endSec: number;
  readonly startTick: number;
  readonly endTick: number;
  /** The program at note on (drum kit on a rhythm channel), or 0 (design 3.3, 3.6). */
  readonly program: number;
  /** CC 0 at the last program change, or 0 (design 3.5). */
  readonly bank: number;
}

export interface TimeSignature {
  readonly tick: number;
  readonly numerator: number;
  /** A power of 2. */
  readonly denominator: number;
}

/** Design 3.1, 3.3. */
export interface Timeline {
  /** Articulation channel merging applies only to format 1 (design 3.7). */
  readonly format: 0 | 1;
  /** FF 03 of the first track, or `''`. */
  readonly sequenceName: string;
  readonly ticksPerQuarter: number;
  readonly tempoMap: TempoMap;
  /** Sorted by tick, starting at tick 0 (defaults to 4/4, design 3.3). */
  readonly timeSignatures: readonly TimeSignature[];
  /** Sorted by time, preserving track order and track-end note offs at the same tick. */
  readonly events: readonly TimedEvent[];
  /** Sorted by `startSec`, at least one. */
  readonly notes: readonly Note[];
  /** Time of the last note-off, in seconds (design 3.2). */
  readonly durationSec: number;
}

type TimelineResult =
  | { readonly ok: true; readonly timeline: Timeline }
  | { readonly ok: false; readonly error: FileError };

/**
 * Parses a Standard MIDI File, merges tracks in song seconds, and pairs notes (design 3.1, 3.3).
 */
export function buildTimeline(bytes: Uint8Array): TimelineResult {
  return runAll(buildTimelineSteps(bytes));
}

const EVENTS_PER_STEP = 2000;

/** Like {@link buildTimeline}, in steps (design 7.2). */
export function* buildTimelineSteps(bytes: Uint8Array): Steps<TimelineResult> {
  const parsed = parseMidi(bytes);
  if (!parsed.ok) {
    return parsed;
  }
  yield;
  const file = parsed.file;
  const tempoMap = new TempoMap(file);
  const ports = portIndices(file);
  const programs = new ChannelPrograms();
  const pairing = new NotePairing();
  let timeSec = 0;
  let tick = 0;
  let count = 0;
  for (const item of mergeTracks(file)) {
    if (++count % EVENTS_PER_STEP === 0) {
      yield;
    }
    tick = item.tick;
    timeSec = tempoMap.toSeconds(tick);
    const event = item.event;
    const port = ports[item.track] ?? 0;
    const synthChannel = port * 16 + (event?.channel ?? 0);
    if (!event) {
      pairing.endTrack(item.track, timeSec, tick);
    } else if (event.kind === NOTE_OFF || (event.kind === NOTE_ON && event.data2 === 0)) {
      const velocity = event.kind === NOTE_OFF ? event.data2 : 0;
      pairing.noteOff(synthChannel, event.data1, velocity, timeSec, tick);
    } else if (event.kind === NOTE_ON) {
      pairing.noteOn(
        item.track,
        port,
        synthChannel,
        event,
        timeSec,
        tick,
        programs.at(synthChannel),
      );
    } else {
      programs.apply(synthChannel, event);
      pairing.events.push(timed(event, timeSec, synthChannel, -1));
    }
  }
  pairing.endAll(timeSec, tick);
  if (pairing.notes.length === 0) {
    return { ok: false, error: 'no-notes' };
  }
  return {
    ok: true,
    timeline: {
      format: file.format,
      sequenceName: file.tracks[0]?.name ?? '',
      ticksPerQuarter: file.ticksPerQuarter,
      tempoMap,
      timeSignatures: timeSignatures(file),
      events: pairing.events,
      notes: pairing.notes,
      durationSec: pairing.notes.reduce((end, note) => Math.max(end, note.endSec), 0),
    },
  };
}

/**
 * Dense port index of each track, ordered by port number of tracks with channel events (design
 * 3.4).
 */
function portIndices(file: MidiFile): number[] {
  const used = file.tracks.filter((track) =>
    track.events.some((event) => event.type === 'channel'),
  );
  const ports = [...new Set(used.map((track) => track.port))].toSorted((a, b) => a - b);
  return file.tracks.map((track) => Math.max(0, ports.indexOf(track.port)));
}

/** `event` is `undefined` for the end-of-track marker. */
interface TrackItem {
  readonly tick: number;
  readonly track: number;
  readonly event: MidiChannelEvent | undefined;
}

function mergeTracks(file: MidiFile): TrackItem[] {
  return file.tracks
    .flatMap((track, i): TrackItem[] => [
      ...track.events.flatMap((event) =>
        event.type === 'channel' ? [{ tick: event.tick, track: i, event }] : [],
      ),
      { tick: track.endTick, track: i, event: undefined },
    ])
    .toSorted((a, b) => a.tick - b.tick);
}

function timed(
  event: MidiChannelEvent,
  timeSec: number,
  synthChannel: number,
  note: number,
): TimedEvent {
  return { timeSec, synthChannel, kind: event.kind, data1: event.data1, data2: event.data2, note };
}

interface ChannelPreset {
  readonly program: number;
  readonly bank: number;
}

/** Tracks CC 0 bank select and program changes on each synth channel (design 3.5, 3.6). */
class ChannelPrograms {
  readonly #presets = new Map<number, ChannelPreset>();
  readonly #bankSelect = new Map<number, number>();

  apply(synthChannel: number, event: MidiChannelEvent): void {
    if (event.kind === CONTROL_CHANGE && event.data1 === 0) {
      this.#bankSelect.set(synthChannel, event.data2);
    } else if (event.kind === PROGRAM_CHANGE) {
      const bank = this.#bankSelect.get(synthChannel) ?? 0;
      this.#presets.set(synthChannel, { program: event.data1, bank });
    }
  }

  at(synthChannel: number): ChannelPreset {
    return this.#presets.get(synthChannel) ?? { program: 0, bank: 0 };
  }
}

interface OpenNote {
  readonly track: number;
  readonly port: number;
  readonly channel: number;
  readonly synthChannel: number;
  readonly pitch: number;
  readonly velocity: number;
  readonly startSec: number;
  endSec: number;
  readonly startTick: number;
  endTick: number;
  readonly program: number;
  readonly bank: number;
}

/**
 * Pairs note ons with note offs FIFO per `(synthChannel, pitch)` to match the synth (design 3.3).
 */
class NotePairing {
  readonly events: TimedEvent[] = [];
  readonly notes: OpenNote[] = [];
  /** Keyed by `synthChannel * 128 + pitch`, oldest first. */
  readonly #open = new Map<number, number[]>();

  noteOn(
    track: number,
    port: number,
    synthChannel: number,
    event: MidiChannelEvent,
    timeSec: number,
    tick: number,
    preset: ChannelPreset,
  ): void {
    const note = this.notes.length;
    this.notes.push({
      track,
      port,
      channel: event.channel,
      synthChannel,
      pitch: event.data1,
      velocity: event.data2,
      startSec: timeSec,
      endSec: timeSec,
      startTick: tick,
      endTick: tick,
      program: preset.program,
      bank: preset.bank,
    });
    const key = synthChannel * 128 + event.data1;
    const queue = this.#open.get(key);
    if (queue) {
      queue.push(note);
    } else {
      this.#open.set(key, [note]);
    }
    this.events.push(timed(event, timeSec, synthChannel, note));
  }

  /** Drops stray note offs with no open note, because they have no effect on the synth. */
  noteOff(
    synthChannel: number,
    pitch: number,
    velocity: number,
    timeSec: number,
    tick: number,
  ): void {
    const note = this.#open.get(synthChannel * 128 + pitch)?.shift();
    const open = note === undefined ? undefined : this.notes[note];
    if (note === undefined || !open) {
      return;
    }
    open.endSec = timeSec;
    open.endTick = tick;
    this.events.push({
      timeSec,
      synthChannel,
      kind: NOTE_OFF,
      data1: pitch,
      data2: velocity,
      note,
    });
  }

  /** Closes open notes of `track` via FIFO note offs, matching the synth (design 3.3). */
  endTrack(track: number, timeSec: number, tick: number): void {
    this.#endOpen(timeSec, tick, track);
  }

  /** Closes any note left open because another track ended its key early. */
  endAll(timeSec: number, tick: number): void {
    this.#endOpen(timeSec, tick);
  }

  #endOpen(timeSec: number, tick: number, track?: number): void {
    const open = [...this.#open.values()].flat().toSorted((a, b) => a - b);
    for (const note of open) {
      const item = this.notes[note];
      if (item && (track === undefined || item.track === track)) {
        this.noteOff(item.synthChannel, item.pitch, 0, timeSec, tick);
      }
    }
  }
}

/** Defaults to 4/4 before the first event. Later tracks win at the same tick (design 3.3). */
function timeSignatures(file: MidiFile): TimeSignature[] {
  const result: TimeSignature[] = [{ tick: 0, numerator: 4, denominator: 4 }];
  for (const event of eventsOfType(file, 'time-signature')) {
    const signature: TimeSignature = {
      tick: event.tick,
      numerator: event.numerator,
      denominator: event.denominator,
    };
    if (result.at(-1)?.tick === event.tick) {
      result[result.length - 1] = signature;
    } else {
      result.push(signature);
    }
  }
  return result;
}
