import { createScenePose, poseAt } from '../pose/pose-at.ts';
import type { StageScene } from '../scene/stage-scene.ts';
import type { Steps } from '../score/steps.ts';
import type { BuiltScore } from './piece.ts';
import type { PlannedScore } from './scene-plan.ts';
import { runSliced } from './slices.ts';
import { STOPPED } from './transport.ts';

/** The parts of the 3D scene that {@link SceneBuilds} uses. */
type BuildScene = Pick<StageScene, 'prepareSteps' | 'cancelBuild' | 'restoreSteps'>;

/**
 * The queue of the builds of the 3D scene. Each build runs in slices of the main thread (design
 * 7.2), after the build before it, so that two builds do not share the renderer.
 */
export class SceneBuilds {
  /** The 3D scene that the builds prepare. */
  readonly #scene: BuildScene;
  /**
   * The end of the last build of a scene. A later selection stops the build before it with its
   * `live` function.
   */
  #last: Promise<unknown> = Promise.resolve();
  /** The number of builds and restores of a scene that run in slices. */
  #running = 0;

  /**
   * Makes the queue of the builds with no build.
   *
   * @param scene The 3D scene.
   */
  constructor(scene: BuildScene) {
    this.#scene = scene;
  }

  /**
   * True while a build or a restore runs. Its slices make the frames slow, so the automatic tier
   * does not measure them (design 2.6).
   */
  get running(): boolean {
    return this.#running > 0;
  }

  /**
   * Builds the score, the plans, and the 3D scene of a file in slices of the main thread (design
   * 7.2), after the build before it.
   *
   * @param planned The steps of the score and its plans.
   * @param live Tells if the result is still needed.
   * @returns The score, its scene, and its 3D scene, or `null` if a later selection replaced it.
   */
  async build(planned: Steps<PlannedScore>, live: () => boolean): Promise<BuiltScore | null> {
    const before = this.#last;
    const scene = this.#scene;
    const steps = (function* (): Steps<BuiltScore> {
      const { score, scene: plans } = yield* planned;
      // The first call of the pose code is slower, so it runs in a step before the first frame.
      poseAt(plans.plan, 0, 0, STOPPED.transport, [], createScenePose(plans.plan));
      yield;
      const prepared = yield* scene.prepareSteps(plans.layout, plans.models);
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

  /**
   * Makes the maps of the 3D scene again after a restored WebGL context
   * (`StageScene.restoreSteps()`), in slices of the main thread after the build before it (design
   * 7.2). The steps wait for the GPU, and WebGL gives the end of a wait only in a later task, so
   * one task cannot run them.
   */
  restore(): void {
    const steps = this.#scene.restoreSteps();
    const run = this.#last.then(async () => this.#run(steps, () => true));
    this.#last = run.catch(() => null);
    run.catch(reportError);
  }

  /**
   * Runs the steps of a build in slices of the main thread (`runSliced()`), and counts the build
   * while it runs.
   *
   * @param steps The steps.
   * @param live Tells if the result is still needed.
   * @returns The result, or `null` if the run stopped.
   */
  async #run<T>(steps: Steps<T>, live: () => boolean): Promise<T | null> {
    this.#running++;
    try {
      return await runSliced(steps, live);
    } finally {
      this.#running--;
    }
  }
}
