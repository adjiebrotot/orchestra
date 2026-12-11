import { Vector3 } from 'three';

import { toVec3 } from '../models/tuples.ts';
import type { Vec3 } from '../models/tuples.ts';
import type { PlayerModel } from '../models/player.ts';
import { BONE_NAMES, boneIndex } from '../models/rig.ts';
import type { BoneName } from '../models/rig.ts';
import { placePoint } from '../models/instruments/hold.ts';
import type { PiecePoint } from '../models/instruments/types.ts';
import { boneRotation, chainFrames, createFrame, posePoint } from './frames.ts';
import type { Frame } from './frames.ts';
import type { PosePlan } from './plan.ts';
import { createScenePose, poseAt } from './pose-at.ts';
import { PLAYING, allAudible } from './test-scene.ts';
import type { ScenePlayer, TestScene } from './test-scene.ts';
import type { AnimalPose, Transport } from './types.ts';

export interface PosedSkeleton {
  readonly model: PlayerModel;
  readonly frames: readonly Frame[];
  /** A body reads it for its own skin (`test-skin.ts`). */
  readonly pose: AnimalPose;
}

export function createFrames(count: number): Frame[] {
  return Array.from({ length: count }, createFrame);
}

export function poseSkeleton(model: PlayerModel, pose: AnimalPose): PosedSkeleton {
  const frames = chainFrames(
    model.skeleton,
    pose.rotations,
    createFrames(BONE_NAMES.length),
    pose.rootOffset,
  );
  const positions = model.skeleton.positions;
  // The scene adds the instrument offset to the bind position of the instrument bone, in the axes
  // of its parent (design 5.1). The instrument bone has no child bone but the slide.
  const instrumentIndex = boneIndex('instrument');
  const instrumentFrame = frames[instrumentIndex];
  const parent = frames[model.skeleton.parents[instrumentIndex] ?? 0];
  if (instrumentFrame && parent && pose.instrumentOffset) {
    instrumentFrame.position.add(
      new Vector3(...pose.instrumentOffset).applyQuaternion(parent.rotation),
    );
  }
  // The scene adds the slide offset to the bind position of the slide bone, in the axes of its
  // parent, the instrument bone (design 5.1).
  const slide = boneIndex('slide');
  const instrument = frames[instrumentIndex];
  const own = frames[slide];
  if (instrument && own) {
    const bind = new Vector3(...(positions[slide] ?? [0, 0, 0]))
      .sub(new Vector3(...(positions[boneIndex('instrument')] ?? [0, 0, 0])))
      .add(new Vector3(...pose.slideOffset));
    frames[slide] = {
      rotation: own.rotation,
      position: bind.applyQuaternion(instrument.rotation).add(instrument.position),
    };
  }
  return { model, frames, pose };
}

/**
 * Tells if a pose shows a corner of the mesh of a player: each corner but the corners of a hidden
 * copy of a switched piece (`PieceCopies`, `AnimalPose.held`), as the scene draws it.
 */
export function cornerShown(posed: PosedSkeleton, corner: number): boolean {
  const { copies } = posed.model;
  if (!copies) {
    return true;
  }
  for (let c = 0; c < copies.starts.length; c++) {
    if (corner >= (copies.starts[c] ?? 0) && corner < (copies.ends[c] ?? 0)) {
      const inPaw = (posed.pose.held?.[c >> 1] ?? 0) >= 0.5;
      return (c % 2 === 1) === inPaw;
    }
  }
  return true;
}

/** Moves a bind point of a bone, in the model axes, to its posed place. */
export function posedPoint(posed: PosedSkeleton, bone: BoneName, point: Vec3): Vec3 {
  const i = boneIndex(bone);
  const frame = posed.frames[i];
  if (!frame) {
    throw new Error(`The bone "${bone}" has no frame.`);
  }
  return toVec3(posePoint(frame, posed.model.skeleton.positions[i] ?? [0, 0, 0], point));
}

export function posedPiecePoint(posed: PosedSkeleton, point: PiecePoint): Vec3 {
  return posedPoint(posed, point.bone, placePoint(posed.model.pieces, point));
}

/** The step of the samples of the pose timing tests: 0.5 ms (design 9.7). */
export const SAMPLE_STEP = 0.0005;

export interface PoseSample {
  readonly time: number;
  readonly value: Vec3;
}

/**
 * Samples a measure of one player every {@link SAMPLE_STEP} of song time, while it plays at the
 * wall time 10 s. `poseAt()` reads the seat from the player plan, so a plan with only this player
 * gives the same pose, and each sample poses one player.
 */
export function sampleAround(
  plan: PosePlan,
  index: number,
  from: number,
  to: number,
  measure: (pose: AnimalPose) => Vec3,
): PoseSample[] {
  const player = plan.players[index];
  if (!player) {
    throw new Error(`The plan has no player ${index}.`);
  }
  const one: PosePlan = { ...plan, players: [player] };
  const buffer = createScenePose(one);
  const samples: PoseSample[] = [];
  for (let time = from; time <= to; time += SAMPLE_STEP) {
    const pose = poseAt(one, time, 10, PLAYING, [], buffer).players[0];
    if (!pose) {
      throw new Error('The player has no pose.');
    }
    samples.push({ time, value: measure(pose) });
  }
  return samples;
}

/**
 * Finds the first sample at which a motion starts or stops: the first sample after which the
 * motion has the given state, while it did not have that state before the sample.
 */
export function firstChange(
  samples: readonly PoseSample[],
  moves: (from: Vec3, to: Vec3) => boolean,
  starts: boolean,
): number | null {
  const moving = (k: number): boolean => {
    const a = samples[k];
    const b = samples[k + 1];
    return a && b ? moves(a.value, b.value) : false;
  };
  for (let k = 1; k + 1 < samples.length; k++) {
    if (moving(k) === starts && moving(k - 1) !== starts) {
      return samples[k]?.time ?? null;
    }
  }
  return null;
}

interface ArmHang {
  /** The angle of the upper arm out to the side of the body, from the vertical, in radians. */
  readonly out: number;
  /** The angle of the bend of the elbow, in radians: 0 for a straight arm. */
  readonly bend: number;
}

export function armHang(posed: PosedSkeleton, side: 'L' | 'R'): ArmHang {
  const at = (bone: BoneName): Vector3 => {
    const frame = posed.frames[boneIndex(bone)];
    if (!frame) {
      throw new Error(`The bone "${bone}" has no frame.`);
    }
    return frame.position;
  };
  const shoulder = at(`upperArm${side}`);
  const elbow = at(`forearm${side}`);
  const wrist = at(`hand${side}`);
  const upper = elbow.clone().sub(shoulder).normalize();
  const lower = wrist.clone().sub(elbow).normalize();
  return {
    out: Math.asin((side === 'L' ? -1 : 1) * upper.x),
    bend: upper.angleTo(lower),
  };
}

/** Gives the angle of the turn of a bone from the bind pose, in radians, from 0 to π. */
export function turnOf(rotations: Float32Array, bone: number): number {
  const { w } = boneRotation(rotations, bone);
  return 2 * Math.acos(Math.min(1, Math.abs(w)));
}

export function posedAt(
  scene: TestScene,
  player: ScenePlayer,
  songTime: number,
  wall = 10,
  transport: Transport = PLAYING,
): PosedSkeleton {
  const pose = poseAt(scene.plan, songTime, wall, transport, allAudible(scene.score)).players[
    player.index
  ];
  if (!pose) {
    throw new Error('The player has no pose.');
  }
  return poseSkeleton(player.model, pose);
}

const ARM_BONES = [
  ['upperArmL', 'forearmL'],
  ['forearmL', 'handL'],
  ['upperArmR', 'forearmR'],
  ['forearmR', 'handR'],
] as const satisfies readonly (readonly [BoneName, BoneName])[];

/**
 * Gives the absolute change of length of each bone of the arms from the bind pose, in meters. The
 * IK must keep each length (design 4.7).
 */
export function armLengthErrors(posed: PosedSkeleton): number[] {
  const bind = posed.model.skeleton.positions;
  const at = (bone: BoneName): Vector3 => posed.frames[boneIndex(bone)]?.position ?? new Vector3();
  const bindAt = (bone: BoneName): Vector3 => new Vector3(...(bind[boneIndex(bone)] ?? [0, 0, 0]));
  return ARM_BONES.map(([a, b]) =>
    Math.abs(at(a).distanceTo(at(b)) - bindAt(a).distanceTo(bindAt(b))),
  );
}

/** Gives the turn of the instrument bone of one player at the song time 1 s, in radians. */
export function instrumentTurn(
  scene: TestScene,
  index: number,
  wall: number,
  transport: Transport = PLAYING,
  mutedAtWall: number | null = null,
): number {
  const seat = scene.plan.players[index]?.seatIndex;
  const audibility = allAudible(scene.score).map((a, i) =>
    mutedAtWall !== null && i === seat
      ? { audible: false, changedAtWall: mutedAtWall, before: null }
      : a,
  );
  const pose = poseAt(scene.plan, 1, wall, transport, audibility).players[index];
  return turnOf(pose?.rotations ?? new Float32Array(0), boneIndex('instrument'));
}
