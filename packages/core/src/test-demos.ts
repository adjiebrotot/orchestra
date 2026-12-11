// The demo inputs as the site serves them, for the tests and the tools in Node (design 8.3):
// each file of demos/src/, checked against demos/README.md, with demos/patches.json.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseMidi } from './midi/parse.ts';

/** The program changes of one demo file (design 8.3). */
interface DemoPatch {
  /** A file name in demos/src/. */
  readonly file: string;
  /** The track index starts at 0. */
  readonly setProgram: readonly { readonly track: number; readonly program: number }[];
}

/** One demo file, after the changes of `demos/patches.json`. */
export interface DemoFile {
  readonly file: string;
  /** The file name with no `.mid`, such as `beethoven-9`. */
  readonly id: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** The bytes of the file in demos/src/, before the changes. */
  readonly source: Uint8Array<ArrayBuffer>;
}

export const DEMOS_DIR = join(import.meta.dirname, '..', '..', '..', 'demos');

/**
 * Gives the byte offset of the program of each program change in one MTrk track, in file order.
 * `track` starts at 0, and other chunks do not count.
 */
export function programOffsets(bytes: Uint8Array, track: number): number[] {
  const result = parseMidi(bytes);
  if (!result.ok) {
    throw new Error(`The parser refuses the file: ${result.error}.`);
  }
  const events = result.file.tracks[track]?.events;
  if (!events) {
    throw new Error(`The file has no track ${track}.`);
  }
  return events.flatMap((event) =>
    event.type === 'channel' && event.kind === 0xc0 ? [event.dataOffset] : [],
  );
}

/**
 * Applies the program changes of one patch (design 8.3). The file keeps its length, because a
 * program is one data byte.
 */
export function applyPatch(bytes: Uint8Array, patch: DemoPatch): Uint8Array<ArrayBuffer> {
  const out = Uint8Array.from(bytes);
  for (const { track, program } of patch.setProgram) {
    if (!Number.isInteger(program) || program < 0 || program > 127) {
      throw new Error(`${patch.file}: program ${program} is not 0 to 127.`);
    }
    const offsets = programOffsets(bytes, track);
    if (offsets.length === 0) {
      throw new Error(`${patch.file}: track ${track} has no program change.`);
    }
    for (const offset of offsets) {
      out[offset] = program;
    }
  }
  return out;
}

/** Reads the SHA-256 table of `demos/README.md`, keyed by file name in demos/src/. */
export function readChecksums(readme: string): Map<string, string> {
  const checksums = new Map<string, string>();
  for (const match of readme.matchAll(/^\| `src\/([^`]+)` \| `([0-9a-f]{64})` \|$/gm)) {
    const [, file, hash] = match;
    if (file && hash) {
      checksums.set(file, hash);
    }
  }
  return checksums;
}

export function checkDemo(
  file: string,
  bytes: Uint8Array,
  checksums: ReadonlyMap<string, string>,
): void {
  const expected = checksums.get(file);
  if (!expected) {
    // A file that the owner of the site adds needs no checksum row.
    return;
  }
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) {
    throw new Error(
      `src/${file} has the SHA-256 ${actual}, but demos/README.md gives ${expected}.`,
    );
  }
}

export function parsePatches(text: string): DemoPatch[] {
  // SAFETY: the loop below checks each field of each entry, also an entry that is not an object.
  const list = JSON.parse(text) as readonly (Partial<DemoPatch> | null)[];
  if (!Array.isArray(list)) {
    throw new Error('demos/patches.json is not a list.');
  }
  const patches: DemoPatch[] = [];
  for (const entry of list) {
    const file = entry?.file;
    const setProgram = entry?.setProgram;
    if (
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the JSON file is an I/O boundary.
      typeof file !== 'string' ||
      !file.endsWith('.mid') ||
      !Array.isArray(setProgram) ||
      !setProgram.every(
        (change) =>
          change instanceof Object &&
          Number.isInteger(change.track) &&
          Number.isInteger(change.program),
      )
    ) {
      throw new Error(
        `demos/patches.json has an entry that is not valid: ${JSON.stringify(entry)}.`,
      );
    }
    patches.push({ file, setProgram });
  }
  return patches;
}

/** Each tool reads, checks, and patches each folder one time in its process. */
const DEMO_CACHE = new Map<string, Promise<DemoFile[]>>();

/**
 * Reads each demo input of demos/src/, checks its SHA-256, and applies `demos/patches.json`
 * (design 8.3). Each later call for the same folder gets a new list from {@link DEMO_CACHE}.
 */
export async function patchedDemos(dir = DEMOS_DIR): Promise<DemoFile[]> {
  let demos = DEMO_CACHE.get(dir);
  if (!demos) {
    demos = readPatchedDemos(dir);
    DEMO_CACHE.set(dir, demos);
  }
  return [...(await demos)];
}

async function readPatchedDemos(dir: string): Promise<DemoFile[]> {
  const checksums = readChecksums(await readFile(join(dir, 'README.md'), 'utf8'));
  const patches = parsePatches(await readFile(join(dir, 'patches.json'), 'utf8'));
  const files = (await readdir(join(dir, 'src')))
    .filter((file) => file.endsWith('.mid'))
    .toSorted();
  for (const patch of patches) {
    if (!files.includes(patch.file)) {
      throw new Error(`demos/patches.json names ${patch.file}, which is not in demos/src/.`);
    }
  }
  const demos: DemoFile[] = [];
  for (const file of files) {
    // The files load one at a time, so the first file in name order with a wrong checksum stops
    // the read.
    // oxlint-disable-next-line eslint/no-await-in-loop -- see the comment above.
    const bytes = new Uint8Array(await readFile(join(dir, 'src', file)));
    checkDemo(file, bytes, checksums);
    const patch = patches.find((item) => item.file === file);
    demos.push({
      file,
      id: file.replace(/\.mid$/, ''),
      bytes: patch ? applyPatch(bytes, patch) : bytes,
      source: bytes,
    });
  }
  return demos;
}

export async function patchedDemo(file: string): Promise<DemoFile> {
  const demo = (await patchedDemos()).find((d) => d.file === file);
  if (!demo) {
    throw new Error(`demos/src/ has no demo ${file}.`);
  }
  return demo;
}
