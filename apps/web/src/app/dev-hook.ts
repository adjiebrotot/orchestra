import type { BoneName } from '@pawchestra/core/models/rig.ts';
import type { CameraMode } from './camera-mode.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';

/** Read by `tools/measure/src/smoke.ts`. The dev server alone sets it (design 9.3). */
export interface DevHook {
  /** In seconds. */
  readonly songTime: number;
  readonly cameraMode: CameraMode;
  readonly cameraPosition: readonly number[];
  readonly cameraLook: readonly number[];
  /** Vertical field of view, in degrees. */
  readonly cameraFov: number;
  readonly instruments: readonly InstrumentId[];
  /**
   * Returns the quaternion `(x, y, z, w)`. A player outside the view whose shadow cannot fall
   * into it keeps the pose of the last frame that needed it (design 9.7).
   */
  rotation(player: number, bone: BoneName): number[];
}

/** Waited on by the smoke test, the frame measure, and the screenshot script. */
export const SAMPLES_READY = 'body[data-samples="ready"]';

export const FIRST_PLAY = '.first-screen .play';

declare global {
  interface Window {
    pawchestra?: DevHook;
  }
}
