import type { BasicSoundBank } from 'spessasynth_core';

import { SOUNDFONT_PATH, loadSoundBank } from './test-soundfont.ts';
import { presetFilePath, presetTarget, splitPreset } from './preset-split.ts';
import type { ScorePreset } from '@pawchestra/core/score/types.ts';
import type { ClockAnchor } from './clock.ts';
import { sf3ToPcmSf2 } from './decode.ts';
import { BLOCK_FRAMES, SynthEngine } from './engine.ts';
import type { EngineBank } from './engine.ts';
import { resolvePresetFiles } from './preset-index.ts';
import type { PresetFileEntry } from './preset-index.ts';
import type { SynthEventTable } from './synth-events.ts';

/** The sample rate of the offline renders, as on the development Mac. */
export const TEST_SAMPLE_RATE = 48_000;

let sourceBank: Promise<BasicSoundBank> | undefined;

function loadSource(): Promise<BasicSoundBank> {
  sourceBank ??= loadSoundBank(SOUNDFONT_PATH);
  return sourceBank;
}

/**
 * Makes `sf/index.json` entries from the source SoundFont, with size 0. Only tests and
 * `tools/measure/src/measure-targets.ts` use this function.
 */
export async function testIndex(): Promise<PresetFileEntry[]> {
  const source = await loadSource();
  return source.presets.flatMap((preset): PresetFileEntry[] => {
    const target = presetTarget(preset);
    return target ? [{ ...target, file: presetFilePath(target), size: 0 }] : [];
  });
}

/**
 * Makes PCM SF2 banks through `resolvePresetFiles()`, as in the app. Only tests and
 * `tools/measure/src/measure-targets.ts` use this function.
 */
export async function testBanks(presets: readonly ScorePreset[]): Promise<EngineBank[]> {
  const source = await loadSource();
  const files = resolvePresetFiles(await testIndex(), presets);
  const banks = files.map(async (entry): Promise<EngineBank> => {
    const preset = source.presets.find((item) => {
      const found = presetTarget(item);
      return found?.bank === entry.bank && found.program === entry.program;
    });
    if (!preset) {
      throw new Error(`The SoundFont has no preset ${entry.bank}:${entry.program}.`);
    }
    const data = await sf3ToPcmSf2(splitPreset(source, preset));
    return { id: entry.file, data };
  });
  return Promise.all(banks);
}

/** Copies the bank buffers, because each synth can keep them. */
export function copyBanks(banks: readonly EngineBank[]): EngineBank[] {
  return banks.map((bank) => ({ id: bank.id, data: bank.data.slice(0) }));
}

/**
 * A synth engine that renders offline at {@link TEST_SAMPLE_RATE}, for the Node tests and
 * `tools/measure/src/measure-targets.ts`. It clears the output buffers for each block, because
 * spessasynth_core adds into them.
 */
export class OfflineHarness {
  readonly engine: SynthEngine;
  readonly anchors: ClockAnchor[] = [];
  /** `performance.now()` at the start of each block. */
  readonly starts: number[] = [];
  readonly #left = new Float32Array(BLOCK_FRAMES);
  readonly #right = new Float32Array(BLOCK_FRAMES);
  #frame = 0;

  constructor(
    table: SynthEventTable,
    durationSec: number,
    banks: readonly EngineBank[],
    channelGainsDb: readonly number[] = [],
  ) {
    this.engine = new SynthEngine(TEST_SAMPLE_RATE, (anchor) => this.anchors.push(anchor));
    this.engine.loadScore(table, durationSec, channelGainsDb);
    this.engine.addBanks(copyBanks(banks));
  }

  /** Context seconds at the start of the next block. */
  get time(): number {
    return this.#frame / TEST_SAMPLE_RATE;
  }

  get frame(): number {
    return this.#frame;
  }

  /** The highest absolute sample of the last block. */
  get peak(): number {
    let peak = 0;
    for (let i = 0; i < BLOCK_FRAMES; i++) {
      peak = Math.max(peak, Math.abs(this.#left[i] ?? 0), Math.abs(this.#right[i] ?? 0));
    }
    return peak;
  }

  /** Renders one block, and gives the render time in milliseconds. */
  timeBlock(): number {
    this.#left.fill(0);
    this.#right.fill(0);
    const start = performance.now();
    this.starts.push(start);
    this.engine.render(this.time, this.#left, this.#right);
    const elapsed = performance.now() - start;
    this.#frame += BLOCK_FRAMES;
    return elapsed;
  }

  /** Renders until `contextSec` seconds, and gives the highest absolute sample. */
  renderTo(contextSec: number): number {
    let peak = 0;
    while (this.time < contextSec) {
      this.timeBlock();
      peak = Math.max(peak, this.peak);
    }
    return peak;
  }
}
