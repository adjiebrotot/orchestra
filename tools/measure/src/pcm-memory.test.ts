import { beforeAll, describe, expect, it } from 'vitest';

import { MEMORY_LIMIT_BYTES } from './measure-targets.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';
import { DEMO_IDS } from '@pawchestra/core/contract/demos.ts';
import { choirFile } from '@pawchestra/core/models/test-choir.ts';
import { scoreOf } from '@pawchestra/core/score/test-score.ts';
import type { ScorePreset } from '@pawchestra/core/score/types.ts';
import { resolvePresetFiles } from '@pawchestra/audio/preset-index.ts';
import type { PresetFileEntry } from '@pawchestra/audio/preset-index.ts';
import { testBanks, testIndex } from '@pawchestra/audio/test-banks.ts';

describe('the decoded samples of each demo (design 9.7, "Memory")', () => {
  let demoPresets: Map<string, readonly ScorePreset[]>;
  let index: PresetFileEntry[];
  let choirPresets: readonly ScorePreset[];
  let sizes: Map<string, number>;

  beforeAll(async () => {
    const demos = await patchedDemos();
    demoPresets = new Map(demos.map((demo) => [demo.file, scoreOf(demo.bytes).presets]));
    choirPresets = scoreOf(choirFile()).presets;
    index = await testIndex();
    const banks = await testBanks([...[...demoPresets.values()].flat(), ...choirPresets]);
    sizes = new Map(banks.map((bank) => [bank.id, bank.data.byteLength]));
    // The decode of every preset file takes about 4 s alone. Under the load of parallel agents it
    // took more than the default of 10 s, and the hook failed with no fault in the code.
  }, 120_000);

  it('decodes the presets of each demo to at most 100 MB of PCM', () => {
    expect(demoPresets.size).toBe(DEMO_IDS.length);
    for (const [file, presets] of demoPresets) {
      const bytes = resolvePresetFiles(index, presets).reduce(
        (sum, entry) => sum + (sizes.get(entry.file) ?? 0),
        0,
      );

      expect(bytes, file).toBeGreaterThan(1_000_000);
      expect(bytes, file).toBeLessThanOrEqual(MEMORY_LIMIT_BYTES);
    }
  });

  it('keeps the banks of all demos and a choir of one session in at most 100 MB of PCM (6.3)', () => {
    const listed = DEMO_IDS.flatMap((id) => demoPresets.get(`${id}.mid`) ?? []);
    const all = [...listed, ...choirPresets];
    const presets = new Set(all.map((preset) => `${preset.bank}:${preset.program}`));
    const bytes = resolvePresetFiles(index, all).reduce(
      (sum, entry) => sum + (sizes.get(entry.file) ?? 0),
      0,
    );

    expect(DEMO_IDS.every((id) => demoPresets.has(`${id}.mid`))).toBe(true);
    expect(presets.size).toBe(22);
    expect(bytes).toBeLessThanOrEqual(MEMORY_LIMIT_BYTES);
  });
});
