import { layoutSceneSteps } from '@pawchestra/core/models/layout-scene.ts';
import type { SeatingRows } from '@pawchestra/core/models/layout-scene.ts';
import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import { POSE_SEED, preparePosesSteps } from '@pawchestra/core/pose/plan.ts';
import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import { buildScoreSteps } from '@pawchestra/core/score/score.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import type { Score, SectionCounts, SectionSize } from '@pawchestra/core/score/types.ts';
import { SHOT_SEED, prepareShotsSteps } from '@pawchestra/core/shots/prepare.ts';
import type { ShotPlan } from '@pawchestra/core/shots/types.ts';
import { castBodiesSteps } from './body-loads.ts';
import { DEFAULT_ORCHESTRA } from './orchestra-store.ts';
import type { OrchestraSettings } from './orchestra-store.ts';

export interface ScoreScene {
  readonly layout: SceneLayout;
  readonly models: ModelCache;
  readonly plan: PosePlan;
  readonly shots: ShotPlan;
}

/**
 * Plans the layout, poses, and shots of a score in slices (design 7.2). With `noPig` (the setting
 * "No pig", design 2.8), no player is a pig. `seating` gives the rows of the panel "Orchestra".
 */
function* planSceneSteps(score: Score, noPig: boolean, seating: SeatingRows): Steps<ScoreScene> {
  yield* castBodiesSteps(score, noPig);
  const models = new ModelCache();
  const layout = yield* layoutSceneSteps(score, models, noPig, seating);
  const plan = yield* preparePosesSteps(score, layout, POSE_SEED, models);
  const shots = yield* prepareShotsSteps(score, layout, SHOT_SEED, models, plan);
  return { layout, models, plan, shots };
}

/** `counts` are the player counts of the panel "Orchestra". */
function* scoreSteps(
  bytes: Uint8Array,
  sectionSize: SectionSize,
  name: string,
  counts: SectionCounts,
): Steps<Score> {
  const result = yield* buildScoreSteps(bytes, sectionSize, counts);
  if (!result.ok) {
    throw new Error(`The file "${name}" is not valid: ${result.error}.`);
  }
  return result.score;
}

export interface PlannedScore {
  readonly score: Score;
  readonly scene: ScoreScene;
}

export function* planScoreSteps(
  score: Score,
  noPig = false,
  seating: SeatingRows = DEFAULT_ORCHESTRA.rows,
): Steps<PlannedScore> {
  return { score, scene: yield* planSceneSteps(score, noPig, seating) };
}

/** `orchestra` gives the rows and the player counts of the panel "Orchestra" (design 2.8). */
export function* planFileSteps(
  bytes: Uint8Array,
  sectionSize: SectionSize,
  name: string,
  noPig = false,
  orchestra: OrchestraSettings = DEFAULT_ORCHESTRA,
): Steps<PlannedScore> {
  const score = yield* scoreSteps(bytes, sectionSize, name, orchestra.counts);
  return yield* planScoreSteps(score, noPig, orchestra.rows);
}
