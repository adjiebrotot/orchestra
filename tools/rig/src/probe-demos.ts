import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

import {
  note,
  programChange,
  tempo,
  timeSignature,
  track,
  trackName,
} from '@pawchestra/core/midi/smf.ts';
import { writeSmf } from '@pawchestra/core/midi/smf.ts';
import type { SmfEvent, SmfFile } from '@pawchestra/core/midi/smf.ts';
import { RHYTHM_CHANNEL } from '@pawchestra/core/score/drum-map.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';

const Q = 480;

/** The bars of the percussion test score, in 4/4 at 100 BPM: 38.4 s. */
const BARS = 16;

/** The GM1 keys of the rhythm channel that the percussion test score plays (design 3.6). */
const DRUM_KEYS = {
  bass: 36,
  snare: 38,
  crash: 49,
  triangle: 81,
  tambourine: 54,
} as const;

/** The lowest and the highest key of the xylophone of the app (`XYLOPHONE.keys`). */
const XYLOPHONE_KEYS = [72, 101] as const;

/** `beat` is the start, in quarter notes from the start of the score. */
function hit(beat: number, key: number): SmfEvent[] {
  const tick = Math.round(beat * Q);
  return note(tick, RHYTHM_CHANNEL, key, tick + Q / 4 - 10);
}

function drumBar(bar: number): SmfEvent[][] {
  const at = bar * 4;
  const notes = [hit(at, DRUM_KEYS.bass), hit(at + 2, DRUM_KEYS.bass)];
  const snare = bar % 4 === 3 ? [2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75] : [1, 3];
  notes.push(...snare.map((beat) => hit(at + beat, DRUM_KEYS.snare)));
  if (bar % 2 === 0) {
    notes.push(hit(at, DRUM_KEYS.crash));
  }
  notes.push(bar % 2 === 1 ? hit(at + 1, DRUM_KEYS.triangle) : hit(at + 3, DRUM_KEYS.tambourine));
  return notes;
}

function xylophoneNotes(channel: number): SmfEvent[][] {
  const [low, high] = XYLOPHONE_KEYS;
  const span = high - low;
  return Array.from({ length: BARS * 8 }, (_, i) => {
    const phase = i % (2 * span);
    const key = phase <= span ? low + phase : high - (phase - span);
    const tick = i * (Q / 2);
    return note(tick, channel, key, tick + Q / 2 - 10);
  });
}

/**
 * No demo has a snare drum or a xylophone, so the probes measure their holds on this score. It is
 * no demo, and the app does not load it.
 */
function percussionTestFile(): SmfFile {
  return {
    tracks: [
      [trackName('Percussion Test'), tempo(0, 100), timeSignature(0, 4, 4)],
      track(
        [trackName('Drums'), programChange(0, RHYTHM_CHANNEL, 0)],
        ...Array.from({ length: BARS }, (_, bar) => drumBar(bar)).flat(),
      ),
      track([trackName('Xylophone I'), programChange(0, 0, 13)], ...xylophoneNotes(0)),
      track([trackName('Xylophone II'), programChange(0, 1, 13)], ...xylophoneNotes(1)),
    ],
  };
}

const TOOL_SCORES: ReadonlyMap<string, () => SmfFile> = new Map([
  ['percussion-test.mid', percussionTestFile],
]);

export function userDemoFile(path: string): string {
  return `${basename(path).replace(/(\.midi?)+$/i, '')}.mid`;
}

export function midiPath(value: string): string {
  const path = resolve(value);
  if (!existsSync(path)) {
    throw new Error(`The MIDI file ${path} of --midi does not exist.`);
  }
  return path;
}

export function absoluteMidi(args: readonly string[]): string[] {
  return args.map((arg, i) => (args[i - 1] === '--midi' ? resolve(arg) : arg));
}

/**
 * The tools read each file from its path, and copy no file into the repository. The app plays a
 * file of the user with no patch, so the bytes are the bytes of the file.
 */
function userDemos(paths: readonly string[], known: readonly string[] = []): DemoFile[] {
  const names: string[] = [...known];
  return paths.map((path) => {
    const file = userDemoFile(path);
    if (names.includes(file)) {
      throw new Error(`The MIDI file ${path} has the name ${file}, which another file has.`);
    }
    names.push(file);
    const bytes = new Uint8Array(readFileSync(path));
    return { file, id: file.replace(/\.mid$/, ''), bytes, source: bytes };
  });
}

/** A role with no player in a tool score keeps the demos of the app. */
export async function probeDemos(midi: readonly string[] = []): Promise<DemoFile[]> {
  const tools = [...TOOL_SCORES].map(([file, build]): DemoFile => {
    const bytes = writeSmf(build());
    return { file, id: file.replace(/\.mid$/, ''), bytes, source: bytes };
  });
  const listed = [...(await patchedDemos()), ...tools];
  return [
    ...listed,
    ...userDemos(
      midi,
      listed.map((demo) => demo.file),
    ),
  ];
}
