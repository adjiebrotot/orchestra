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

/** The GM1 program of the harp (`packages/core/src/score/program-map.ts`). */
const HARP_PROGRAM = 46;

/** The bars of the harp test score, in 4/4 at 100 BPM: 4 bars of each figure, 38.4 s in all. */
const HARP_BARS = 16;

/**
 * The chords of the harp test score, as the keys of the bass and of the treble, one chord in each
 * bar. The bass goes from C2 to C4 and the treble from E4 to C7, so that each hand plays across
 * its full reach (`HANDS_HOLDS.harp.reach`).
 */
const HARP_CHORDS: readonly (readonly [bass: readonly number[], treble: readonly number[]])[] = [
  [
    [36, 43, 48, 52],
    [64, 67, 72, 76],
  ],
  [
    [41, 48, 53, 57],
    [69, 72, 77, 81],
  ],
  [
    [43, 50, 55, 59],
    [74, 79, 83, 86],
  ],
  [
    [48, 52, 55, 60],
    [84, 88, 91, 96],
  ],
];

/**
 * One bar of the harp test score. The four figures are a rolled chord of both hands, an arpeggio
 * that goes from hand to hand, a scale in each hand, and a held chord at the bottom and the top of
 * the reach. Each figure plays in each of the four chords.
 */
function harpBar(bar: number, channel: number): SmfEvent[][] {
  const at = bar * 4 * Q;
  const [bass = [], treble = []] = HARP_CHORDS[bar % HARP_CHORDS.length] ?? [];
  const figure = Math.floor(bar / HARP_CHORDS.length);
  const keys = [...bass, ...treble];
  if (figure === 0) {
    return [0, 2].flatMap((beat) =>
      keys.map((key, i) => {
        const tick = at + beat * Q + i * 20;
        return note(tick, channel, key, at + (beat + 2) * Q - 10);
      }),
    );
  }
  if (figure === 1) {
    return [...keys, ...keys.toReversed()].map((key, i) => {
      const tick = at + (i * Q) / 4;
      return note(tick, channel, key, tick + Q / 4 - 10);
    });
  }
  if (figure === 2) {
    const low = bass[0] ?? 36;
    const high = treble[0] ?? 64;
    return [0, 2, 4, 5, 7, 9, 11, 12].flatMap((step, i) => {
      const tick = at + (i * Q) / 2;
      return [
        note(tick, channel, low + step, tick + Q / 2 - 10),
        note(tick, channel, high + step, tick + Q / 2 - 10),
      ];
    });
  }
  return [
    note(at, channel, bass[0] ?? 36, at + 4 * Q - 10),
    ...treble.map((key) => note(at + 2 * Q, channel, key, at + 4 * Q - 10)),
  ];
}

/**
 * The demos of the fork have no harp, so the probes of the harp player, such as `pnpm body-clip
 * harpist`, measure its hold on this score. It is no demo, and the app does not load it.
 */
function harpTestFile(): SmfFile {
  return {
    tracks: [
      [trackName('Harp Test'), tempo(0, 100), timeSignature(0, 4, 4)],
      track(
        [trackName('Harp'), programChange(0, 0, HARP_PROGRAM)],
        ...Array.from({ length: HARP_BARS }, (_, bar) => harpBar(bar, 0)).flat(),
      ),
    ],
  };
}

const TOOL_SCORES: ReadonlyMap<string, () => SmfFile> = new Map([
  ['percussion-test.mid', percussionTestFile],
  ['harp-test.mid', harpTestFile],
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
