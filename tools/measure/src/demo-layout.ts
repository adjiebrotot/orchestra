import { layoutScene } from '@pawchestra/core/models/layout-scene.ts';
import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import type { Score } from '@pawchestra/core/score/types.ts';

export interface DemoLayout {
  readonly score: Score;
  readonly layout: SceneLayout;
  readonly models: ModelCache;
}

/**
 * A probe of `--base` copies this file into the tree of an older commit (`probeScripts()` of
 * `tools/site/src/ref-tree.ts`), so it imports only exports that old commits have. For a demo,
 * `bytes` is the file after the changes of `demos/patches.json`.
 */
export function demoLayout(bytes: Uint8Array, refusal = 'The test file was refused'): DemoLayout {
  const result = buildScore(bytes, 'auto');
  if (!result.ok) {
    throw new Error(`${refusal}: ${result.error}.`);
  }

  const models = new ModelCache();
  return { score: result.score, layout: layoutScene(result.score, models), models };
}
