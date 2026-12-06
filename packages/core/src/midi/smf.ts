/** A channel message with no status byte uses running status. */
export interface SmfEvent {
  readonly tick: number;
  readonly bytes: readonly number[];
}

export interface SmfFile {
  /** The default is 0 for one track and 1 for more tracks. */
  readonly format?: number;
  /** The default is 480. */
  readonly ticksPerQuarter?: number;
  /** The ticks must not decrease. */
  readonly tracks: readonly (readonly SmfEvent[])[];
  /** A meta event or a SysEx event clears the running status, as the SMF specification says. */
  readonly runningStatus?: boolean;
}

const TEXT = new TextEncoder();

/**
 * Writes a Standard MIDI File for the tests, the test page (design 7.1), and `notation/` (design
 * 11.4). No module of the first download imports it. Each track gets an end of track event at its
 * last tick, unless its last event is one.
 */
export function writeSmf(file: SmfFile): Uint8Array<ArrayBuffer> {
  const ticksPerQuarter = file.ticksPerQuarter ?? 480;
  const format = file.format ?? (file.tracks.length > 1 ? 1 : 0);
  const out = [
    ...TEXT.encode('MThd'),
    ...uint32(6),
    ...uint16(format),
    ...uint16(file.tracks.length),
    ...uint16(ticksPerQuarter),
  ];
  for (const events of file.tracks) {
    const data = trackData(events, file.runningStatus ?? false);
    // A loop, because a spread of a large track exceeds the argument limit of push().
    for (const byte of [...TEXT.encode('MTrk'), ...uint32(data.length), ...data]) {
      out.push(byte);
    }
  }
  return Uint8Array.from(out);
}

function trackData(events: readonly SmfEvent[], runningStatus: boolean): number[] {
  const last = events.at(-1);
  const ended = last?.bytes[0] === 0xff && last.bytes[1] === 0x2f;
  const all = ended ? events : [...events, endOfTrack(last?.tick ?? 0)];
  const out: number[] = [];
  let tick = 0;
  let status = -1;
  for (const event of all) {
    if (event.tick < tick) {
      throw new Error(`Test event at tick ${event.tick} comes after tick ${tick}.`);
    }
    out.push(...variableLength(event.tick - tick));
    tick = event.tick;
    const first = event.bytes[0] ?? 0;
    if (first >= 0xf0) {
      status = -1;
    }
    const repeated = runningStatus && first === status;
    out.push(...(repeated ? event.bytes.slice(1) : event.bytes));
    if (first >= 0x80 && first < 0xf0) {
      status = first;
    }
  }
  return out;
}

/** Encodes `value` (0 to 0x0fffffff) as a variable-length quantity of the SMF specification. */
export function variableLength(value: number): number[] {
  const bytes = [value & 0x7f];
  let rest = value >>> 7;
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  return bytes;
}

function uint16(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff];
}

function uint32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function meta(tick: number, type: number, data: readonly number[]): SmfEvent {
  return { tick, bytes: [0xff, type, ...variableLength(data.length), ...data] };
}

/** A velocity of 0 is a note off (design 3.3). */
export function noteOn(tick: number, channel: number, pitch: number, velocity = 100): SmfEvent {
  return { tick, bytes: [0x90 | channel, pitch, velocity] };
}

export function noteOff(tick: number, channel: number, pitch: number): SmfEvent {
  return { tick, bytes: [0x80 | channel, pitch, 64] };
}

export function note(tick: number, channel: number, pitch: number, end = tick + 480): SmfEvent[] {
  return [noteOn(tick, channel, pitch), noteOff(end, channel, pitch)];
}

export function chord(
  tick: number,
  channel: number,
  keys: readonly number[],
  end = tick + 480,
): SmfEvent[] {
  return [
    ...keys.map((key) => noteOn(tick, channel, key)),
    ...keys.map((key) => noteOff(end, channel, key)),
  ];
}

export function track(...lists: readonly (readonly SmfEvent[])[]): SmfEvent[] {
  return lists.flat().toSorted((a, b) => a.tick - b.tick);
}

export function programChange(tick: number, channel: number, program: number): SmfEvent {
  return { tick, bytes: [0xc0 | channel, program] };
}

export function controlChange(
  tick: number,
  channel: number,
  controller: number,
  value: number,
): SmfEvent {
  return { tick, bytes: [0xb0 | channel, controller, value] };
}

export function tempo(tick: number, bpm: number): SmfEvent {
  const micros = Math.round(60_000_000 / bpm);
  return meta(tick, 0x51, [(micros >> 16) & 0xff, (micros >> 8) & 0xff, micros & 0xff]);
}

/** `denominator` is a power of 2. */
export function timeSignature(tick: number, numerator: number, denominator: number): SmfEvent {
  return meta(tick, 0x58, [numerator, Math.log2(denominator), 24, 8]);
}

export function trackName(name: string): SmfEvent {
  return meta(0, 0x03, [...TEXT.encode(name)]);
}

export function port(value: number): SmfEvent {
  return meta(0, 0x21, [value]);
}

/** `data` is the bytes after F0, with no closing F7. */
export function sysEx(tick: number, data: readonly number[]): SmfEvent {
  return { tick, bytes: [0xf0, ...variableLength(data.length + 1), ...data, 0xf7] };
}

export function endOfTrack(tick: number): SmfEvent {
  return meta(tick, 0x2f, []);
}
