import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import type { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import type { PreparedLayout, StageScene } from '@pawchestra/render/stage-scene.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import type { Score } from '@pawchestra/core/score/types.ts';
import type { BuiltScore } from './piece.ts';
import type { PlannedScore } from './scene-plan.ts';
import { runSliced } from '@pawchestra/render/slices.ts';
import { STOPPED } from './transport.ts';

type BuildScene = Pick<
  StageScene,
  'prepareSteps' | 'cancelBuild' | 'restoreSteps' | 'relightSteps'
>;

/** Serializes sliced 3D scene builds so two builds do not share the renderer (design 7.2). */
export class SceneBuilds {
  readonly #scene: BuildScene;
  #last: Promise<unknown> = Promise.resolve();
  #running = 0;

  constructor(scene: BuildScene) {
    this.#scene = scene;
  }

  /** True while a build or restore runs, so the automatic tier skips those frames (design 2.6). */
  get running(): boolean {
    return this.#running > 0;
  }

  async build(
    planned: Steps<PlannedScore>,
    live: () => boolean,
    venue: SceneId,
  ): Promise<BuiltScore | null> {
    const before = this.#last;
    const scene = this.#scene;
    const steps = (function* (): Steps<BuiltScore> {
      const { score, scene: plans } = yield* planned;
      // The first call of the pose code is slower, so it runs in a step before the first frame.
      poseAt(plans.plan, 0, 0, STOPPED.transport, [], createScenePose(plans.plan));
      yield;
      const prepared = yield* scene.prepareSteps(plans.layout, plans.models, venue, score);
      return { score, scene: plans, prepared };
    })();
    const run = before.then(async () => {
      const built = await this.#run(steps, live);
      // A stopped build frees its scene before the next build starts.
      if (!built) {
        scene.cancelBuild();
      }
      return built;
    });
    this.#last = run.catch(() => null);
    return run;
  }

  async buildVenue(
    layout: SceneLayout,
    models: ModelCache,
    venue: SceneId,
    score: Score,
    live: () => boolean,
  ): Promise<PreparedLayout | null> {
    const before = this.#last;
    const scene = this.#scene;
    const steps = scene.prepareSteps(layout, models, venue, score);
    const run = before.then(async () => {
      const prepared = await this.#run(steps, live);
      if (!prepared) {
        scene.cancelBuild();
      }
      return prepared;
    });
    this.#last = run.catch(() => null);
    return run;
  }

  /**
   * Bakes the static props of the shown layout again for a new place of the key light
   * (`StageScene.relightSteps()`, design 4.5, light setups), after the build before it. Each run
   * reads the light setup when it starts, and does nothing when the bake already has it.
   */
  relight(): void {
    const steps = this.#scene.relightSteps();
    const run = this.#last.then(async () => this.#run(steps, () => true));
    this.#last = run.catch(() => null);
    run.catch(reportError);
  }

  /**
   * Rebuilds GPU maps after a restored WebGL context (design 7.2). WebGL gives the end of a GPU
   * wait only in a later task, so one task cannot run the steps.
   */
  restore(): void {
    const steps = this.#scene.restoreSteps();
    const run = this.#last.then(async () => this.#run(steps, () => true));
    this.#last = run.catch(() => null);
    run.catch(reportError);
  }

  async #run<T>(steps: Steps<T>, live: () => boolean): Promise<T | null> {
    this.#running++;
    try {
      return await runSliced(steps, live);
    } finally {
      this.#running--;
    }
  }
}
