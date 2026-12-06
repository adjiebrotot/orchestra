import { MathUtils, Quaternion, Vector3 } from 'three';

import { IDENTITY } from '@pawchestra/core/models/tuples.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { BONE_NAMES, boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import { placePoint } from '@pawchestra/core/models/instruments/hold.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { setBoneRotation } from '@pawchestra/core/pose/frames.ts';
import { solveTwoBone } from '@pawchestra/core/pose/ik.ts';
import { preparePoses } from '@pawchestra/core/pose/plan.ts';
import { poseAt } from '@pawchestra/core/pose/pose-at.ts';
import type { AnimalPose, Transport } from '@pawchestra/core/pose/types.ts';
import type { Score } from '@pawchestra/core/score/types.ts';

/** In the axes of the model. */
interface HandTarget {
  readonly wrist: Vector3;
  /** The world rotation of the hand. */
  readonly hand: Quaternion;
  /** The direction to which the elbow points. */
  readonly pole: Vector3;
}

/** The bones that `poseAt()` turns to look at the conductor or for the idle motion. */
const LOOK_BONES: readonly BoneName[] = ['neck', 'head', 'earL', 'earR', 'tail1', 'tail2'];

export const PLAYING: Transport = {
  playing: true,
  changedAtWall: -100,
  before: null,
  startSec: 0,
  seekStart: false,
  endedAtSong: false,
  holdSec: 3,
  leadSec: Number.POSITIVE_INFINITY,
};

/** The share of a note at which the views page takes the pose of a player. */
const NOTE_SHARE = 0.4;

const X_AXIS = new Vector3(1, 0, 0);

const Z_AXIS = new Vector3(0, 0, 1);

function bindPosition(model: PlayerModel, name: BoneName): Vector3 {
  return new Vector3(...(model.skeleton.positions[boneIndex(name)] ?? [0, 0, 0]));
}

/** Makes a pose from world rotations of some bones. Each other bone keeps no turn of its own. */
function poseOfWorld(model: PlayerModel, world: ReadonlyMap<BoneName, Quaternion>): AnimalPose {
  const rotations = new Float32Array(BONE_NAMES.length * 4);
  const worldOf: Quaternion[] = [];
  for (const [i, name] of BONE_NAMES.entries()) {
    const parent = model.skeleton.parents[i] ?? -1;
    const parentWorld = (parent >= 0 ? worldOf[parent] : undefined) ?? new Quaternion();
    const target = world.get(name);
    const turn = target ? parentWorld.clone().invert().multiply(target) : new Quaternion();
    worldOf.push(target ?? parentWorld);
    setBoneRotation(rotations, i, turn);
  }
  return { rotations, rootOffset: [0, 0, 0], slideOffset: [0, 0, 0], blink: 0 };
}

/** Calculates a static pose with the two-bone IK (design 4.7). `null` keeps the arm down. */
function armsPose(
  model: PlayerModel,
  hands: { readonly L: HandTarget | null; readonly R: HandTarget | null },
): AnimalPose {
  const world = new Map<BoneName, Quaternion>();
  for (const side of ['L', 'R'] as const) {
    const target = hands[side];
    if (!target) {
      continue;
    }
    const shoulder = bindPosition(model, `upperArm${side}`);
    const elbow = bindPosition(model, `forearm${side}`);
    const wrist = bindPosition(model, `hand${side}`);
    const joints = solveTwoBone(
      shoulder,
      target.wrist,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(wrist),
      target.pole,
    );
    world.set(
      `upperArm${side}`,
      new Quaternion().setFromUnitVectors(
        new Vector3().subVectors(elbow, shoulder).normalize(),
        new Vector3().subVectors(joints.elbow, shoulder).normalize(),
      ),
    );
    world.set(
      `forearm${side}`,
      new Quaternion().setFromUnitVectors(
        new Vector3().subVectors(wrist, elbow).normalize(),
        new Vector3().subVectors(joints.wrist, joints.elbow).normalize(),
      ),
    );
    world.set(`hand${side}`, target.hand);
  }
  return poseOfWorld(model, world);
}

/**
 * Calculates the pose of a wind player that holds the grips of its instrument, for a species that
 * plays no wind instrument on the stage.
 */
export function gripPose(model: PlayerModel): AnimalPose | null {
  const { grips } = model.instrument;
  if (!grips.palmL && !grips.palmR) {
    return null;
  }
  const target = (
    grip: typeof grips.palmL,
    palm: Vec3,
    wristBone: BoneName,
    out: number,
  ): HandTarget | null => {
    if (!grip) {
      return null;
    }
    const hand = new Quaternion().setFromAxisAngle(Z_AXIS, -out * 60 * MathUtils.DEG2RAD);
    const palmOffset = new Vector3(...palm)
      .sub(bindPosition(model, wristBone))
      .applyQuaternion(hand);
    return {
      wrist: new Vector3(...placePoint(model.pieces, grip)).sub(palmOffset),
      hand,
      pole: new Vector3(out * 0.35, -1, 0.5),
    };
  };
  return armsPose(model, {
    L: target(grips.palmL, model.body.palmL, 'handL', -1),
    R: target(grips.palmR, model.body.palmR, 'handR', 1),
  });
}

export function conductorPose(model: PlayerModel): AnimalPose {
  const h = model.body.headHeight;
  return armsPose(model, {
    R: {
      wrist: bindPosition(model, 'upperArmR').add(new Vector3(0.45 * h, 0.45 * h, -0.45 * h)),
      hand: new Quaternion()
        .setFromAxisAngle(Z_AXIS, -15 * MathUtils.DEG2RAD)
        .multiply(new Quaternion().setFromAxisAngle(X_AXIS, 100 * MathUtils.DEG2RAD)),
      pole: new Vector3(1, -0.6, 0.4),
    },
    L: {
      wrist: bindPosition(model, 'upperArmL').add(new Vector3(-0.05 * h, -0.75 * h, -0.55 * h)),
      hand: new Quaternion().setFromAxisAngle(X_AXIS, 50 * MathUtils.DEG2RAD),
      pole: new Vector3(-0.6, -1, 0.4),
    },
  });
}

/** Copies a pose of `poseAt()` for a still view: the head looks to the front, and the eyes are open. */
export function stillPose(pose: AnimalPose): AnimalPose {
  const rotations = Float32Array.from(pose.rotations);
  for (const bone of LOOK_BONES) {
    rotations.set(IDENTITY, boneIndex(bone) * 4);
  }

  const copy = ([x, y, z]: readonly [number, number, number]): [number, number, number] => [
    x,
    y,
    z,
  ];
  return {
    rotations,
    rootOffset: copy(pose.rootOffset),
    slideOffset: copy(pose.slideOffset),
    instrumentOffset: copy(pose.instrumentOffset ?? [0, 0, 0]),
    pawTurnL: pose.pawTurnL ?? null,
    pawTurnR: pose.pawTurnR ?? null,
    pawBendR: pose.pawBendR ?? 0,
    blink: 0,
  };
}

/** Calculates the playing pose of the first player of each species and instrument that plays a note (design 5.1). */
export function playingPoses(
  score: Score,
  layout: SceneLayout,
): Map<`${SpeciesId} ${InstrumentId}`, AnimalPose> {
  const plan = preparePoses(score, layout, 1);
  const poses = new Map<`${SpeciesId} ${InstrumentId}`, AnimalPose>();
  for (const [i, place] of layout.players.entries()) {
    const key = `${place.cast.species} ${place.cast.instrument}` as const;
    if (poses.has(key)) {
      continue;
    }
    const note = score.notes.find(
      (n) => n.seatIndex === place.cast.seatIndex && n.player === place.cast.player,
    );
    if (!note) {
      continue;
    }
    const time = note.startSec + NOTE_SHARE * (note.endSec - note.startSec);
    const pose = poseAt(plan, time, 0, PLAYING, []).players[i];
    if (!pose) {
      continue;
    }
    poses.set(key, stillPose(pose));
  }
  return poses;
}
