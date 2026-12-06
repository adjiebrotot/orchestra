import { layoutSceneSteps } from '@pawchestra/core/models/layout-scene.ts';
import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import { POSE_SEED, preparePosesSteps } from '@pawchestra/core/pose/plan.ts';
import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import { buildScoreSteps } from '@pawchestra/core/score/score.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import type { Score, SectionSize } from '@pawchestra/core/score/types.ts';
import { SHOT_SEED, prepareShotsSteps } from '@pawchestra/core/shots/prepare.ts';
import type { ShotPlan } from '@pawchestra/core/shots/types.ts';
import { castBodiesSteps } from './body-loads.ts';

export interface ScoreScene {
  readonly layout: SceneLayout;
  readonly models: ModelCache;
  readonly plan: PosePlan;
  readonly shots: ShotPlan;
}

/** Plans the layout, poses, and shots of a score in slices (design 7.2). */
function* planSceneSteps(score: Score): Steps<ScoreScene> {
  yield* castBodiesSteps(score);
  const models = new ModelCache();
  const layout = yield* layoutSceneSteps(score, models);
  const plan = yield* preparePosesSteps(score, layout, POSE_SEED, models);
  const shots = yield* prepareShotsSteps(score, layout, SHOT_SEED, models, plan);
  return { layout, models, plan, shots };
}

function* scoreSteps(bytes: Uint8Array, sectionSize: SectionSize, name: string): Steps<Score> {
  const result = yield* buildScoreSteps(bytes, sectionSize);
  if (!result.ok) {
    throw new Error(`The file "${name}" is not valid: ${result.error}.`);
  }
  return result.score;
}

export interface PlannedScore {
  readonly score: Score;
  readonly scene: ScoreScene;
}

export function* planScoreSteps(score: Score): Steps<PlannedScore> {
  return { score, scene: yield* planSceneSteps(score) };
}

export function* planFileSteps(
  bytes: Uint8Array,
  sectionSize: SectionSize,
  name: string,
): Steps<PlannedScore> {
  return yield* planScoreSteps(yield* scoreSteps(bytes, sectionSize, name));
}
