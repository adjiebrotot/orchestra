import { MathUtils, Quaternion, Vector3 } from 'three';

import { smoothstep } from '../math.ts';
import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import type { SpeciesId } from '../models/species.ts';
import { placePoint } from '../models/instruments/hold.ts';
import type { PiecePoint } from '../models/instruments/types.ts';
import { IDENTITY, ORIGIN, toQuat, toVec3 } from '../models/tuples.ts';
import type { Quat, Vec3 } from '../models/tuples.ts';
import { NO_TURN, X_AXIS, Y_AXIS, Z_AXIS } from './axes.ts';
import { mixPole, mixRotation } from './blend.ts';
import type { InstrumentOf } from './family.ts';
import { NECK_SHARE, createFrame, posePoint, setBoneRotation, setFromBasis } from './frames.ts';
import type { Frame, TorsoFrames } from './frames.ts';
import { hangingArm, hangingHand, hangingWrist } from './hang.ts';
import type { HangAngles, HangingArm } from './hang.ts';
import { armRig, createArmTask, handToward, poseShoulder, writeArm, writeCurl } from './ik.ts';
import type { ArmRig } from './ik.ts';
import { lapHand } from './lap.ts';
import type { LapHand } from './lap.ts';
import { headBow } from './far-mouth.ts';
import {
  elbowOutTurn,
  keepBent,
  keepMoveBend,
  liftShoulder,
  shoulderLift,
  turnPoleOut,
} from './round-arms.ts';
import type { WindState } from './wind-notes.ts';

/** The woodwinds and the brass of design 4.6. */
export type WindInstrument = InstrumentOf<'woodwind' | 'brass'>;

/**
 * The values of the hold of each wind instrument (design 5.3). The directions are in the model
 * axes of the bind pose: the player faces -z, and its left is -x.
 */
export interface WindHold {
  /** The forward turn of the right shoulder bone around y, in radians. */
  readonly reach: number;
  /** The forward turn of the left shoulder bone around y, in radians. */
  readonly reachL: number;
  /** The directions to which the elbows point. */
  readonly poleL: Vec3;
  readonly poleR: Vec3;
  readonly restPoleL: Vec3;
  readonly restPoleR: Vec3;
  /**
   * The out swing that the arms of the body that the hold fits need (`armOut()`, design 5.3), in
   * radians. `null` keeps the elbows of the hold on each body.
   */
  readonly roundArms: number | null;
  /**
   * The mouth share of the body that the hold fits (`mouthShare()`, design 5.3). `null` keeps the
   * head of the hold on each body.
   */
  readonly farMouth: number | null;
  /** The rotation of the `instrument` bone while the player plays, relative to the chest. */
  readonly play: Quat;
  /** The rotation of the `instrument` bone in the rest pose, relative to the chest. */
  readonly rest: Quat;
  /**
   * The move of the `instrument` bone in the rest pose, in head heights, in the axes of the chest.
   * With {@link WindHold.restArms}, the move starts at the place from the hanging arms.
   */
  readonly restShift: Vec3;
  /**
   * The arms in the rest pose from the hanging arms of the body (`hangingArm()`, design 5.2).
   * `null` keeps the rest place of {@link WindHold.restShift} and the rest elbows of the hold.
   */
  readonly restArms: { readonly L: HangAngles; readonly R: HangAngles } | null;
  /** The turn of the head to the left while the player plays, in radians (design 5.3). */
  readonly headTurn: number;
  /**
   * The forward lean of the spine while the player plays, in radians, on top of the breath. A
   * negative lean turns the upper body back.
   */
  readonly lean: number;
  /**
   * The move of the mouthpiece from the mouth of the bind pose, in head heights, in the bind axes
   * of the head.
   */
  readonly lipShift: Vec3;
  /**
   * The left paw in the rest pose when it leaves its grip (design 5.2, 5.3), or `null` to keep
   * the left palm on its grip.
   */
  readonly restFreeL: FreePaw | null;
  /**
   * The move of the instrument at the middle of the lift and the lowering, in head heights: out
   * to the left, up, and forward (design 5.2, "Wind moves around the chest"). The move grows and
   * shrinks with `4 w (1 - w)` of the weight `w` of the playing pose. On a straight line, the left
   * arm of the tan fox went 7.9 cm into the chest. A large move turned the arms of the monkey up
   * to 1333° each second.
   */
  readonly moveArc?: Vec3;
  /**
   * The side of each paw that faces its tube (`palm`, `back`, or `none`, {@link faceTube}):
   * `palm` closes the fingers around the front (`docs/reference/wind-technique.md` 2.3), `back`
   * passes the tube through the closed paw, and `none` keeps the roll of the shoulder.
   */
  readonly faceTube: readonly [left: TubeFace, right: TubeFace];
  /**
   * The share of the part along the tube that the aim of each paw on its grip loses in the
   * playing pose ({@link aimAcross}). A share below 0 points the paw more along the tube, as in
   * the bell of the horn.
   */
  readonly aimAcross: number;
  /**
   * The share, from -1 to 1, of the side direction across the tube in the aim of each paw in the
   * playing pose ({@link aimSide}). A share below 0 turns the paw toward the opposite side
   * direction.
   */
  readonly aimSide: readonly [left: number, right: number];
  /**
   * The sign of the side direction across the tube in the aim of each paw, 1 or -1, or `null`
   * for the sign of the playing pose ({@link aimSignOf}). A shared hold takes the signs of its
   * accepted player so a paw near the plane of its shoulder and its tube does not turn about
   * 180° on another body.
   */
  readonly aimSigns: readonly [left: number, right: number] | null;
  /**
   * The move of the grip of the left palm from the grip of the instrument, in head heights, in
   * the axes of the tube ({@link shiftGrip}): along the tube from the mouthpiece, toward the
   * axis of the tube, and across the tube away from the shoulder of the paw.
   */
  readonly gripShiftL: Vec3;
  readonly gripShiftR: Vec3;
  /**
   * The move of the grip in the rest pose, as {@link WindHold.gripShiftL}, or `null` for the
   * move of the playing pose.
   */
  readonly restGripShiftL: Vec3 | null;
  readonly restGripShiftR: Vec3 | null;
  /**
   * The share, from 0 to 1, of the roll and the aim of the playing pose that a paw on its grip
   * keeps in the rest pose.
   */
  readonly restAim: number;
  /**
   * The curl of the fingers around the tube, in radians (left, right), or `null` for the curls
   * of {@link WIND_BODY}.
   */
  readonly gripCurl: readonly [left: number, right: number] | null;
  /**
   * The curl of the fingers in the play, in radians (left, right), or `null` to keep
   * {@link WindHold.gripCurl}.
   */
  readonly playCurl: readonly [left: number, right: number] | null;
  /**
   * Whether the lift and the lowering move each grip around the axis of its tube
   * ({@link aroundTube}), so a grip does not cross the axis and flip the paw.
   */
  readonly gripAround: boolean;
  /**
   * The weight of the playing pose, above 0 up to 1, at which a paw ends each change of its grip
   * in the lift ({@link gripStep}), so the instrument rides in the closed paws over the rest of
   * the move.
   */
  readonly gripStep: number;
}

type TubeFace = 'palm' | 'back' | 'none';

/** The left paw of a wind hold that leaves its grip in the rest pose (`WindHold.restFreeL`). */
export interface FreePaw extends LapHand {
  /**
   * The move of the wrist at the middle of the lift and the lowering, in head heights: out to
   * the left, up, and forward. The move grows and shrinks with `4 s (1 - s)` of the share `s` of
   * the grip step.
   */
  readonly arc: Vec3;
  /** The forward angles of the hanging arm of a standing player (`HANG` when missing). */
  readonly hang?: HangAngles;
  /**
   * The turn of the hanging paw of a standing player around its long axis, in radians (0 when
   * missing).
   */
  readonly hangRoll?: number;
  /**
   * The largest distance from the shoulder joint to the wrist in the middle of the lift and the
   * lowering, as a share of the length of the arm (`keepMoveBend()`, design 5.2).
   */
  readonly moveReach?: number;
}

/**
 * The elbows of a wind player point out and forward, level with the line of the arm, unless a
 * hold turns them down. The elbows down and out, (0.6, -1, 0.2), put the arms of the woodwinds and
 * the horn up to 0.3 H into the thighs and 0.2 H into the belly in the play.
 */
const POLE_L: Vec3 = [-1, 0, -1];
const POLE_R: Vec3 = [1, 0, -1];

const WOODWIND = {
  reach: 0,
  reachL: 0,
  poleL: POLE_L,
  poleR: POLE_R,
  restPoleL: POLE_L,
  restPoleR: POLE_R,
  roundArms: null,
  farMouth: null,
  play: IDENTITY,
  rest: IDENTITY,
  restShift: [0, 0, 0],
  restArms: null,
  headTurn: 0,
  lean: 0,
  lipShift: [0, 0, 0],
  restFreeL: null,
  faceTube: ['none', 'none'],
  aimAcross: 0,
  aimSide: [0, 0],
  aimSigns: null,
  gripShiftL: [0, 0, 0],
  gripShiftR: [0, 0, 0],
  restGripShiftL: null,
  restGripShiftR: null,
  restAim: 0,
  gripCurl: null,
  playCurl: null,
  gripAround: false,
  gripStep: 0.3,
} as const satisfies WindHold;

/**
 * Gives a rotation of the `instrument` bone: a turn around x (positive moves the lower end
 * forward), then around z (positive moves the lower end to the right), in degrees, after `first`.
 * The hold tools take it as the value of a `--set` (`tools/rig/src/hold-sets.ts`).
 */
export function holdTurn(x: number, z: number, first: Quat = IDENTITY): Quat {
  return toQuat(
    new Quaternion()
      .setFromAxisAngle(X_AXIS, x * MathUtils.DEG2RAD)
      .multiply(new Quaternion().setFromAxisAngle(Z_AXIS, z * MathUtils.DEG2RAD))
      .multiply(new Quaternion(...first)),
  );
}

function curls(left: number, right: number): readonly [left: number, right: number] {
  return [left * MathUtils.DEG2RAD, right * MathUtils.DEG2RAD];
}

/**
 * The direction of the flute in the bind pose, in degrees (`woodwindRotation()` of
 * `models/instruments/woodwinds.ts`).
 */
const FLUTE_BIND = { forward: 10, down: 8 } as const;

/**
 * Gives the rotation of a tube from +x with the keys near `keys`, angled `forward` to the front
 * of the right side and `down` below the level, in degrees.
 */
function tubeAim(forward: number, down: number, keys: Vec3 = [0, 1, 0]): Quaternion {
  const f = forward * MathUtils.DEG2RAD;
  const d = down * MathUtils.DEG2RAD;
  const along = new Vector3(Math.cos(d) * Math.cos(f), -Math.sin(d), -Math.cos(d) * Math.sin(f));
  const up = new Vector3(...keys).projectOnPlane(along).normalize();
  return setFromBasis(new Quaternion(), along, up);
}

/**
 * Gives the turn of the `instrument` bone of the flute from its bind direction, in degrees, in
 * the axes of the chest (design 5.3).
 */
function fluteTurn(forward: number, down: number, keys: Vec3 = [0, 1, 0]): Quat {
  return toQuat(
    tubeAim(forward, down, keys).multiply(tubeAim(FLUTE_BIND.forward, FLUTE_BIND.down).invert()),
  );
}

/** In degrees. */
const FOX_HEAD_TURN = 30;

/**
 * The turn of the right end of the flute of the flutist fox back from square to the face, in
 * degrees. Square to the face, or at 5° or 12° back, the front of the right shoulder folds in
 * each play sample. From 7° to 11° back it folds 0.7% of the play samples.
 */
export const FOX_FLUTE_BACK = 9;

/**
 * The forward swing of the upper arm and the forward bend of the elbow of the free left arm of
 * the standing tan fox, in degrees (`docs/reference/wind-technique.md` 2.4). The `HANG` angles
 * of 20° and 60° point the forearm almost level in front of the slim body.
 */
const FOX_HANG = [20, 20] as const;

/**
 * The larger `armOut()` of the accepted player of each shared hold, in degrees (design 5.3): the
 * tan fox (23°), the wolf (12°), and the monkey (16°).
 */
const ROUND_ARMS_FIT = { flute: 23, clarinet: 12, trumpet: 16 } as const;

/**
 * The mouth share of the body that the shared trumpet hold fits (design 5.3). The flute has no
 * rule: with the bow, the wolf and the beaver flutists failed the grip turn of the left paw, and
 * the forearms of the heavy bodies stayed in the turned head.
 */
const FAR_MOUTH_FIT = 0.9;

/**
 * The turn of the horn in the rest pose (design 5.2), so the bell hangs beside the right thigh
 * and the mouthpiece points away from the face (`docs/reference/wind-technique.md` 2.2).
 */
const HORN_REST_TURN = toQuat(
  new Quaternion()
    .setFromAxisAngle(Y_AXIS, -15 * MathUtils.DEG2RAD)
    .multiply(new Quaternion().setFromAxisAngle(Z_AXIS, 9 * MathUtils.DEG2RAD)),
);

/**
 * The holds of the winds. In the rest pose, each instrument moves off the mouth, to the side and
 * a little forward, and tilts, so that the arms that hold it stay out of the body (design 5.3).
 */
export const WIND_HOLDS = {
  // The flute hold of each seated body (design 4.6, 5.3; docs/reference/wind-technique.md 2.4).
  // With the side signs from the geometry, the right paw of 7 recast bodies turned 151° to 179°
  // from the accepted grip. With square shoulders, the upper arms of the recast wolf, beaver, and
  // pig went 2.8 cm to 5.1 cm into the body, and their paws missed their grips by 1.2 cm to
  // 2.8 cm. With the left grip of the fox, the left paw of the recast beaver, dog, and pig turned
  // 172° to 179° on its forearm.
  flute: {
    ...WOODWIND,
    roundArms: ROUND_ARMS_FIT.flute * MathUtils.DEG2RAD,
    reach: 20 * MathUtils.DEG2RAD,
    reachL: 20 * MathUtils.DEG2RAD,
    headTurn: FOX_HEAD_TURN * MathUtils.DEG2RAD,
    lipShift: [0, -0.05, 0],
    play: fluteTurn(FOX_HEAD_TURN - FOX_FLUTE_BACK, 8),
    poleL: [-1, -0.5, -0.3],
    poleR: [1, -1.4, -0.3],
    rest: holdTurn(0, -15, fluteTurn(0, 80, [0, 0, -1])),
    restArms: {
      L: { forward: FOX_HANG[0] * MathUtils.DEG2RAD, bend: FOX_HANG[1] * MathUtils.DEG2RAD },
      R: { forward: 20 * MathUtils.DEG2RAD, bend: 40 * MathUtils.DEG2RAD },
    },
    restFreeL: {
      lap: { along: 0.45, offset: [-0.5, -0.55, -0.12] },
      palm: [0.85, -0.37, 0.38],
      fingers: [0, -1, -0.3],
      arc: [0.57, 0.04, 0.31],
    },
    faceTube: ['palm', 'palm'],
    aimAcross: 1,
    aimSide: [0.5, -0.5],
    aimSigns: [-1, -1],
    gripShiftL: [-0.04, 0, -0.02],
    gripShiftR: [0, 0, -0.14],
    restGripShiftR: [-0.45, -0.13, -0.08],
    gripCurl: curls(115, 106),
    gripAround: true,
  },
  // With no `reach`, the right palm is at 1.04 of 97% of the reach. With `restPoleL` at
  // (-1, -1, -1), the left upper arm of the mouse goes 0.027 H into the trunk at the start of the
  // lift.
  oboe: {
    ...WOODWIND,
    reach: 20 * MathUtils.DEG2RAD,
    poleL: [-1, -1, -1],
    restPoleL: [-1.5, -1, -1],
    restPoleR: [0.5, -1, -0.5],
    rest: holdTurn(9, 27),
    restShift: [-0.13, 0, -0.02],
  },
  // The clarinet hold of each seated body (design 4.6, 5.3; docs/reference/wind-technique.md 3).
  // The mouthpiece stays at the mouth: with the 0.4 H of the wolf back under its long muzzle, the
  // forearms of the recast cat, panda, pig, and polar bear went 7.6 cm to 12.5 cm into the body.
  // With both paws on their grips at the middle of the hanging palms, the arms of each recast body
  // went 3 cm to 16 cm into the body at rest.
  clarinet: {
    ...WOODWIND,
    roundArms: ROUND_ARMS_FIT.clarinet * MathUtils.DEG2RAD,
    reach: 35 * MathUtils.DEG2RAD,
    reachL: 20 * MathUtils.DEG2RAD,
    play: holdTurn(5, 0),
    rest: holdTurn(-25, 0),
    poleL: [-0.3, -1, 0],
    poleR: [0.3, -1, 0],
    restArms: {
      L: { forward: 20 * MathUtils.DEG2RAD, bend: 80 * MathUtils.DEG2RAD },
      R: { forward: 20 * MathUtils.DEG2RAD, bend: 80 * MathUtils.DEG2RAD },
    },
    restFreeL: {
      lap: { along: 0.45, offset: [-0.5, -0.55, -0.12] },
      palm: [0.85, -0.37, 0.38],
      fingers: [0, -1, -0.3],
      arc: [0.3, 0.04, 0.31],
    },
    faceTube: ['palm', 'palm'],
    aimAcross: 1,
    aimSide: [0.25, 0.25],
    aimSigns: [-1, 1],
    gripShiftL: [0.15, 0.14, -0.11],
    gripShiftR: [0.05, 0.19, -0.11],
    restAim: 1,
    gripCurl: curls(115, 115),
  },
  // With no play turn, the right forearm goes 0.21 H into the right thigh.
  bassoon: {
    ...WOODWIND,
    play: holdTurn(20, 20),
    poleR: [0.5, -1, -0.5],
    restPoleL: [-1, 0, 0],
    restPoleR: [0.5, -1, -0.5],
    rest: holdTurn(-16, -1, holdTurn(30, 26)),
    restShift: [-0.17, -0.04, -0.02],
  },
  // The horn hold of each body (design 5.3; docs/reference/wind-technique.md 2.2; `HORN_PLANE` of
  // `models/instruments/brass.ts`). The right paw lies in the bell, pointing along its axis
  // (`aimAcross` below 0) with the back of the paw toward the axis.
  horn: {
    ...WOODWIND,
    poleR: [0.6, -1, -0.5],
    restPoleL: [-0.5, -1, -0.5],
    restPoleR: [0.5, -1, 0],
    rest: HORN_REST_TURN,
    restShift: [0.05, -0.45, -0.1],
    faceTube: ['none', 'back'],
    aimAcross: -1.5,
    restAim: 1,
  },
  // Both shoulders turn forward (`docs/reference/wind-technique.md` 2.1): with square shoulders,
  // the paws of most recast bodies miss the valves. With the head up (no `farMouth`), 11 recast
  // bodies missed the valves by 9 mm to 229 mm. With the roll of the shoulder, the right paw of
  // each recast body stood up behind the valves, 53° to 70° from the palm of the monkey. With
  // `reach` at 34°, the right paw of the dog missed its grip by 1.4 mm. With 45°, the right arm of
  // the deer folded. With `aimSide` at 0.8, the right paw of the dog missed its grip by 24 mm.
  trumpet: {
    ...WOODWIND,
    reach: 37 * MathUtils.DEG2RAD,
    reachL: 34 * MathUtils.DEG2RAD,
    roundArms: ROUND_ARMS_FIT.trumpet * MathUtils.DEG2RAD,
    farMouth: FAR_MOUTH_FIT,
    poleL: [-0.5, -1, -1],
    poleR: [1, -1, -1],
    restPoleL: [-1, -1, -1],
    restPoleR: [1, -1, -1],
    rest: holdTurn(-3, -20, holdTurn(-50, 0)),
    restShift: [0.19, 0.03, -0.03],
    faceTube: ['none', 'palm'],
    aimSide: [0, 0.4],
  },
  // Even with the right shoulder turned forward, the arm reaches only the first part of the slide
  // travel (design 5.3).
  trombone: {
    ...WOODWIND,
    reach: 45 * MathUtils.DEG2RAD,
    poleL: [-0.5, -1, -1],
    poleR: [0.5, -1, -0.5],
    restPoleL: [-0.5, -1, 0],
    restPoleR: [1, -1, -1],
    rest: holdTurn(-14, -2, holdTurn(-45, 0)),
    restShift: [-0.14, 0.05, -0.28],
  },
  tuba: {
    ...WOODWIND,
    poleL: [-1, -1, -1],
    poleR: [1, -1, -1],
    restPoleL: [-1, 0, -0.3],
    restPoleR: [1, -1, -1],
    rest: holdTurn(1, -13, holdTurn(-10, 30)),
    restShift: [-0.01, 0.02, -0.03],
  },
} as const satisfies Readonly<Record<WindInstrument, WindHold>>;

/**
 * The flute hold of the tan fox (design 5.3; Debost and George,
 * `docs/reference/wind-technique.md` 2.4).
 *
 * - `lipShift`: further back, the lip plate goes deeper into the face before the hole reaches the
 *   lip.
 * - `reachL`: with a square left shoulder, the root of the left upper arm goes 2.4 cm into the
 *   shoulder in each play sample, and with 10°, 1.6 cm.
 * - `gripShiftL`: with 0.12 H across, the paw lay 0.8 cm off the flute and its finger tips 1.5 cm
 *   off. With 0.04 H, the finger tips stood 1.3 cm off.
 * - `aimSigns`: the right paw lies nearly in the plane of its shoulder and its tube, so the sign
 *   from the geometry flipped from -1 to 1 on the short arms of the Tripo fox and turned the right
 *   palm up under the flute.
 * - `aimSide` and `poleR`: with -0.5 on the right, the paw bent 57°. With -0.6, it bent 70° (the
 *   limit). With -0.4, the palm turned 58° from the axis. With `poleR` at (1.2, -1.4, -0.3), the
 *   right forearm twisted 48° against 39° now.
 * - `restAim` and `gripStep`: with the roll of the play at rest, the right paw passes through the
 *   tube and turns 175°. With a rest grip 0.376 H nearer the lip plate, the flute slid 16 cm
 *   through the paw. With `gripStep` at 0.3, the free left paw twisted up to 143° on its forearm.
 *   With 1, it closed on the flute only at the end of the lift.
 * - `restFreeL`: the top of the left thigh lies about 0.45 m below the shoulder, past the 0.338 m
 *   reach of the left arm, so the paw rests on the haunch near the hip (out of reach, the forearm
 *   turned 2219° each second in the lift). With the palm toward the body and the fingers down, the
 *   paw twisted 77° at rest. In line with no roll, it twisted 124°. With no `hangRoll`, the
 *   hanging left paw twisted 138° on its forearm. With 90°, it twisted 53°. With no `moveReach`,
 *   the arm stayed straight over most of the lift and the elbow folded 11° in 0.01 s.
 * - `restPoleL` and `restPoleR`: with (-0.3, -1, 0.7), the left upper arm went 1.8 cm into the
 *   body at rest and 2.5 cm in the lift. With (-0.6, -1, 0.4), it rolled 34° against 28°. With
 *   (0.8, -1, 0.6) on the right, the right forearm twisted 55°.
 * - `gripCurl`: with 90° on the left, the knuckle crease folded 20 faces on the mesh with 12
 *   knuckle steps. With 65° on the right, the right paw let the flute go at rest and in the lift
 *   (1.1 cm in place of 0.6 cm).
 * - `restShift` and `lap.offset`: the rest values in H are scaled by 0.835 from the 0.323 m head
 *   to the 0.387 m head. With the old values, the flute moved 20% further out and the right
 *   forearm twisted 47°. With (0.668, -0.758, 0.313), the foot hung beside the right thigh.
 */
const FOX_FLUTE = {
  ...WOODWIND,
  headTurn: FOX_HEAD_TURN * MathUtils.DEG2RAD,
  reachL: 20 * MathUtils.DEG2RAD,
  lipShift: [0, -0.1, 0.125],
  play: fluteTurn(FOX_HEAD_TURN - FOX_FLUTE_BACK, 8),
  poleL: [-1, -1, -0.3],
  poleR: [1.2, -0.4, -0.3],
  rest: holdTurn(0, -15, fluteTurn(0, 80, [0, 0, -1])),
  restShift: [0.62, -0.5, 0.32],
  restPoleL: [-0.5, -1, 0.6],
  restPoleR: [0.8, -1, 0.3],
  restFreeL: {
    lap: { along: 0.45, offset: [-0.158, 0.336, 0.07] },
    palm: [-0.29, 0.37, -0.88],
    fingers: [-0.01, -0.92, -0.38],
    arc: [0.1, 0.1, 0.4],
    hang: {
      forward: FOX_HANG[0] * MathUtils.DEG2RAD,
      bend: FOX_HANG[1] * MathUtils.DEG2RAD,
    },
    hangRoll: 150 * MathUtils.DEG2RAD,
    moveReach: 0.9,
  },
  moveArc: [0.25, 0.3, 0.6],
  faceTube: ['palm', 'palm'],
  aimAcross: 1,
  aimSide: [0.5, -0.45],
  aimSigns: [-1, -1],
  gripShiftL: [-0.04, 0, 0.08],
  gripShiftR: [0, 0, -0.14],
  gripCurl: curls(60, 85),
  gripStep: 0.5,
} as const satisfies WindHold;

/**
 * The turns of the trombone hold of the panda, in degrees (design 5.3;
 * `docs/reference/wind-technique.md` 1.1). At 40° below the level (`down` 25° past the 15° bind
 * angle), the right arm reaches 0.125 m of the slide travel, against 0.095 m at 35°. With the
 * slide 20° to the right, the bell stood at the right knee.
 *
 * A chest that leans forward or turns in the far positions adds no reach: the head and the
 * mouthpiece follow the chest, so the shoulder and the slide move together.
 */
const PANDA_PLAY = {
  right: 10,
  down: 25,
  shoulderL: 35,
  /** Turns the slide from the bind pose to 16° from the vertical at rest. */
  restDown: 59,
} as const;

const PANDA_PLAY_TURN = toQuat(
  new Quaternion()
    .setFromAxisAngle(Y_AXIS, -PANDA_PLAY.right * MathUtils.DEG2RAD)
    .multiply(new Quaternion().setFromAxisAngle(X_AXIS, -PANDA_PLAY.down * MathUtils.DEG2RAD)),
);

/**
 * The trombone hold of the panda (design 5.3; `docs/reference/wind-technique.md` 1.1, 1.7, 1.8).
 *
 * - `reach`: a turn of more than 70° adds no reach.
 * - `gripShiftL` and `gripShiftR`: with 0.07 H toward the tubes on the left, the finger tips
 *   stood 3 cm off them. With 0.2 H down and 0.05 H away on the right, the paw lay a fist below
 *   and beside the slide.
 * - `poleR` and `restPoleR`: with 0.2 out in the play, the right upper arm went 2.6 cm into the
 *   body. At rest, (1.2, -0.7, 0) keeps the roll of the right upper arm at 44° or less. Further
 *   out, it rolled 47°.
 * - `restShift`: at 0.425 H forward, the left paw missed its grip by 6.4 cm.
 */
const PANDA_TROMBONE = {
  ...WIND_HOLDS.trombone,
  reachL: PANDA_PLAY.shoulderL * MathUtils.DEG2RAD,
  play: PANDA_PLAY_TURN,
  rest: holdTurn(-PANDA_PLAY.restDown, 0),
  restShift: [0, -0.1, -0.22],
  poleL: [-0.6, -0.4, -0.7],
  poleR: [1.5, -1, 0],
  restPoleL: [-1.4, -1, -0.3],
  restPoleR: [1.2, -0.7, 0],
  faceTube: ['palm', 'palm'],
  aimAcross: 1,
  aimSide: [0.8, 0.8],
  gripShiftL: [0, 0.02, 0],
  gripShiftR: [0.11, -0.02, 0],
  reach: 70 * MathUtils.DEG2RAD,
  restGripShiftL: [0, 0.04, -0.01],
  restAim: 1,
  gripCurl: curls(130, 120),
  lipShift: [0, -0.057, 0.065],
} as const satisfies WindHold;

/**
 * The mouth share that the oboe hold of the mouse fits (`WindHold.farMouth`). The Tripo mouse
 * has a mouth share of 1.32, so the head bows 15° in the play. With the head up, the arms
 * pointed straight forward, and turning the oboe 15° or 27° forward made the right paw miss its
 * grip by 1.0 cm or 3.1 cm.
 */
const MOUSE_OBOE_FIT = 1.067;

/**
 * The oboe hold of the mouse (design 5.3; `docs/reference/wind-technique.md` 2.3).
 *
 * - `lipShift`: with 0.23 H back, the reed went into the underside of the muzzle 5.1 cm behind
 *   the mouth point.
 * - Play angle (30° from `WIND_HOLDS.oboe`): at 40°, the right paw grasped the oboe in 14% of
 *   the play samples. At 35°, the arm was straight with 0.3 cm to spare.
 * - `reach` and `reachL`: with 20° and 0° of `WIND_HOLDS`, the paws missed their grips by 2.7 cm
 *   and 5.2 cm, and the left upper arm went 2.3 cm into the shoulder.
 * - `gripShiftL` and `gripShiftR`: with -0.08 H on the left, the thumb lay over the reed. With
 *   0.05 H down on the right, the paw lay on the bell. With 0.04 H toward the axis, the left
 *   grip lay on the axis and the paw turned over.
 * - `gripCurl`: with 110° on the left or 90° on the right, that paw grasped in no rest sample.
 *   With 130° and 110°, the digits folded more faces at rest.
 * - `restShift` and `restAim`: 0.45 H below the mouth put an arm 1.3 cm to 1.9 cm into the body.
 *   With `restAim` at 0, the left paw turned 177° on its forearm at rest and flipped in the
 *   lowering.
 * - Elbows: with the level right elbow of `WIND_HOLDS`, the right paw turned 160° on its
 *   forearm. At rest, `restPoleL` at (-1, -0.75, -1) stood out as a cone, and (-0.5, -1, -0.3)
 *   or (-0.7, -1, -0.5) grasped in no rest sample. A lower right elbow put the upper arm 0.8 cm
 *   into the body against 0.6 cm now.
 */
const MOUSE_OBOE = {
  ...WIND_HOLDS.oboe,
  reach: 70 * MathUtils.DEG2RAD,
  reachL: 45 * MathUtils.DEG2RAD,
  farMouth: MOUSE_OBOE_FIT,
  lipShift: [0, -0.005, 0.13],
  rest: holdTurn(-30, 0),
  restShift: [0.1, -0.285, 0.05],
  restPoleL: [-0.8, -1, -0.7],
  restPoleR: [1.5, -0.75, 0.25],
  poleL: [-0.5, -1, 0],
  poleR: [0.5, -1, -0.5],
  faceTube: ['palm', 'palm'],
  aimAcross: 1,
  gripShiftL: [-0.02, 0.06, -0.05],
  gripShiftR: [-0.08, 0.06, -0.05],
  restAim: 1,
  gripCurl: curls(120, 100),
} as const satisfies WindHold;

/** In degrees. */
const BEAVER_SHOULDER_TURN = {
  /** With 35°, the left paw grasped in no play sample. With 45°, it grasped in no rest sample. */
  left: 40,
  /** With 40°, the right paw missed the boot joint by 1.2 cm on the bassoon of 0.7. */
  right: 55,
} as const;

/**
 * The play turn of the bassoon of the beaver, in degrees from the 35° bind lean of
 * `woodwindRotation()` (`docs/reference/wind-technique.md` 3). With the lower end 18° further
 * back, the boot of a bassoon of 0.8 went 8 cm into the belly. Turning the left side 25° forward
 * around the vertical keeps the long joint clear of the left eye from the front left. With 20°
 * and 5° to the right, the bell top crossed the eye.
 */
const BEAVER_PLAY_TURN = {
  forward: 18,
  right: 10,
  leftForward: 25,
} as const;

const BEAVER_PLAY = toQuat(
  new Quaternion()
    .setFromAxisAngle(Y_AXIS, -BEAVER_PLAY_TURN.leftForward * MathUtils.DEG2RAD)
    .multiply(new Quaternion(...holdTurn(BEAVER_PLAY_TURN.forward, BEAVER_PLAY_TURN.right))),
);

/** The rest turn lays the bassoon 56° from the vertical across the belly. */
const BEAVER_REST = holdTurn(0, 20);

/**
 * The bassoon hold of the beaver (design 5.3; `docs/reference/wind-technique.md` 3).
 *
 * - `poleL`: with the left elbow less far out, the left paw twisted 23° on its forearm in the
 *   play against 8° now.
 * - `restShift`: the short arms do not reach lower than 0.15 H below the mouth. With the right
 *   paw alone at the side, the bassoon went through the head in the lift and 13.6 cm into the
 *   right thigh in the lowering.
 * - `gripShiftR` and `restGripShiftL`: with 0.15 H up on the right, the arm did not reach the
 *   boot. With 0.25 H up and 0.08 H across, the claws went 1.6 cm into the boot against 1.1 cm
 *   now. At rest, the play grip left the left finger tips 0.6 cm off the wing joint.
 * - `lipShift`: the reed sits beside the big front teeth. With 0.28 H back on the middle line, it
 *   lay behind the teeth.
 * - `gripCurl`: with 100° on the left, the left paw grasped in no rest sample.
 */
const BEAVER_BASSOON = {
  ...WIND_HOLDS.bassoon,
  reach: BEAVER_SHOULDER_TURN.right * MathUtils.DEG2RAD,
  reachL: BEAVER_SHOULDER_TURN.left * MathUtils.DEG2RAD,
  lipShift: [-0.06, -0.2, 0.15],
  play: BEAVER_PLAY,
  rest: BEAVER_REST,
  restShift: [-0.3, -0.1, -0.2],
  poleL: [-1.2, -1, 0.2],
  poleR: [1, -1, -0.5],
  restPoleL: [-1.6, -1, 0],
  restPoleR: [1, -0.5, 0],
  faceTube: ['palm', 'palm'],
  aimAcross: 1,
  aimSide: [0.25, 0.25],
  gripShiftL: [0, 0.1, -0.1],
  restGripShiftL: [0, 0.1, -0.12],
  gripShiftR: [0.3, 0.15, -0.14],
  restAim: 1,
  gripCurl: curls(110, 120),
} as const satisfies WindHold;

/**
 * The horn hold of the pig (design 5.3; `docs/reference/wind-technique.md` 2.2).
 *
 * - `gripShiftL`: on the grip of the instrument, the toes went into the valve slides and the hoof
 *   grasped the lever line in 27% of the play samples.
 * - Right hoof (`WIND_HOLDS.horn`): with the aim from the shoulder, the hoof went 0.6 cm through
 *   the bell wall. With the palm facing the axis, it twisted 166° against 16° now.
 * - `restPoleL`: with a lower elbow, the left upper arm went 1.7 cm into the shoulder (limit
 *   1.5 cm).
 */
const PIG_HORN = {
  ...WIND_HOLDS.horn,
  reach: 20 * MathUtils.DEG2RAD,
  reachL: 46 * MathUtils.DEG2RAD,
  poleL: [-1, 0.05, -0.5],
  poleR: [1, -0.3, 0.4],
  restPoleL: [-1, 0.6, -0.7],
  restPoleR: [1, -0.3, 0.4],
  gripShiftL: [0, 0.02, 0.05],
} as const satisfies WindHold;

/** The forward turn of the lower end from the 25° of `WIND_HOLDS.clarinet`, in degrees. */
const WOLF_CLARINET_FORWARD = 10;

/**
 * The clarinet hold of the wolf (design 5.3; `docs/reference/wind-technique.md` 1.8, 3;
 * `orchestra-latest.png`, `orchestra-side.png`).
 *
 * - `play` (35° from the vertical): at 45°, the arms do not reach the grips past the long muzzle.
 * - `reach` and `reachL`: with 35° and 20° of `WIND_HOLDS`, the right paw missed its grip by
 *   2.0 cm.
 * - `gripShiftL`, `gripShiftR`, and `aimSide`: with the shared 0.14 H and 0.19 H toward the axis
 *   and a side aim of 0.25, the finger tips stood 2.2 cm to 2.6 cm off the tube. Moving the left
 *   grip 0.15 H down keeps `PAW_TURN` of `models/body-rig.ts` from turning the paw up along the
 *   tube.
 * - `gripCurl`: with 115° on the right, the paw grasped in 79% of the play samples. With 125°
 *   and more, the tips curl past the tube.
 * - Rest pose: with a rest grip 0.45 H up the tube, the clarinet slid 16 cm through the right
 *   paw. With the upper arm straight down and the elbow bent 70°, the right forearm went 3.8 cm
 *   into the belly at the start of the lift (1.0 cm now, limit 1.5 cm). With both paws in front
 *   of the belly, the arms went up to 10.6 cm into it. A left paw on the thigh went 14 cm into
 *   it. With `restArms.L` at 20° and 30°, the paw stood in the air in front of the hip.
 */
const WOLF_CLARINET = {
  ...WIND_HOLDS.clarinet,
  roundArms: null,
  reach: 45 * MathUtils.DEG2RAD,
  reachL: 30 * MathUtils.DEG2RAD,
  poleL: [-0.6, -1, 0],
  poleR: [0.6, -1, 0],
  rest: holdTurn(-30, -10),
  restArms: {
    L: { forward: 5 * MathUtils.DEG2RAD, bend: 15 * MathUtils.DEG2RAD },
    R: { forward: 25 * MathUtils.DEG2RAD, bend: 10 * MathUtils.DEG2RAD },
  },
  restShift: [0, -0.17, 0.05],
  aimSigns: null,
  aimSide: [0.5, 0.5],
  gripShiftL: [0.15, 0.06, -0.11],
  gripShiftR: [0.05, 0.11, -0.11],
  lipShift: [0, -0.1, 0.21],
  gripCurl: curls(115, 105),
  play: holdTurn(WOLF_CLARINET_FORWARD, 0),
  moveArc: [0.4, 0.4, 0.8],
} as const satisfies WindHold;

/**
 * The trumpet hold of the monkey (design 5.3; `docs/reference/wind-technique.md` 2.1).
 *
 * - `farMouth`, `play`, and `lean` (with `SpeciesParams.trumpetScale` at 0.75): with the full
 *   trumpet at this angle, the right paw missed its grip by 2.4 cm. With the trumpet 25° further
 *   down and the spine 12° back, the bell went behind the music stand.
 * - `gripCurl` and `playCurl`: with 109° on the left, the finger tips stood 1.1 cm off, and with
 *   110° in the play the left paw let the casings go. On the right, 92° in the play folded 21
 *   faces against 18 with 85° on the mesh with 12 knuckle steps. 80° held the valves in only 81%
 *   of the play samples and 39% of the lift.
 * - `aimSide` and `gripShiftR`: with 0.7 on the right, the paw bent 37° against 20° now. With no
 *   move toward the shoulder, the right palm grasped in 21% of the play samples. With 0.04 H, the
 *   two paws went 1.6 cm into each other.
 * - `restArms`: with both paws on the trumpet at the hanging arms, the elbows went 5.7 cm into
 *   the belly. With the right elbow bent 60°, the paw stood up at the wrist. With the right upper
 *   arm 20° forward, its root went 1.7 cm into the body.
 */
const MONKEY_TRUMPET = {
  ...WIND_HOLDS.trumpet,
  roundArms: null,
  farMouth: 0.92,
  reach: 70 * MathUtils.DEG2RAD,
  reachL: 70 * MathUtils.DEG2RAD,
  play: holdTurn(-5, 0),
  lean: -5 * MathUtils.DEG2RAD,
  poleL: [-1, -1, 0],
  poleR: [1, -1, 0],
  faceTube: ['palm', 'palm'],
  aimSide: [0, 0.35],
  gripShiftR: [-0.06, 0, -0.05],
  restShift: [0, 0, 0],
  restArms: {
    L: { forward: 15 * MathUtils.DEG2RAD, bend: 20 * MathUtils.DEG2RAD },
    R: { forward: 30 * MathUtils.DEG2RAD, bend: 25 * MathUtils.DEG2RAD },
  },
  restFreeL: {
    lap: { along: 0.45, offset: [-0.5, -0.55, -0.12] },
    palm: [0.85, -0.37, 0.38],
    fingers: [0, -1, -0.3],
    arc: [0.3, 0.04, 0.31],
  },
  moveArc: [0.1, 0.2, 0.2],
  restAim: 1,
  gripCurl: curls(130, 92),
  playCurl: curls(130, 85),
  lipShift: [0, 0, 0.012],
} as const satisfies WindHold;

/**
 * The tuba hold of the rhino (design 5.3; `docs/reference/wind-technique.md` 1.8, 3).
 *
 * - `play`: with the lower end turned 7° forward, the left paw had 1.7 cm of reach to spare in
 *   place of 6.2 cm.
 * - Elbows: elbows further out (-1.2, -1, 0) changed the belly depth of 5.5 cm of the thick
 *   upper arms by 0.5 cm or less.
 * - `restShift` and `restAim`: with 0.26 H back, the right paw missed its grip by 3.9 cm and the
 *   left claws went 4.7 cm into the tuba. With the small move of `WIND_HOLDS`, the mouthpiece
 *   stayed on the lips. With `restAim` at 0, the left paw flipped in the lowering (17960° each
 *   second).
 * - `gripShiftL` and `aimSide`: with 0.03 H away from the shoulder and no side aim, the finger
 *   tips stood 1.9 cm off the branch and the paw went 2.1 cm into it. With 0.03 H or 0.09 H toward
 *   the shoulder, the tips stood 0.7 cm off.
 * - `gripShiftR`: the move puts the right paw at the front right of the valve branch so the
 *   branch does not hide it from the front and the right front.
 */
const RHINO_TUBA = {
  ...WIND_HOLDS.tuba,
  reach: 45 * MathUtils.DEG2RAD,
  reachL: 40 * MathUtils.DEG2RAD,
  play: holdTurn(0, 25),
  poleL: [-0.75, -1, 0],
  poleR: [0.75, -1, 0],
  rest: holdTurn(-8, 25),
  restShift: [0, -0.04, -0.1],
  restPoleL: [-0.75, -1, 0],
  restPoleR: [0.75, -1, 0],
  faceTube: ['palm', 'palm'],
  aimSide: [0.5, 0],
  gripShiftL: [0.07, 0.135, -0.06],
  gripShiftR: [-0.15, 0, -0.1],
  restAim: 1,
  gripCurl: curls(92, 80),
  lipShift: [0, 0.013, 0.022],
} as const satisfies WindHold;

/**
 * The holds of the species that override {@link WIND_HOLDS} (design 5.3). The tools change them
 * in memory with `--set` (`tools/rig/src/hold-sets.ts`).
 */
export const SPECIES_WIND_HOLDS: Partial<
  Record<SpeciesId, Partial<Record<WindInstrument, WindHold>>>
> = {
  'fox-tan': { flute: FOX_FLUTE },
  panda: { trombone: PANDA_TROMBONE },
  mouse: { oboe: MOUSE_OBOE },
  beaver: { bassoon: BEAVER_BASSOON },
  pig: { horn: PIG_HORN },
  wolf: { clarinet: WOLF_CLARINET },
  monkey: { trumpet: MONKEY_TRUMPET },
  rhino: { tuba: RHINO_TUBA },
};

export function windHoldOf(species: SpeciesId, instrument: WindInstrument): WindHold {
  return SPECIES_WIND_HOLDS[species]?.[instrument] ?? WIND_HOLDS[instrument];
}

/** The sizes of the body and the hand motion of the winds, in radians (design 5.3). */
export const WIND_BODY = {
  /** The spine leans back by this angle at the top of a breath in, at an amplitude of 1. */
  breath: 3 * MathUtils.DEG2RAD,
  /** The head lifts by this angle off the mouthpiece in the rest pose. */
  headLift: 12 * MathUtils.DEG2RAD,
  curlOpen: 15 * MathUtils.DEG2RAD,
  curlClosed: 50 * MathUtils.DEG2RAD,
  curlHold: 35 * MathUtils.DEG2RAD,
  /**
   * The extra curl of a paw with a grip curl (`WindHold.gripCurl`) when all its keys close or
   * all its valves go down.
   */
  keyCurl: 20 * MathUtils.DEG2RAD,
} as const;

const BONES = {
  chest: boneIndex('chest'),
  neck: boneIndex('neck'),
  head: boneIndex('head'),
  instrument: boneIndex('instrument'),
} as const;

/** The left paw of a wind player in the rest pose, off its grip (`WindHold.restFreeL`). */
type FreeRest = (
  | {
      readonly kind: 'lap';
      /** In the model axes. */
      readonly wrist: Vec3;
      /** The world rotation of the `hand` bone, with the root in its bind pose. */
      readonly rotation: Quat;
    }
  | {
      readonly kind: 'hang';
      readonly hang: HangingArm;
      /**
       * The turn of the hanging paw around its long axis, in the axes of the paw
       * ({@link freeRoll}).
       */
      readonly roll: Quat | null;
    }
) & {
  /** In meters, in the model axes, with the root in its bind pose ({@link FreePaw.arc}). */
  readonly arc: Vec3;
  readonly moveReach: number | null;
};

/** The tube that one paw closes around, in the bind pose (`InstrumentGrips.tubeL`). */
interface SideTube {
  /** A point on the axis of the tube. */
  readonly point: Vec3;
  /** The unit direction of the axis. */
  readonly axis: Vec3;
  readonly onSlide: boolean;
}

/** One side of the body of a wind player in the bind pose. */
interface WindSide {
  readonly arm: ArmRig;
  readonly grip: Vec3;
  readonly restGrip: Vec3;
  readonly onSlide: boolean;
  /**
   * `InstrumentGrips.tubeL`, or the line from the left grip to the right grip through the
   * mouthpiece before {@link WindHold.gripShiftL}.
   */
  readonly tube: SideTube;
  /**
   * The sign, 1 or -1, of the side direction across the tube ({@link aimSide}). It is set once
   * so a lift or a lowering does not flip the paw.
   */
  readonly aimSign: number;
  /** The lift of the shoulder bone in each pose, in radians (`shoulderLift()`, design 5.3). */
  readonly lift: number;
}

/** The points of a wind player in the bind pose, in the model axes. */
export interface WindRig {
  readonly hold: WindHold;
  /** The bind position of the `instrument` bone: the mouthpiece at the mouth. */
  readonly pivot: Vec3;
  /** In meters, in the axes of the chest. */
  readonly restOffset: Vec3;
  /** In meters, in the axes of the chest ({@link WindHold.moveArc}). */
  readonly moveArc: Vec3;
  /** The rest elbows of the hold, or of the hanging arms ({@link WindHold.restArms}). */
  readonly restPoleL: Vec3;
  readonly restPoleR: Vec3;
  readonly chestBind: Vec3;
  readonly neckBind: Vec3;
  readonly headBind: Vec3;
  /** In meters (`WindHold.lipShift`). */
  readonly lip: Vec3;
  /**
   * In radians (`headBow()`, design 5.3). The play turn of {@link WindRig.hold} already has the
   * turn of the instrument with the head.
   */
  readonly headBow: number;
  readonly left: WindSide;
  readonly right: WindSide;
  readonly freeL: FreeRest | null;
  /** The unit direction of the trombone slide from the first position, or (0, 0, 0). */
  readonly slideAxis: Vec3;
  /**
   * The part of the slide travel that the right arm reaches, in meters ({@link reachedShare},
   * design 5.3).
   */
  readonly slideReach: number;
}

function gripPoint(model: PlayerModel, grip: PiecePoint | null): Vec3 {
  if (!grip) {
    throw new Error(`The ${model.instrument.id} has no grip of a palm.`);
  }
  return placePoint(model.pieces, grip);
}

/** Gives {@link WindHold.moveArc} in meters, in the axes of the chest. */
function moveArcOf(hold: WindHold, h: number): Vec3 {
  if (!hold.moveArc) {
    return [0, 0, 0];
  }
  const [out, up, forward] = hold.moveArc;
  return [-out * h, up * h, -forward * h];
}

/**
 * Finds the free left paw in the rest pose. When `angles` is set ({@link WindHold.restArms}),
 * the arm hangs also on a seat.
 */
function freeRestOf(
  model: PlayerModel,
  arm: ArmRig,
  rest: FreePaw,
  angles: HangAngles | null,
): FreeRest {
  const h = model.body.headHeight;
  const [out, up, forward] = rest.arc;
  const arc: Vec3 = [-out * h, up * h, -forward * h];
  const moveReach = rest.moveReach ?? null;
  if (angles) {
    return { kind: 'hang', hang: hangingArm(model, arm, angles), roll: null, arc, moveReach };
  }
  if (model.support === 'stand') {
    const roll = rest.hangRoll
      ? toQuat(new Quaternion().setFromAxisAngle(Y_AXIS, rest.hangRoll))
      : null;
    return { kind: 'hang', hang: hangingArm(model, arm, rest.hang), roll, arc, moveReach };
  }
  return { kind: 'lap', ...lapHand(model, arm, rest), arc, moveReach };
}

/**
 * Gives the share of the shoulder turns at `weight`: `weight` for a hold with rest arms, so the
 * arms hang from square shoulders at rest, else 1.
 */
function turnShare(hold: WindHold, weight: number): number {
  return hold.restArms ? weight : 1;
}

function rightShoulderTurn(hold: WindHold, side: WindSide, out: Quaternion, share = 1): Quaternion {
  // A positive turn around y moves the right shoulder forward.
  return liftShoulder(out.setFromAxisAngle(Y_AXIS, hold.reach * share), side.lift, 'R');
}

function leftShoulderTurn(hold: WindHold, side: WindSide, out: Quaternion, share = 1): Quaternion {
  // A negative turn around y moves the left shoulder forward. The subtraction from 0 keeps a turn
  // of 0 at +0, so that a hold with no turn writes the same rotation as no turn.
  return liftShoulder(out.setFromAxisAngle(Y_AXIS, 0 - hold.reachL * share), side.lift, 'L');
}

/**
 * Finds how much of `travel`, in meters, the right arm reaches in the playing pose, in steps of
 * 5 mm, with the chest in its bind pose.
 */
function slideReachOf(rig: Omit<WindRig, 'slideReach'>, travel: number): number {
  if (!rig.right.onSlide || travel <= 0) {
    return 0;
  }
  const chest = { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) };
  const arm = rig.right.arm;
  const turn = rightShoulderTurn(rig.hold, rig.right, new Quaternion());
  const joint = poseShoulder(arm, chest, rig.chestBind, turn).position;
  const reach = arm.reach + new Vector3(...arm.palm).length();
  placeWind(rig, chest, 1);
  const grip = new Vector3();
  const axis = new Vector3(...rig.slideAxis);
  const bind = new Vector3(...rig.pivot);
  let reached = 0;
  for (let s = 0; s <= travel + 1e-9; s += 0.005) {
    grip.fromArray(rig.right.grip).addScaledVector(axis, s).sub(bind);
    if (grip.applyQuaternion(rotation).add(pivot).distanceTo(joint) > reach) {
      break;
    }
    reached = s;
  }
  return reached;
}

/**
 * Finds the sign (1 or -1) of the side direction across the tube in the playing pose, with the
 * chest in its bind pose. Computing it in each frame flipped the side direction in the lowering
 * of the trombone, when the slide turns down and the brace lies across the aim of the paw.
 */
function aimSignOf(rig: Omit<WindRig, 'slideReach'>, side: WindSide): number {
  const chest = { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) };
  placeWind(rig, chest, 1);
  const turn =
    side.arm.side === 'L'
      ? leftShoulderTurn(rig.hold, side, new Quaternion())
      : rightShoulderTurn(rig.hold, side, new Quaternion());
  const from = poseShoulder(side.arm, chest, rig.chestBind, turn);
  const bind = new Vector3(...rig.pivot);
  const target = new Vector3(...side.grip).sub(bind).applyQuaternion(rotation).add(pivot);
  const axis = new Vector3(...side.tube.axis).applyQuaternion(rotation);
  const front = new Vector3(...side.tube.point)
    .sub(bind)
    .applyQuaternion(rotation)
    .add(pivot)
    .sub(target)
    .projectOnPlane(axis)
    .normalize();
  const aim = aimAcross(from, target, axis, rig.hold.aimAcross, new Vector3()).sub(from.position);
  return new Vector3().crossVectors(axis, front).dot(aim) < 0 ? -1 : 1;
}

/**
 * Moves `raw` in the bind pose by `shift` (in head heights of `h` meters) along the tube, toward
 * the axis of the tube, and across both away from the shoulder joint.
 */
function shiftGrip(raw: Vec3, tube: SideTube, arm: ArmRig, shift: Vec3, h: number): Vec3 {
  const grip = new Vector3(...raw);
  const along = new Vector3(...tube.axis);
  const toward = new Vector3(...tube.point).sub(grip).projectOnPlane(along).normalize();
  const across = new Vector3().crossVectors(along, toward);
  if (across.dot(grip.clone().sub(new Vector3(...arm.bind.shoulder))) < 0) {
    across.negate();
  }
  const [a, t, c] = shift;
  return toVec3(
    grip
      .addScaledVector(along, a * h)
      .addScaledVector(toward, t * h)
      .addScaledVector(across, c * h),
  );
}

export function windRig(
  model: PlayerModel,
  instrument: WindInstrument,
  hold: WindHold = WIND_HOLDS[instrument],
): WindRig {
  const { positions, parents } = model.skeleton;
  if (parents[BONES.instrument] !== BONES.chest) {
    throw new Error(`The ${instrument} does not hang on the chest.`);
  }
  const at = (bone: number): Vec3 => positions[bone] ?? [0, 0, 0];
  const { grips: all } = model.instrument;
  const grips = { L: all.palmL, R: all.palmR };
  const raw = { L: gripPoint(model, grips.L), R: gripPoint(model, grips.R) };
  const tubeAxis = toVec3(new Vector3(...raw.R).sub(new Vector3(...raw.L)).normalize());
  const tubeOf = (s: 'L' | 'R'): SideTube => {
    const own = s === 'L' ? all.tubeL : all.tubeR;
    if (!own) {
      return { point: at(BONES.instrument), axis: tubeAxis, onSlide: false };
    }
    const from = new Vector3(...placePoint(model.pieces, { bone: own.bone, at: own.from }));
    const to = new Vector3(...placePoint(model.pieces, { bone: own.bone, at: own.to }));
    return {
      point: toVec3(from),
      axis: toVec3(to.sub(from).normalize()),
      onSlide: own.bone === 'slide',
    };
  };
  const side = (s: 'L' | 'R'): WindSide => {
    const arm = armRig(model, s);
    const tube = tubeOf(s);
    const shifted = (shift: Vec3): Vec3 =>
      shift.some((v) => v !== 0)
        ? shiftGrip(raw[s], tube, arm, shift, model.body.headHeight)
        : raw[s];
    const play = s === 'L' ? hold.gripShiftL : hold.gripShiftR;
    const rest = (s === 'L' ? hold.restGripShiftL : hold.restGripShiftR) ?? play;
    return {
      arm,
      grip: shifted(play),
      restGrip: shifted(rest),
      onSlide: grips[s]?.bone === 'slide',
      tube,
      aimSign: 1,
      lift: shoulderLift(model, arm, hold.roundArms),
    };
  };
  const slide = model.instrument.targets.find((t) => t.kind === 'slide');
  const slideAt = (point: Vec3): Vector3 =>
    new Vector3(...placePoint(model.pieces, { bone: 'slide', at: point }));
  const travelVector = slide ? slideAt(slide.to).sub(slideAt(slide.from)) : new Vector3();
  const left = side('L');
  const bow = headBow(model, hold.farMouth);
  const placed = {
    hold: bow === 0 ? hold : { ...hold, play: bowedPlay(hold, bow) },
    headBow: bow,
    pivot: at(BONES.instrument),
    restOffset: toVec3(new Vector3(...hold.restShift).multiplyScalar(model.body.headHeight)),
    moveArc: moveArcOf(hold, model.body.headHeight),
    restPoleL: hold.restPoleL,
    restPoleR: hold.restPoleR,
    chestBind: at(BONES.chest),
    neckBind: at(BONES.neck),
    headBind: at(BONES.head),
    lip: toVec3(new Vector3(...hold.lipShift).multiplyScalar(model.body.headHeight)),
    left,
    right: side('R'),
    freeL: hold.restFreeL
      ? freeRestOf(model, left.arm, hold.restFreeL, hold.restArms?.L ?? null)
      : null,
    slideAxis: toVec3(travelVector.clone().normalize()),
  };
  const rig = hold.restArms ? armRest(model, placed, hold.restArms) : placed;
  const signed = {
    ...rig,
    left: { ...rig.left, aimSign: hold.aimSigns?.[0] ?? aimSignOf(rig, rig.left) },
    right: { ...rig.right, aimSign: hold.aimSigns?.[1] ?? aimSignOf(rig, rig.right) },
  };
  const freeL =
    hold.restArms && signed.freeL?.kind === 'hang'
      ? { ...signed.freeL, roll: freeRoll(signed, signed.freeL.hang) }
      : signed.freeL;
  const rolled = roundElbows(model, { ...signed, freeL });
  return { ...rolled, slideReach: slideReachOf(rolled, travelVector.length()) };
}

/** Turns the elbows of a round body out by {@link WindHold.roundArms} (design 5.3). */
function roundElbows(
  model: PlayerModel,
  rig: Omit<WindRig, 'slideReach'>,
): Omit<WindRig, 'slideReach'> {
  const { hold } = rig;
  if (hold.roundArms === null) {
    return rig;
  }
  const turnL = elbowOutTurn(model, rig.left.arm, hold.roundArms);
  const turnR = elbowOutTurn(model, rig.right.arm, hold.roundArms);
  const freeL =
    rig.freeL?.kind === 'hang'
      ? {
          ...rig.freeL,
          hang: { ...rig.freeL.hang, pole: turnPoleOut(rig.freeL.hang.pole, turnL, 'L') },
        }
      : rig.freeL;
  return {
    ...rig,
    hold: {
      ...hold,
      poleL: turnPoleOut(hold.poleL, turnL, 'L'),
      poleR: turnPoleOut(hold.poleR, turnR, 'R'),
    },
    restPoleL: turnPoleOut(rig.restPoleL, turnL, 'L'),
    restPoleR: turnPoleOut(rig.restPoleR, turnR, 'R'),
    freeL,
  };
}

/**
 * Gives the twist around the long axis of the hanging left paw that matches the roll of its play
 * grip, in the axes of the hanging paw ({@link WindHold.restArms}). A paw that keeps the roll of
 * the hanging arm turns up to 220° around its forearm in the lift, and the twist bone flips.
 */
function freeRoll(rig: Omit<WindRig, 'slideReach'>, hang: HangingArm): Quat {
  const chest = { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) };
  placeWind(rig, chest, 1);
  const side = rig.left;
  const at = new Vector3(...side.grip).sub(new Vector3(...rig.pivot)).applyQuaternion(rotation);
  at.add(pivot);
  const turn = leftShoulderTurn(rig.hold, side, new Quaternion());
  const play = handOnGrip(
    rig,
    side,
    poseShoulder(side.arm, chest, rig.chestBind, turn),
    at,
    1,
    new Quaternion(),
  );
  const square = poseShoulder(side.arm, chest, rig.chestBind, new Quaternion());
  const relative = hangingHand(hang, square, new Quaternion()).invert().multiply(play);
  return toQuat(new Quaternion(0, relative.y, 0, relative.w).normalize());
}

/**
 * Places the instrument at rest from the hanging arms (design 5.2, {@link WindHold.restArms}),
 * with the chest in its bind pose: the rest grip of the right palm (or the middle of both rest
 * grips when the left paw stays on its grip) sits at the hanging palms, then
 * {@link WindHold.restShift} adds to that place.
 */
function armRest(
  model: PlayerModel,
  rig: Omit<WindRig, 'slideReach'>,
  arms: NonNullable<WindHold['restArms']>,
): Omit<WindRig, 'slideReach'> {
  const chest = { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) };
  const restTurn = new Quaternion(...rig.hold.rest);
  const pivotAt = new Vector3(...rig.pivot);
  const pivotFor = (side: WindSide, angles: HangAngles) => {
    const hang = hangingArm(model, side.arm, angles);
    // The shoulders are square at rest (`turnShare()`).
    const shoulderAt = poseShoulder(side.arm, chest, rig.chestBind, new Quaternion());
    const palmAt = hangingWrist(hang, shoulderAt, new Vector3()).add(
      new Vector3(...side.arm.palm).applyQuaternion(
        hangingHand(hang, shoulderAt, new Quaternion()),
      ),
    );
    const grip = new Vector3(...side.restGrip).sub(pivotAt).applyQuaternion(restTurn);
    return { pivot: palmAt.sub(grip), pole: hang.pole };
  };
  const right = pivotFor(rig.right, arms.R);
  const left = pivotFor(rig.left, arms.L);
  const restPivot = rig.freeL
    ? right.pivot
    : left.pivot.clone().add(right.pivot).multiplyScalar(0.5);
  // The rest pivot is the mouth with the move of the hold (`placeWind()`).
  const move = restPivot
    .sub(pivotAt)
    .sub(new Vector3(...rig.lip))
    .add(new Vector3(...rig.restOffset));
  return {
    ...rig,
    restOffset: toVec3(move),
    restPoleL: left.pole,
    restPoleR: right.pole,
  };
}

export interface WindPoseOut {
  readonly rotations: Float32Array;
  /** In the axes of the `instrument` bone. */
  slideOffset: [number, number, number];
  /** In the axes of the chest. */
  instrumentOffset: [number, number, number];
}

/** `closed` is from 0 to 1, or -1 for a hand that only holds. */
function curlOf(closed: number, weight: number, grip: number | null): number {
  const b = WIND_BODY;
  if (grip !== null) {
    return grip + (closed < 0 ? 0 : b.keyCurl * closed * weight);
  }
  const playing = closed < 0 ? b.curlHold : b.curlOpen + (b.curlClosed - b.curlOpen) * closed;
  return b.curlHold + (playing - b.curlHold) * weight;
}

function gripCurlAt(hold: WindHold, side: 0 | 1, weight: number): number | null {
  const grip = hold.gripCurl?.[side] ?? null;
  const play = hold.playCurl?.[side] ?? null;
  if (grip === null || play === null) {
    return grip;
  }
  return grip + (play - grip) * weight;
}

/**
 * Closes a free paw from {@link WIND_BODY.curlOpen} to its play curl by `step * step`, so it
 * stays open in the air and closes at the tube (`docs/reference/wind-technique.md` 3). With the
 * grip curl at each weight, the empty paw was a fist with no tube in it.
 */
function freeCurlOf(play: number, step: number): number {
  const open = WIND_BODY.curlOpen;
  return open + (play - open) * step * step;
}

function gripStep(hold: WindHold, weight: number): number {
  return smoothstep(weight / hold.gripStep);
}

const local = new Quaternion();
const playTurn = new Quaternion();
const rotation = new Quaternion();
const pivot = new Vector3();
const shift = new Vector3();
const turned = new Vector3();
const pivotBind = new Vector3();
const slide = new Vector3();
const rightTurn = new Quaternion();
const leftTurn = new Quaternion();
const shoulder = createFrame();
const hangFrom = createFrame();
const grip = new Vector3();
const restGrip = new Vector3();
const playGrip = new Vector3();
const hand = new Quaternion();
const palm = new Vector3();
const restWrist = new Vector3();
const restHand = new Quaternion();
const rollTurn = new Quaternion();
const arcMove = new Vector3();
/** The arm task of {@link poseSide}. Each call writes each field before it reads it. */
const armTask = createArmTask();

const tubeSide = new Vector3();
const tubeAxis = new Vector3();
const tubePoint = new Vector3();
const aimFrom = new Vector3();
const aimPoint = new Vector3();
const handAxis = new Vector3();
const palmNow = new Vector3();
const palmGoal = new Vector3();
const palmRoll = new Quaternion();
const rollCross = new Vector3();

/**
 * The angle between the side of a paw and its tube above which the roll of {@link faceTube} turns
 * around the long axis of the hand. Near 180°, the cross product of the two directions vanishes,
 * and `Quaternion.setFromUnitVectors()` takes any axis square to them, so the paw of the wolf can
 * flip in the lift (the wrist turns 9978° each second).
 */
const OPPOSITE = Math.cos(170 * MathUtils.DEG2RAD);

const aroundAxis = new Vector3();
const aroundFrom = new Vector3();
const aroundTo = new Vector3();
const aroundTurn = new Quaternion();

/**
 * Moves a grip around the axis of `tube` in the bind pose ({@link WindHold.gripAround}),
 * turning around the axis by the shorter way.
 */
function aroundTube(
  rest: Vector3,
  play: Vector3,
  tube: SideTube,
  weight: number,
  out: Vector3,
): Vector3 {
  aroundAxis.fromArray(tube.axis);
  const point = tubePoint.fromArray(tube.point);
  aroundFrom.subVectors(rest, point);
  aroundTo.subVectors(play, point);
  const along = MathUtils.lerp(aroundFrom.dot(aroundAxis), aroundTo.dot(aroundAxis), weight);
  aroundFrom.projectOnPlane(aroundAxis);
  aroundTo.projectOnPlane(aroundAxis);
  const radius = MathUtils.lerp(aroundFrom.length(), aroundTo.length(), weight);
  const angle = Math.atan2(
    aroundAxis.dot(rollCross.crossVectors(aroundFrom, aroundTo)),
    aroundFrom.dot(aroundTo),
  );
  aroundTurn.setFromAxisAngle(aroundAxis, angle * weight);
  return out
    .copy(aroundFrom)
    .applyQuaternion(aroundTurn)
    .setLength(radius)
    .addScaledVector(aroundAxis, along)
    .add(point);
}

/**
 * Rolls `out` around the long axis of the hand until `face` faces `toTube`, scaled by `weight`.
 * The palm faces +x on the left hand and -x on the right hand (`PALMS` of `models/body-rig.ts`).
 */
function faceTube(
  out: Quaternion,
  toTube: Vector3,
  side: 'L' | 'R',
  face: 'palm' | 'back',
  weight: number,
): void {
  handAxis.set(0, 1, 0).applyQuaternion(out);
  const palmX = side === 'L' ? 1 : -1;
  palmNow
    .set(face === 'palm' ? palmX : -palmX, 0, 0)
    .applyQuaternion(out)
    .projectOnPlane(handAxis);
  palmGoal.copy(toTube).projectOnPlane(handAxis);
  if (palmNow.lengthSq() < 1e-8 || palmGoal.lengthSq() < 1e-8) {
    return;
  }
  palmNow.normalize();
  palmGoal.normalize();
  if (palmNow.dot(palmGoal) > OPPOSITE) {
    palmRoll.setFromUnitVectors(palmNow, palmGoal);
  } else {
    // Both directions are square to the axis of the hand, so the roll turns around it.
    const angle = Math.atan2(
      handAxis.dot(rollCross.crossVectors(palmNow, palmGoal)),
      palmNow.dot(palmGoal),
    );
    palmRoll.setFromAxisAngle(handAxis.normalize(), angle);
  }
  out.premultiply(palmRoll.slerp(NO_TURN, 1 - weight));
}

/**
 * Moves `target` along `axis` toward the line across the tube through `from`, by `across`, so
 * the paw aims across the tube in place of along it.
 */
function aimAcross(
  from: Frame,
  target: Vector3,
  axis: Vector3,
  across: number,
  out: Vector3,
): Vector3 {
  aimFrom.subVectors(from.position, target);
  return out
    .copy(axis)
    .multiplyScalar(aimFrom.dot(axis) * across)
    .add(target);
}

const sideAim = new Vector3();
const sideAcross = new Vector3();

/**
 * Turns the aim point `out` toward the side direction across `axis` and `front` by `share`
 * (from -1 to 1; below 0 turns toward the opposite side).
 */
function aimSide(
  from: Frame,
  axis: Vector3,
  front: Vector3,
  sign: number,
  share: number,
  out: Vector3,
): Vector3 {
  sideAim.subVectors(out, from.position).normalize();
  sideAcross.crossVectors(axis, front).normalize().multiplyScalar(sign);
  sideAim.multiplyScalar(1 - Math.abs(share)).addScaledVector(sideAcross, share);
  return out.copy(from.position).add(sideAim);
}

/**
 * Gives the world rotation of a paw on its grip. Reads the module scratch objects `rotation`,
 * `pivot`, and `slide` written by {@link placeWind}.
 */
function handOnGrip(
  rig: Omit<WindRig, 'slideReach'>,
  side: WindSide,
  from: Frame,
  at: Vector3,
  aim: number,
  out: Quaternion,
): Quaternion {
  const face = rig.hold.faceTube[side.arm.side === 'L' ? 0 : 1];
  if (face === 'none') {
    return handToward(from, at, out);
  }
  tubeAxis.fromArray(side.tube.axis).applyQuaternion(rotation);
  // The up axis of the bone cannot give the tube direction: the oboe and the clarinet hang with
  // their keys toward the body, so with it, the palms faced up.
  tubePoint.fromArray(side.tube.point);
  if (side.tube.onSlide) {
    tubePoint.add(slide);
  }
  tubePoint.sub(pivotBind.fromArray(rig.pivot)).applyQuaternion(rotation).add(pivot);
  tubeSide.subVectors(tubePoint, at).projectOnPlane(tubeAxis).normalize();
  aimAcross(from, at, tubeAxis, rig.hold.aimAcross * aim, aimPoint);
  const sideShare = rig.hold.aimSide[side.arm.side === 'L' ? 0 : 1];
  if (sideShare !== 0) {
    aimSide(from, tubeAxis, tubeSide, side.aimSign, sideShare * aim, aimPoint);
  }
  handToward(from, aimPoint, out);
  faceTube(out, tubeSide, side.arm.side, face, aim);
  return out;
}

function poseSide(
  rig: WindRig,
  side: WindSide,
  frames: TorsoFrames,
  turn: Quaternion,
  pole: Vec3,
  curl: number,
  free: FreeRest | null,
  weight: number,
  rotations: Float32Array,
): void {
  const { chest, root } = frames;
  const step = gripStep(rig.hold, weight);
  restGrip.fromArray(side.restGrip);
  playGrip.fromArray(side.grip);
  if (rig.hold.gripAround) {
    aroundTube(restGrip, playGrip, side.tube, step, grip);
  } else {
    grip.lerpVectors(restGrip, playGrip, step);
  }
  if (side.onSlide) {
    grip.add(slide);
  }
  grip.sub(pivotBind.fromArray(rig.pivot)).applyQuaternion(rotation).add(pivot);
  poseShoulder(side.arm, chest, rig.chestBind, turn, shoulder);
  // A free paw takes the play aim by `step` alone: with the roll of the grip at rest, the mix
  // from its rest paw flips across the forearm. With no roll in the play, the left flute paw of
  // the tan fox points at the flute from below and misses it.
  const aim = free ? step : rig.hold.restAim + (1 - rig.hold.restAim) * step;
  handOnGrip(rig, side, shoulder, grip, aim, hand);
  const wrist = grip.sub(palm.fromArray(side.arm.palm).applyQuaternion(hand));

  if (free && step < 1) {
    if (free.kind === 'lap') {
      posePoint(root, ORIGIN, free.wrist, restWrist);
      restHand.fromArray(free.rotation).premultiply(root.rotation);
    } else {
      // The arm hangs from the lifted joint in the turn of the shoulder with no lift
      // (`WindSide.lift`), so that the lift moves the joint and not the direction of the arm.
      hangFrom.position.copy(shoulder.position);
      liftShoulder(hangFrom.rotation.copy(shoulder.rotation), -side.lift, side.arm.side);
      hangingWrist(free.hang, hangFrom, restWrist);
      hangingHand(free.hang, hangFrom, restHand);
      if (free.roll) {
        restHand.multiply(rollTurn.fromArray(free.roll));
      }
    }
    wrist.lerpVectors(restWrist, wrist, step);
    wrist.add(
      arcMove
        .fromArray(free.arc)
        .applyQuaternion(root.rotation)
        .multiplyScalar(4 * step * (1 - step)),
    );
    if (free.moveReach !== null) {
      keepMoveBend(side.arm, shoulder.position, free.moveReach, step, wrist);
    }
    if (rig.hold.roundArms !== null) {
      keepBent(side.arm, shoulder.position, step, wrist);
    }
    mixRotation(restHand, hand, step, hand);
  }

  armTask.arm = side.arm;
  armTask.shoulder = shoulder;
  armTask.wrist = wrist;
  armTask.hand = hand;
  armTask.pole = pole;
  writeArm(armTask, chest.rotation, rotations);
  setBoneRotation(rotations, side.arm.bones.shoulder, turn);
  writeCurl(side.arm, curl, rotations);
}

/**
 * Places the instrument and writes the module scratch objects `local`, `rotation`, `shift`, and
 * `pivot`. `weight` is the eased weight of the playing pose (0 is the rest pose).
 */
function placeWind(rig: Omit<WindRig, 'slideReach'>, chest: Frame, weight: number): void {
  mixRotation(local.fromArray(rig.hold.rest), playTurn.fromArray(rig.hold.play), weight, local);
  rotation.multiplyQuaternions(chest.rotation, local);
  shift
    .fromArray(turnedMouth(rig, rig.hold.headTurn * weight, rig.headBow * weight))
    .sub(turned.fromArray(rig.pivot));
  shift.addScaledVector(turned.fromArray(rig.restOffset), 1 - weight);
  shift.addScaledVector(turned.fromArray(rig.moveArc), 4 * weight * (1 - weight));
  posePoint(chest, rig.chestBind, rig.pivot, pivot).add(
    turned.copy(shift).applyQuaternion(chest.rotation),
  );
}

const neckTurn = new Quaternion();
const headTurn = new Quaternion();
const partTurn = new Quaternion();
const neckBind = new Vector3();
const mouth = new Vector3();
const mouthTuple: [number, number, number] = [0, 0, 0];

/**
 * Writes the module scratch objects `neckTurn` and `headTurn` (in the bind axes of the chest,
 * matching `writeBody()` of `pose-at.ts`) from `yaw` to the left and `bow` down, in radians.
 */
function turnHead(yaw: number, bow: number): void {
  neckTurn
    .setFromAxisAngle(Y_AXIS, yaw * NECK_SHARE)
    .multiply(partTurn.setFromAxisAngle(X_AXIS, -bow * NECK_SHARE));
  headTurn
    .copy(neckTurn)
    .multiply(partTurn.setFromAxisAngle(Y_AXIS, yaw * (1 - NECK_SHARE)))
    .multiply(partTurn.setFromAxisAngle(X_AXIS, -bow * (1 - NECK_SHARE)));
}

/** Turns `hold.play` with a head bow of `bow` radians, in the axes of the chest (design 5.3). */
function bowedPlay(hold: WindHold, bow: number): Quat {
  turnHead(hold.headTurn, 0);
  const square = headTurn.clone().invert();
  turnHead(hold.headTurn, bow);
  return toQuat(
    headTurn
      .clone()
      .multiply(square)
      .multiply(new Quaternion(...hold.play)),
  );
}

/**
 * Gives the mouthpiece place in the bind axes of the chest after `yaw` to the left and `bow`
 * down, in radians. Returns a module tuple that the next call writes again.
 */
function turnedMouth(rig: Omit<WindRig, 'slideReach'>, yaw: number, bow: number): Vec3 {
  turnHead(yaw, bow);
  neckBind.fromArray(rig.neckBind);
  mouth
    .fromArray(rig.pivot)
    .add(turned.fromArray(rig.lip))
    .sub(turned.fromArray(rig.headBind))
    .applyQuaternion(headTurn);
  turned.fromArray(rig.headBind).sub(neckBind).applyQuaternion(neckTurn).add(neckBind);
  return mouth.add(turned).toArray(mouthTuple);
}

/**
 * Maps a share of the full slide travel (0 at the first position, 1 at the seventh) to the
 * reached travel by `x (2 - x)` (design 5.3). With the linear share, the second position of the
 * panda moved the slide only 1.4 cm of 10 cm. The curve doubles the move of the near positions to
 * 2.7 cm.
 */
function reachedShare(share: number): number {
  return share * (2 - share);
}

interface WindGrip {
  readonly joint: Vec3;
  readonly grip: Vec3;
}

/**
 * Gives the posed grips and shoulder joints with the chest in its bind pose (design 4.6, 5.3),
 * for `weight` from 0 (rest) to 1 (play). `pnpm hold-reach --instrument flute` reads it.
 */
export function windGrips(rig: WindRig, weight: number): Readonly<Record<'L' | 'R', WindGrip>> {
  const chest = { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) };
  placeWind(rig, chest, weight);
  const side = (s: WindSide, turn: Quaternion): WindGrip => {
    const at = new Vector3()
      .lerpVectors(new Vector3(...s.restGrip), new Vector3(...s.grip), gripStep(rig.hold, weight))
      .sub(new Vector3(...rig.pivot))
      .applyQuaternion(rotation)
      .add(pivot);
    const joint = poseShoulder(s.arm, chest, rig.chestBind, turn).position;
    return { joint: toVec3(joint), grip: toVec3(at) };
  };
  return {
    L: side(
      rig.left,
      leftShoulderTurn(rig.hold, rig.left, new Quaternion(), turnShare(rig.hold, weight)),
    ),
    R: side(
      rig.right,
      rightShoulderTurn(rig.hold, rig.right, new Quaternion(), turnShare(rig.hold, weight)),
    ),
  };
}

/**
 * Writes the arms, the fingers, the instrument, and the slide of a wind player for the eased
 * weight `weight` of the playing pose (design 4.7, 5.2, 5.3, 5.5). 0 is the rest pose.
 *
 * The caller writes the breath into the spine, and the head lift of the rest pose into the neck
 * and the head, before it calculates `frames`.
 */
export function poseWind(
  rig: WindRig,
  frames: TorsoFrames,
  state: WindState,
  weight: number,
  out: WindPoseOut,
): void {
  const chest = frames.chest;
  placeWind(rig, chest, weight);
  slide
    .fromArray(rig.slideAxis)
    .multiplyScalar(reachedShare(state.slide) * rig.slideReach * weight);
  const { hold } = rig;
  const { freeL } = rig;
  const left = freeL
    ? freeCurlOf(curlOf(state.fingersL, 1, gripCurlAt(hold, 0, 1)), gripStep(hold, weight))
    : curlOf(state.fingersL, weight, gripCurlAt(hold, 0, weight));
  const restPoleL = freeL?.kind === 'hang' ? freeL.hang.pole : rig.restPoleL;
  // The elbow of a free paw turns in the grip step with its wrist (`WindHold.gripStep`).
  const poleL = mixPole(restPoleL, hold.poleL, freeL ? gripStep(hold, weight) : weight);
  leftShoulderTurn(hold, rig.left, leftTurn, turnShare(hold, weight));
  poseSide(rig, rig.left, frames, leftTurn, poleL, left, freeL, weight, out.rotations);
  const right = curlOf(state.fingersR, weight, gripCurlAt(hold, 1, weight));
  rightShoulderTurn(hold, rig.right, rightTurn, turnShare(hold, weight));
  const poleR = mixPole(rig.restPoleR, hold.poleR, weight);
  poseSide(rig, rig.right, frames, rightTurn, poleR, right, null, weight, out.rotations);
  setBoneRotation(out.rotations, BONES.instrument, local);
  slide.toArray(out.slideOffset);
  shift.toArray(out.instrumentOffset);
}
