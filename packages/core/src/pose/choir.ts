import { MathUtils, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import { placePoint } from '../models/instruments/hold.ts';
import type { Vec3 } from '../models/tuples.ts';
import { NO_TURN, Z_AXIS } from './axes.ts';
import { createFrame, posePoint } from './frames.ts';
import type { Frame, TorsoFrames } from './frames.ts';
import { armRig, createArmTask, handToward, poseShoulder, writeArm, writeCurl } from './ik.ts';
import type { ArmRig } from './ik.ts';

/** The hold of the choir folder (design 5.3). */
export const CHOIR_HOLD = {
  /**
   * The elbows point down and out, so that the upper flippers stay near the sides of the body, as
   * in the reference images. With these elbows, the flipper tips turn 28° about the flipper (40°
   * with (1.4, -1, 0.1)), and the roots of the upper flippers go 2.0 cm into the sides in each
   * pose.
   */
  poleL: [-1, -1, 0.1],
  poleR: [1, -1, 0.1],
  /**
   * The curl of the fingers around the outer edges of the folder. With {@link CHOIR_HOLD.flex},
   * it bends the outer half of each flipper by about 50° in one smooth curve. With a curl of 80°
   * and a flex of 30°, the outer third bent 110° in one sharp kink around the lower corner of the
   * folder.
   */
  curl: 30 * MathUtils.DEG2RAD,
  /**
   * The bend of each paw toward the palm at the wrist. A larger flex in place of the curl moves
   * the wrist away from the shoulder: with 45°, the palms missed their grips by 10.7 mm.
   */
  flex: 20 * MathUtils.DEG2RAD,
} as const;

interface ChoirSide {
  readonly arm: ArmRig;
  /** The grip of the palm on the folder, in the bind pose. */
  readonly grip: Vec3;
  readonly pole: Vec3;
}

export interface ChoirRig {
  readonly chestBind: Vec3;
  readonly left: ChoirSide;
  readonly right: ChoirSide;
}

export function choirRig(model: PlayerModel): ChoirRig {
  const { positions, parents } = model.skeleton;
  const chest = boneIndex('chest');
  if (parents[boneIndex('instrument')] !== chest) {
    throw new Error('The choir folder does not hang on the chest.');
  }
  const { palmL, palmR } = model.instrument.grips;
  if (!palmL || !palmR) {
    throw new Error('The choir folder has no grips of the palms.');
  }
  return {
    chestBind: positions[chest] ?? [0, 0, 0],
    left: {
      arm: armRig(model, 'L'),
      grip: placePoint(model.pieces, palmL),
      pole: CHOIR_HOLD.poleL,
    },
    right: {
      arm: armRig(model, 'R'),
      grip: placePoint(model.pieces, palmR),
      pole: CHOIR_HOLD.poleR,
    },
  };
}

const shoulder = createFrame();
const grip = new Vector3();
const hand = new Quaternion();
const palm = new Vector3();
const flex = new Quaternion();

/**
 * Writes the arms and the fingers of a singer (design 5.3, 4.7). The caller writes the jaw, and
 * the sway of the phrase into the chest, before it calculates `frames`.
 */
export function poseChoir(rig: ChoirRig, frames: TorsoFrames, rotations: Float32Array): void {
  poseChoirArm(rig, rig.left, frames.chest, rotations);
  poseChoirArm(rig, rig.right, frames.chest, rotations);
}

const armTask = createArmTask();

function poseChoirArm(rig: ChoirRig, side: ChoirSide, chest: Frame, rotations: Float32Array): void {
  const { arm } = side;
  poseShoulder(arm, chest, rig.chestBind, NO_TURN, shoulder);
  posePoint(chest, rig.chestBind, side.grip, grip);
  handToward(shoulder, grip, hand);
  const bend = arm.side === 'L' ? CHOIR_HOLD.flex : -CHOIR_HOLD.flex;
  hand.multiply(flex.setFromAxisAngle(Z_AXIS, bend));
  armTask.arm = arm;
  armTask.shoulder = shoulder;
  armTask.wrist = grip.sub(palm.fromArray(arm.palm).applyQuaternion(hand));
  armTask.hand = hand;
  armTask.pole = side.pole;
  writeArm(armTask, chest.rotation, rotations);
  writeCurl(arm, CHOIR_HOLD.curl, rotations);
}
