import { MathUtils, Quaternion, Vector3 } from 'three';

import { boneIndex } from '../models/rig.ts';
import { bodyPawTwist } from '../models/body-rig.ts';
import type { Quat } from '../models/tuples.ts';
import { X_AXIS, Y_AXIS, Z_AXIS } from './axes.ts';
import { mixDirection, mixRotation, mixRotationNear } from './blend.ts';
import type { BowedHold, BowedRig, RigPoints } from './bowed-rig.ts';
import { createFrame, posePoint, setBoneRotation, setFromBasis } from './frames.ts';
import type { TorsoFrames } from './frames.ts';
import { HAND_FRAMES, handPlaceOf } from './fingering.ts';
import {
  ARM_REACH,
  createArmPose,
  createArmTask,
  poseShoulder,
  solveArm,
  writeArm,
  writeCurl,
} from './ik.ts';
import type { ArmRig } from './ik.ts';
import { keepMoveBend, liftShoulder } from './round-arms.ts';
import { smoothstep } from '../math.ts';
import type { BowState } from './strokes.ts';
import { ORIGIN } from '../models/tuples.ts';

/** The sizes of the hand motion of the bowed strings, in meters and radians (design 5.3). */
export const BOWED_HANDS = {
  /** The right palm is this high above the strings to pluck. */
  pluckHeight: 0.035,
  /** The plucking hand moves this far to each side of the strings, at a gesture size of 1. */
  pluck: 0.012,
  /** The extra curl of the left fingers of a press at the note start, at a gesture size of 1. */
  pressL: 15 * MathUtils.DEG2RAD,
  /**
   * The largest gesture size of the press of the left fingers. With a gesture size of up to 1.2,
   * the press of the first note folded the skin of the left paw at the end of the lift: 14 faces
   * at the 95th percentile against the limit 8 of the arm gate. With 1, 10 faces folded, and with
   * 0.95, 8.
   */
  pressGestureMax: 0.95,
  /**
   * The part of the length of the left finger block, from the knuckles, on which the contact with
   * the strings can lie ({@link stopHandAt}): nearer to the knuckles, the palm goes into the
   * fingerboard, and past the end, the tips do not reach the strings.
   */
  padSpan: [0.3, 0.6],
  /**
   * The turn of the left hand around the normal of the strings toward the finger of the note, at
   * a reach of 1 (`BowState.reach`). The four fingers are one block, so the hand turns in place
   * of a finger that reaches.
   */
  reachTurn: 8 * MathUtils.DEG2RAD,
  /**
   * The roll of the left hand around the neck for each string from the middle of the strings, to
   * the string of the finger (`BowState.stopString`). On the depth of the neck, it moves the
   * finger block across the strings of the violin model by 2.7 mm. The roll of the full space
   * puts the left forearm of the red fox 2.4 cm into the violin in the play, and this roll
   * 2.2 cm.
   */
  rollL: 2.5 * MathUtils.DEG2RAD,
  /**
   * The depth of the axis of the roll below the strings, as a part of the length of the target
   * `fingerboard`: the middle of the neck of the violin model is 30 mm below the strings, and the
   * target is 165 mm long.
   */
  neckDepth: 0.18,
  /**
   * The curl of the right fingers around the bow stick (design 4.6), for a hold with no own curl.
   */
  curlR: 45 * MathUtils.DEG2RAD,
} as const;

const BONES = {
  chest: boneIndex('chest'),
  instrument: boneIndex('instrument'),
  bow: boneIndex('bow'),
} as const;

interface InstrumentPlace {
  /** The rotation of the `instrument` bone relative to its parent. */
  readonly local: Quaternion;
  /** The world rotation of the instrument. */
  readonly rotation: Quaternion;
  /** The posed place of the `instrument` bone. */
  readonly pivot: Vector3;
  /**
   * The move of the `instrument` bone from its bind place, in the axes of its parent (design 5.1).
   */
  readonly offset: Vector3;
}

interface StringsPlace {
  /** The point on the strings where the bow plays. */
  readonly contact: Vector3;
  readonly axis: Vector3;
  readonly top: Vector3;
  /** The direction across the strings to the side of the bow tip. */
  readonly across: Vector3;
}

interface BowPlace {
  /** The posed place of the `bow` bone: the grip on the stick. */
  readonly grip: Vector3;
  /** The world rotation of the `bow` bone. */
  readonly rotation: Quaternion;
}

interface BowHand {
  /** The posed place of the `handR` bone. */
  readonly wrist: Vector3;
  /** The world rotation of the `handR` bone. */
  readonly rotation: Quaternion;
}

const rest = new Quaternion();
const playTurn = new Quaternion();
const playShift = new Vector3();
const restPivot = new Vector3();
const parentInverse = new Quaternion();
const pivotFromParent = new Vector3();
const pivotBind = new Vector3();
const liftReach = new Vector3();

/**
 * Places the instrument: `weight` mixes the rest pose (0) and the playing pose (1). In the lift
 * and the lowering of a violin or a viola, {@link carryLift} replaces this mix.
 */
export function instrumentAt(
  rig: RigPoints,
  frames: TorsoFrames,
  weight: number,
  out: InstrumentPlace,
): InstrumentPlace {
  const parent = rig.parent === BONES.chest ? frames.chest : frames.root;
  rest.fromArray(rig.restRotation);
  playTurn.fromArray(rig.hold.playTurn);
  mixRotation(rest, playTurn, weight, out.local);
  out.rotation.multiplyQuaternions(parent.rotation, out.local);
  posePoint(parent, rig.parentBind, rig.pivot, out.pivot);
  out.pivot.add(playShift.fromArray(rig.playShift).applyQuaternion(parent.rotation));

  // The lap does not move with the chest, so the rest place follows the root.
  posePoint(frames.root, ORIGIN, rig.restPivot, restPivot);
  out.pivot.lerpVectors(restPivot, out.pivot, weight);
  return placeOffset(rig, frames, out);
}

/**
 * Writes `out.offset` from `out.pivot`: the move of the `instrument` bone from its bind place,
 * in the axes of its parent.
 */
function placeOffset(rig: RigPoints, frames: TorsoFrames, out: InstrumentPlace): InstrumentPlace {
  const parent = rig.parent === BONES.chest ? frames.chest : frames.root;
  out.offset
    .copy(out.pivot)
    .sub(parent.position)
    .applyQuaternion(parentInverse.copy(parent.rotation).invert())
    .add(pivotFromParent.fromArray(rig.parentBind))
    .sub(pivotBind.fromArray(rig.pivot));
  return out;
}

function stopAt(hold: BowedHold, note: number, weight: number): number {
  return hold.restPlace + (note - hold.restPlace) * weight;
}

function createPlace(): InstrumentPlace {
  return {
    local: new Quaternion(),
    rotation: new Quaternion(),
    pivot: new Vector3(),
    offset: new Vector3(),
  };
}

/** Moves a bind point of the instrument to its posed place, in place. */
function onInstrument(rig: RigPoints, place: InstrumentPlace, point: Vector3): Vector3 {
  return point.sub(pivotBind.fromArray(rig.pivot)).applyQuaternion(place.rotation).add(place.pivot);
}

export function stringsAt(rig: RigPoints, place: InstrumentPlace, out: StringsPlace): StringsPlace {
  onInstrument(rig, place, out.contact.fromArray(rig.contact));
  out.axis.fromArray(rig.axis).applyQuaternion(place.rotation);
  out.top.fromArray(rig.top).applyQuaternion(place.rotation);
  out.across.fromArray(rig.across).applyQuaternion(place.rotation);
  return out;
}

/**
 * Gives the local rotation of `shoulderR` so that the bow arm reaches the strings, plus
 * `RigPoints.shoulderLift`.
 */
export function shoulderTurn(rig: RigPoints, weight: number, out: Quaternion): Quaternion {
  return liftShoulder(
    out.setFromAxisAngle(Y_AXIS, rig.hold.reach * Math.min(1, weight)),
    rig.shoulderLift[1],
    'R',
  );
}

/**
 * Gives the local rotation of `shoulderL` so that the left arm reaches the fingerboard
 * (`docs/reference/string-technique.md`, section 1.10). A floor instrument keeps the turn in the
 * rest pose, because the left hand holds it at its playing place in the rest.
 */
export function shoulderTurnL(rig: RigPoints, weight: number, out: Quaternion): Quaternion {
  const share = rig.hold.rest ? weight : 1;
  return liftShoulder(
    out.setFromAxisAngle(Y_AXIS, -rig.hold.reachL * share),
    rig.shoulderLift[0],
    'L',
  );
}

const stringTurn = new Quaternion();
const slantTurn = new Quaternion();
const turnedAxis = new Vector3();
const slantAxis = new Vector3();
const turnedTop = new Vector3();
const down = new Vector3();
const along = new Vector3();
const bowAlign = new Quaternion();
const hairStart = new Vector3();
const tiltTurn = new Quaternion();
const tiltSide = new Vector3();

/**
 * Places the bow on `string` (0 to 3) at `bow` meters from the frog and `lift` meters above the
 * strings, with `BowedHold.bowTilt` toward the fingerboard
 * (`docs/reference/string-technique.md`, section 2.1). `held` gets the bow with no tilt at the
 * same grip, because the fingers turn the stick and the skin of the bow arm does not take the
 * tilt. It returns the turn of the bow around the stick, in radians.
 */
export function heldBowAt(
  rig: RigPoints,
  strings: StringsPlace,
  string: number,
  bow: number,
  lift: number,
  out: BowPlace,
  held: BowPlace,
): number {
  const turn = placeBow(rig, strings, string, bow, lift, rig.hold.bowTilt, out);
  placeBow(rig, strings, string, bow, lift, 0, held);
  held.grip.copy(out.grip);
  return turn;
}

/**
 * Places the bow on `string` with `tilt` (in radians), and returns the signed turn around the
 * stick.
 */
function placeBow(
  rig: RigPoints,
  strings: StringsPlace,
  string: number,
  bow: number,
  lift: number,
  tilt: number,
  out: BowPlace,
): number {
  turnedAxis.copy(strings.axis).normalize();
  stringTurn.setFromAxisAngle(turnedAxis, (string - 1.5) * rig.hold.stringTurn);
  turnedTop.copy(strings.top).applyQuaternion(stringTurn);
  slantTurn.setFromAxisAngle(slantAxis.copy(turnedTop).normalize(), rig.hold.slant);
  along.copy(strings.across).applyQuaternion(stringTurn).applyQuaternion(slantTurn);
  setFromBasis(out.rotation, along, down.copy(turnedTop).negate()).multiply(
    bowAlign.fromArray(rig.bowAlign),
  );
  // A turn around the hair moves the stick, on the side `turnedTop` of the hair, to the side
  // `along × turnedTop`. The fingerboard is on the side of the axis, toward the scroll.
  const side = tiltSide.crossVectors(along, turnedTop).dot(strings.axis) < 0 ? -1 : 1;
  if (tilt !== 0) {
    out.rotation.premultiply(tiltTurn.setFromAxisAngle(along, side * tilt));
  }
  out.grip
    .copy(strings.contact)
    .addScaledVector(turnedTop, lift)
    .sub(hairStart.fromArray(rig.hairStart).applyQuaternion(out.rotation))
    .addScaledVector(along, -bow);
  return side * tilt;
}

const stick = new Vector3();
const roll = new Quaternion();
const gripOffset = new Vector3();
const handUp = new Vector3();
const aimUp = new Vector3();
const normal = new Vector3();

/**
 * The range of the roll of the right hand around the stick, from the hold of the bind pose, in
 * radians. Past it, the hair at the frog goes into the palm or the fingers.
 */
const ROLL_RANGE = [-120 * MathUtils.DEG2RAD, 100 * MathUtils.DEG2RAD] as const;

/** The width of the turns near the far side of the stick in which the roll fades, in radians. */
const FAR_SIDE = 25 * MathUtils.DEG2RAD;

/**
 * The share of a sideways aim that gives the full roll. An aim near the line of the stick gives
 * no clear side, so its roll fades to 0.
 */
const CLEAR_AIM = 0.5;

/**
 * Gives the roll of the right hand around the stick (in radians from the bind pose) that turns
 * the back of the hand to `aim`, in the model axes. The roll fades to 0 near
 * `BowedHold.farSideR` and near the line of the stick so it changes with no jump.
 */
export function rollToward(rig: RigPoints, bow: BowPlace, aim: Vector3): number {
  // The bind hand hangs: from the wrist, the arm goes up (+y).
  stick.fromArray(rig.stick).applyQuaternion(bow.rotation);
  handUp.set(0, 1, 0).applyQuaternion(bow.rotation);
  handUp.addScaledVector(stick, -handUp.dot(stick)).normalize();

  aimUp.subVectors(aim, bow.grip);
  const distance = aimUp.length();
  aimUp.addScaledVector(stick, -aimUp.dot(stick));
  const side = aimUp.length();
  if (side < 1e-9) {
    return 0;
  }

  // The angle of the aim from the back of the hand, in the turn of 2π that ends at the far side.
  const farSide = rig.hold.farSideR;
  let angle = Math.atan2(stick.dot(normal.crossVectors(handUp, aimUp)), handUp.dot(aimUp));
  if (angle > farSide) {
    angle -= 2 * Math.PI;
  } else if (angle <= farSide - 2 * Math.PI) {
    angle += 2 * Math.PI;
  }
  const [low, high] = ROLL_RANGE;

  // Near the far side, a small move of the aim turns the roll from one end of the range to the
  // other end, so the roll fades to 0 there.
  const fromFar = angle >= farSide - Math.PI ? farSide - angle : angle - (farSide - 2 * Math.PI);
  const far = MathUtils.clamp(fromFar / FAR_SIDE, 0, 1);
  const limited = MathUtils.clamp(angle, low, high) * far;
  return limited * smoothstep(Math.min(1, side / distance / CLEAR_AIM));
}

/**
 * Places the right hand around `bow` with roll `angle` (in radians from the bind hold, design 4.6).
 */
export function gripHand(rig: RigPoints, bow: BowPlace, angle: number, out: BowHand): BowHand {
  stick.fromArray(rig.stick).applyQuaternion(bow.rotation);
  out.rotation.multiplyQuaternions(roll.setFromAxisAngle(stick, angle), bow.rotation);
  out.wrist.copy(bow.grip).sub(gripOffset.fromArray(rig.grip).applyQuaternion(out.rotation));
  return out;
}

const STICK_PASSES = 3;

const stickGrip = new Vector3();
const stickStart = new Quaternion();
const stickTurn = new Quaternion();
const stickInverse = new Quaternion();
const stickFore = new Vector3();
const stickArm = createArmPose();

/**
 * Turns `hand` in the plane of its palm around the grip on the stick (`BowedHold.stickTurnR`)
 * so that the solved forearm keeps `keep.forearm`, within `keep.most` to each side (design 5.3).
 * The retarget turns the paw toward the forearm in that plane (`PAW_TURN` of
 * `models/body-rig.ts`), so the stick keeps its place in the paw. Three passes leave less than
 * 0.3°. It returns the turn around the normal of the palm, in radians.
 */
function turnOnStick(
  rig: RigPoints,
  keep: { readonly forearm: number; readonly most: number },
  shoulder: Vector3,
  parent: Quaternion,
  pole: Vector3,
  hand: BowHand,
): number {
  stickGrip.fromArray(rig.grip).applyQuaternion(hand.rotation).add(hand.wrist);
  stickStart.copy(hand.rotation);
  let turn = 0;
  for (let pass = 0; pass < STICK_PASSES; pass++) {
    solveArm(rig.armR.bind, shoulder, parent, hand.wrist, pole, stickArm);
    stickFore
      .subVectors(stickArm.wrist, stickArm.elbow)
      .applyQuaternion(stickInverse.copy(hand.rotation).invert());
    // The forearm points from the elbow to the wrist, so the angle 0 puts it on the line of the
    // paw, which points down (-y) from the wrist.
    const angle = Math.atan2(-stickFore.z, -stickFore.y);
    turn = MathUtils.clamp(turn + angle - keep.forearm, -keep.most, keep.most);
    hand.rotation.copy(stickStart).multiply(stickTurn.setFromAxisAngle(X_AXIS, turn));
    hand.wrist.copy(stickGrip).sub(gripOffset.fromArray(rig.grip).applyQuaternion(hand.rotation));
  }
  return turn;
}

interface StopHand {
  readonly wrist: Vector3;
  /** The world rotation of the `handL` bone. */
  readonly rotation: Quaternion;
}

interface StopFinger {
  /** From -1 to 1. */
  readonly reach: number;
  /** From 0 to 3. 1.5 is the middle of the strings. */
  readonly stopString: number;
}

export const MIDDLE_FINGER: StopFinger = { reach: 0, stopString: 1.5 };

interface StopGrip {
  /** In radians. */
  curl: number;
  /** The further tilt of the hand over the neck, in radians ({@link leftTilt}). */
  tilt: number;
  /**
   * The turn of the paw in the plane of its palm, in radians (`pawTurnL` of `AnimalPose`): a
   * positive turn points the paw toward the scroll.
   */
  turn: number;
  /** The free space between the pads of the palm and the edge of the fingerboard, in meters. */
  gap: number;
}

const neck = new Vector3();
const fingers = new Vector3();
const fingersUp = new Vector3();
const palmSide = new Vector3();
const curl = new Quaternion();
const block = new Vector3();
const stopPoint = new Vector3();
const handTurn = new Quaternion();
const rollPivot = new Vector3();
const rollAxis = new Vector3();
const seenTurn = new Quaternion();

/**
 * Gives the curl of the left finger block that lays its pads on the strings, in radians (design
 * 5.3).
 */
export function stopCurl(hold: BowedHold, tilt: number, high: number): number {
  const dip = hold.dipL + ((hold.highDipL ?? hold.dipL) - hold.dipL) * high;
  return Math.PI / 2 - hold.tiltL - tilt + dip;
}

/**
 * Places the left hand on the neck at `stop` (0 at the nut, 1 at the end,
 * `docs/reference/string-technique.md`, section 1.9). The wrist takes the place that keeps the
 * contact of the turned paw (`pawTurnL` of `AnimalPose`) on the strings, so the paw turns around
 * its contact and not around its wrist. It writes the wrist and the rotation before that paw turn.
 */
export function stopHandAt(
  rig: RigPoints,
  place: InstrumentPlace,
  strings: StringsPlace,
  stop: number,
  grip: Readonly<StopGrip>,
  finger: StopFinger,
  out: StopHand,
): StopHand {
  const fullTilt = rig.hold.tiltL + grip.tilt;
  onInstrument(
    rig,
    place,
    stopPoint.fromArray(rig.nut).addScaledVector(neck.fromArray(rig.neck), stop),
  );
  fingers.fromArray(rig.fingers).applyQuaternion(place.rotation);
  fingersUp
    .copy(strings.top)
    .multiplyScalar(Math.cos(fullTilt))
    .addScaledVector(fingers, Math.sin(fullTilt));
  palmSide
    .copy(fingers)
    .multiplyScalar(Math.cos(fullTilt))
    .addScaledVector(strings.top, -Math.sin(fullTilt));
  // The bind hand hangs: its fingers point to -y, and its palm faces +x.
  setFromBasis(out.rotation, palmSide, fingersUp.negate());
  // The turn toward the finger keeps the contact of the finger block on the stop.
  if (finger.reach !== 0) {
    out.rotation.premultiply(
      handTurn.setFromAxisAngle(
        rollAxis.copy(strings.top).normalize(),
        BOWED_HANDS.reachTurn * finger.reach,
      ),
    );
  }

  // The contact on the pads of the block: the distance from the knuckles at which the pads of the
  // palm stand the gap off the edge of the fingerboard, across the strings.
  const pads = rig.padsL;
  const [nutHalf, endHalf] = rig.boardHalf;
  const half = nutHalf + (endHalf - nutHalf) * MathUtils.clamp(stop, 0, 1);
  const length = 2 * Math.hypot(...rig.fingerBlock);
  const [from, to] = BOWED_HANDS.padSpan;
  const sine = Math.max(Math.sin(grip.curl), from);
  const onEdge =
    (pads.palm - pads.fingers * Math.cos(grip.curl) + half * Math.cos(fullTilt)) / sine;
  const padAt = Math.min(
    MathUtils.clamp(onEdge, from * length, to * length) + grip.gap / sine,
    length,
  );
  curl.setFromAxisAngle(Z_AXIS, grip.curl);
  block.set(pads.fingers, -padAt, 0).applyQuaternion(curl).add(neck.fromArray(rig.knuckles));
  if (grip.turn !== 0) {
    block.applyQuaternion(seenTurn.setFromAxisAngle(X_AXIS, grip.turn));
  }
  out.wrist.copy(stopPoint).sub(block.applyQuaternion(out.rotation));

  // The roll around the middle of the neck, below the strings. A positive roll moves the
  // fingers to the high strings, away from the bass side (`top × axis`).
  const rollAngle = BOWED_HANDS.rollL * (finger.stopString - 1.5);
  if (rollAngle !== 0) {
    rollAxis.copy(strings.axis).normalize();
    handTurn.setFromAxisAngle(rollAxis, rollAngle);
    rollPivot
      .copy(strings.top)
      .normalize()
      .multiplyScalar(-BOWED_HANDS.neckDepth * neck.fromArray(rig.neck).length())
      .add(stopPoint);
    out.wrist.sub(rollPivot).applyQuaternion(handTurn).add(rollPivot);
    out.rotation.premultiply(handTurn);
  }
  return out;
}

const restStop: StopGrip = { curl: 0, tilt: 0, turn: 0, gap: 0 };

/**
 * Places the left paw in its rest grip on the neck of a violin or a viola at `at` (0 at the nut,
 * 1 at the end, design 5.2, 4.4).
 */
export function restHandAt(
  rig: RigPoints,
  place: InstrumentPlace,
  strings: StringsPlace,
  out: StopHand,
  at: number = rig.hold.restPlace,
): StopHand {
  const hold = rig.hold;
  restStop.curl = hold.restCurlL;
  restStop.turn = hold.restPawTurnL ?? hold.turnL;
  restStop.gap = rig.restGapL;
  stopHandAt(rig, place, strings, at, restStop, MIDDLE_FINGER, out);
  yawOnNeck(rig, place, strings, at, hold.restYawL, out);
  return rollOnNeck(rig, place, strings, at, hold.restRollL, out);
}

function yawOnNeck(
  rig: RigPoints,
  place: InstrumentPlace,
  strings: StringsPlace,
  at: number,
  yaw: number,
  out: StopHand,
): StopHand {
  return turnOnNeck(rig, place, strings, at, strings.top, yaw, out);
}

function rollOnNeck(
  rig: RigPoints,
  place: InstrumentPlace,
  strings: StringsPlace,
  at: number,
  angle: number,
  out: StopHand,
): StopHand {
  return turnOnNeck(rig, place, strings, at, strings.axis, angle, out);
}

/**
 * Turns `out` in place around `axis` through the middle of the neck at `at` (0 to 1), by `angle`
 * radians. `axis` need not be a unit vector.
 */
function turnOnNeck(
  rig: RigPoints,
  place: InstrumentPlace,
  strings: StringsPlace,
  at: number,
  axis: Vector3,
  angle: number,
  out: StopHand,
): StopHand {
  if (angle === 0) {
    return out;
  }
  onInstrument(
    rig,
    place,
    stopPoint.fromArray(rig.nut).addScaledVector(neck.fromArray(rig.neck), at),
  );
  rollPivot
    .copy(strings.top)
    .normalize()
    .multiplyScalar(-BOWED_HANDS.neckDepth * neck.length())
    .add(stopPoint);
  handTurn.setFromAxisAngle(rollAxis.copy(axis).normalize(), angle);
  out.wrist.sub(rollPivot).applyQuaternion(handTurn).add(rollPivot);
  out.rotation.premultiply(handTurn);
  return out;
}

/**
 * Moves `strings.contact` along the strings to the sounding point of `loudness` (0 to 1, design
 * 5.3): a louder note plays nearer to the bridge (`docs/reference/string-technique.md`, section
 * 2.4).
 */
export function soundingPointAt(
  rig: RigPoints,
  loudness: number,
  strings: StringsPlace,
): StringsPlace {
  const [piano, forte] = rig.hold.soundingPoint;
  const share = piano + (forte - piano) * loudness;
  strings.contact.addScaledVector(strings.axis, (share - rig.contactShare) * rig.stringLength);
  return strings;
}

const meanTilted: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
const meanBow: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
const meanHand: BowHand = { wrist: new Vector3(), rotation: new Quaternion() };
const meanArm = createArmPose();

/**
 * Writes the direction of the right elbow in a fast run across two strings, in the model axes
 * (design 5.3, `docs/reference/string-technique.md`, section 2.3): the direction to the elbow of
 * the bow on `state.crossMean`. `out` must not be `hold`.
 */
function crossPole(
  rig: RigPoints,
  strings: StringsPlace,
  state: BowState,
  shoulder: { readonly position: Vector3; readonly rotation: Quaternion },
  hold: Vector3,
  weight: number,
  out: Vector3,
): Vector3 {
  heldBowAt(rig, strings, state.crossMean, state.bow, state.lift, meanTilted, meanBow);
  gripHand(rig, meanBow, 0, meanHand);
  const reach = rig.hold.moveReach;
  if (reach !== null) {
    keepMoveBend(rig.armR, shoulder.position, reach, weight, meanHand.wrist);
  }
  let elbow = solveArm(
    rig.armR.bind,
    shoulder.position,
    shoulder.rotation,
    meanHand.wrist,
    hold,
    meanArm,
  ).elbow;
  gripHand(rig, meanBow, rollToward(rig, meanBow, elbow), meanHand);
  if (reach !== null) {
    keepMoveBend(rig.armR, shoulder.position, reach, weight, meanHand.wrist);
  }
  elbow = solveArm(
    rig.armR.bind,
    shoulder.position,
    shoulder.rotation,
    meanHand.wrist,
    hold,
    meanArm,
  ).elbow;
  return out.subVectors(elbow, shoulder.position).normalize();
}

interface BowPlaces {
  readonly place: InstrumentPlace;
  readonly strings: StringsPlace;
  readonly bow: BowPlace;
  readonly hand: BowHand;
}

export function createBowPlaces(): BowPlaces {
  return {
    place: {
      local: new Quaternion(),
      rotation: new Quaternion(),
      pivot: new Vector3(),
      offset: new Vector3(),
    },
    strings: {
      contact: new Vector3(),
      axis: new Vector3(),
      top: new Vector3(),
      across: new Vector3(),
    },
    bow: { grip: new Vector3(), rotation: new Quaternion() },
    hand: { wrist: new Vector3(), rotation: new Quaternion() },
  };
}

const places = createBowPlaces();
/** The instrument on its short path in a move, for the bow ({@link poseBowed}). */
const bowInstrument = createPlace();
const tilted: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
const shoulderR = createFrame();
const shoulderL = createFrame();
const turn = new Quaternion();
const turnL = new Quaternion();
const tip = new Vector3();
const tipSide = new Vector3();
const pluckBow: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
const pluckHand: BowHand = { wrist: new Vector3(), rotation: new Quaternion() };
const palmOffset = new Vector3();
const restBow: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
/** The rest bow with no move of the via ({@link liftVia}), for {@link restRollOf}. */
const restBowAt: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
const viaRotation = new Quaternion();
const viaReach = new Vector3();
const held: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
const stickBind = new Vector3();
const pluckPalm = new Vector3();
const bowLocal = new Quaternion();
const bowBack = new Quaternion();
const aim = new Vector3();
const wristR = new Vector3();
const solved = createArmPose();
const poleR = new Vector3();
const chestInverse = new Quaternion();
const poleTuple: [number, number, number] = [0, 0, 0];
/** The number of times that the hand rolls to the elbow and the elbow turns to the hand. */
const ROLL_PASSES = 3;

/**
 * The largest difference between the roll of the hand around a moving bow and the mix of the
 * rolls of the two holds, in radians. In the lift and the lowering, it is the scale of a soft
 * limit ({@link holdArm}).
 */
const ROLL_SPREAD = 30 * MathUtils.DEG2RAD;

/**
 * The height of the hair above the strings of the playing bow of a carried violin or viola in the
 * lift and the lowering, in meters (design 5.2). The bow rises to this height over the part of the
 * move next to the play ({@link MOVE_LIFT_SPAN}), so that it leaves the strings first in a
 * lowering and comes down onto them last in a lift. The pose mixes the rest bow and the playing
 * bow, and with no lift, the small turn toward the rest bow near the play turned the bow on its
 * grip, so that the hair and the stick went up to 2.3 cm into the body of the instrument of the
 * cat and 2.1 cm into the violin of the red fox (`pnpm carry-check`). With 10 cm over a share of
 * 0.15, the bow still went 0.2 cm into the viola of the cat.
 */
const MOVE_LIFT = 0.1;

/**
 * The share of the move next to the play over which the bow rises to {@link MOVE_LIFT} (design
 * 5.2).
 */
const MOVE_LIFT_SPAN = 0.1;

/**
 * The order of the arms in the move of a carried violin or viola (design 5.2): in a lift the
 * instrument comes up first and the bow follows, as a real violinist brings the bow only to an
 * instrument under the jaw, and a lowering takes the reverse order.
 */
const CARRY_STAGGER = {
  /** The weight of the playing pose at which the instrument arm arrives. */
  leadUntil: 0.7,
  /** The weight of the playing pose at which the bow arm starts. */
  bowFrom: 0.3,
} as const;

function carriedFromLap(hold: BowedHold): boolean {
  return hold.restPawTurnL !== null && hold.rest !== null;
}

/**
 * Gives the weight of the instrument arm in a move, in [0, 1] (design 5.2). A carried violin or
 * viola leads the bow ({@link CARRY_STAGGER}), and a head that holds it takes the same weight.
 */
export function instrumentWeight(hold: BowedHold, weight: number): number {
  return carriedFromLap(hold) ? smoothstep(weight / CARRY_STAGGER.leadUntil) : weight;
}

const pole = new Vector3();
const holdPole = new Vector3();
const tipPole = new Vector3();
const poleL = new Vector3();
const restPole = new Vector3();
const handL: StopHand = { wrist: new Vector3(), rotation: new Quaternion() };

/**
 * Moves the rest bow of a hold with a via in place (design 5.2). The rest bow turns toward the
 * via so that the tip of an upright bow turns through the side and not through the head, and the
 * grip moves by `4 × weight` times `via.reach` so that the mixed grip moves by the reach at
 * `weight` 0.5 and by 0 at the ends.
 */
function liftVia(rig: RigPoints, frames: TorsoFrames, weight: number, bow: BowPlace): void {
  const via = rig.restBow.via;
  if (!via || weight <= 0 || weight >= 1) {
    return;
  }
  const share = Math.sin(Math.min(Math.PI / 2, Math.PI * weight));
  viaRotation.fromArray(via.rotation).premultiply(frames.root.rotation);
  mixRotation(bow.rotation, viaRotation, share, bow.rotation);
  bow.grip.addScaledVector(
    viaReach.fromArray(via.reach).applyQuaternion(frames.root.rotation),
    4 * weight,
  );
}

/** The turn from the posed instrument to its place in the playing pose. Each pose writes it. */
const toPlay = new Quaternion();

function shortTurn(q: Quaternion): Quaternion {
  return q.w < 0 ? q.set(-q.x, -q.y, -q.z, -q.w) : q;
}

/**
 * Writes {@link toPlay}: the turn from the posed instrument to its playing place, in the model
 * axes.
 */
function turnToPlay(rig: RigPoints, frames: TorsoFrames, place: InstrumentPlace): void {
  const parent = rig.parent === BONES.chest ? frames.chest : frames.root;
  placeInverse.copy(place.rotation).invert();
  toPlay.copy(parent.rotation).multiply(playTurn.fromArray(rig.hold.playTurn));
  shortTurn(toPlay.multiply(placeInverse));
}

/**
 * Mixes the rest bow and the playing bow (or the hands on them) by `weight` (design 5.2). Near
 * 180° in the middle of a move, the short path of {@link mixRotation} can jump and turn the bow
 * paw by about 170° in one frame, so the side of the path comes from the playing bow at its
 * playing place ({@link toPlay}). `out` can be `from` or `play`.
 */
function liftMix(from: Quaternion, play: Quaternion, weight: number, out: Quaternion): Quaternion {
  if (weight <= 0 || weight >= 1) {
    return mixRotation(from, play, weight, out);
  }
  const sign = from.dot(playBow.copy(play).premultiply(toPlay)) < 0 ? -1 : 1;
  return out
    .set(
      from.x + (sign * play.x - from.x) * weight,
      from.y + (sign * play.y - from.y) * weight,
      from.z + (sign * play.z - from.z) * weight,
      from.w + (sign * play.w - from.w) * weight,
    )
    .normalize();
}

const playBow = new Quaternion();
const placeInverse = new Quaternion();
const finger = { reach: 0, stopString: 1.5 } satisfies StopFinger;
const playGrip: StopGrip = { curl: 0, tilt: 0, turn: 0, gap: 0 };

/**
 * The fourth and the sixth positions of the violin on `fingerboard`. Between them, the left elbow
 * swings toward the body as the hand goes over the shoulder (`docs/reference/string-technique.md`,
 * section 1.5).
 */
const HIGH_ELBOW = [
  handPlaceOf(HAND_FRAMES.violin, 7),
  handPlaceOf(HAND_FRAMES.violin, 10),
] as const;

/**
 * The places of the hand frame of the violin in the second and in the fifth positions (the first
 * finger 3 and 8 semitones above the open string), on the target `fingerboard`. Between them, the
 * left hand tilts further over the neck by `BowedHold.highTilt`. A real hand goes up and over the
 * shoulder of the instrument from the third position to the sixth position
 * (`docs/reference/string-technique.md`, section 1.5). The tilt starts and ends one position
 * earlier, because the left forearm of the cat touches the upper bout of the viola from the third
 * position.
 */
const HIGH_HAND = [handPlaceOf(HAND_FRAMES.violin, 3), handPlaceOf(HAND_FRAMES.violin, 8)] as const;

function leftTilt(hold: BowedHold, fingerboard: number): number {
  return hold.highTilt * highShare(fingerboard);
}

function highShare(fingerboard: number): number {
  const [from, to] = HIGH_HAND;
  return smoothstep((fingerboard - from) / (to - from));
}

const turnAxis = new Vector3();
const elbowToward = new Vector3();

/**
 * Writes the direction of the left elbow while playing, in the axes of the chest (design 5.3,
 * `docs/reference/string-technique.md`, section 1.8): the violin and the viola bring the elbow
 * toward the body for the low strings, and the cello and the contrabass raise it.
 */
function leftElbow(
  hold: BowedHold,
  state: Pick<BowState, 'stopString' | 'fingerboard'>,
  out: Vector3,
): Vector3 {
  out.fromArray(hold.poleL);
  const [from, to] = HIGH_ELBOW;
  const angle =
    hold.elbowPerString * (3 - state.stopString) +
    hold.highElbow * smoothstep((state.fingerboard - from) / (to - from));
  turnAxis.crossVectors(out, elbowToward.fromArray(hold.elbowToward));
  const length = turnAxis.length();
  if (angle === 0 || length < 1e-9) {
    return out;
  }
  return out.applyAxisAngle(turnAxis.multiplyScalar(1 / length), angle);
}

const liftPole = new Vector3();

/**
 * Mixes the direction of the left elbow in place, in the axes of the chest (design 5.2), through
 * `BowedHold.liftPoleL` when set.
 */
function leftPole(rig: RigPoints, weight: number, play: Vector3): Vector3 {
  holdPole.fromArray(rig.restPoleL);
  const midPole = rig.hold.liftPoleL;
  if (!midPole || weight <= 0 || weight >= 1) {
    return mixDirection(holdPole, play, weight, play);
  }
  liftPole.fromArray(midPole);
  return weight < 0.5
    ? mixDirection(holdPole, liftPole, 2 * weight, play)
    : mixDirection(liftPole, play, 2 * weight - 1, play);
}

/** The paw in the axes of the instrument. */
interface PawGrip {
  /** The turn of the paw that the viewer sees, from the turn of the instrument. */
  readonly turn: Quaternion;
  /** From the pivot of the instrument, in the axes of the instrument. */
  readonly wrist: Vector3;
}

function createGrip(): PawGrip {
  return { turn: new Quaternion(), wrist: new Vector3() };
}

const toInstrument = new Quaternion();

/** Writes the grip of a paw in the axes of the instrument from `seen` ({@link turnedPaw}). */
function gripOf(place: InstrumentPlace, wrist: Vector3, seen: Quaternion, out: PawGrip): PawGrip {
  toInstrument.copy(place.rotation).invert();
  out.turn.multiplyQuaternions(toInstrument, seen);
  out.wrist.copy(wrist).sub(place.pivot).applyQuaternion(toInstrument);
  return out;
}

const liftRest = createPlace();
const liftPlay = createPlace();
const carryStrings = createBowPlaces().strings;
/** The strings of the held instrument while the bow moves after it ({@link poseBowed}). */
const heldStrings = createBowPlaces().strings;
const restHand: StopHand = { wrist: new Vector3(), rotation: new Quaternion() };
const playHand: StopHand = { wrist: new Vector3(), rotation: new Quaternion() };
const carryShoulder = createFrame();
const carryTurn = new Quaternion();
const carryPole = new Vector3();
const carryArm = createArmPose();
const handInRest = new Quaternion();
const handInPlay = new Quaternion();
const handInMix = new Quaternion();
const mixHand: StopHand = { wrist: new Vector3(), rotation: new Quaternion() };
const grip = createGrip();
const gripInverse = new Quaternion();
const carryShift = new Vector3();
const carryInverse = new Quaternion();
const carryPoint = new Vector3();
const carryRestPole = new Vector3();
const playFinger = { reach: 0, stopString: MIDDLE_FINGER.stopString } satisfies StopFinger;
const playPoleL = new Vector3();
const carryGrip: StopGrip = { curl: 0, tilt: 0, turn: 0, gap: 0 };

const armForearm = new Vector3();
const armUpper = new Vector3();
const armHinge = new Vector3();
const armBindTurn = new Quaternion();

/**
 * Gives the frame of the left arm from its joints so the twist of the paw in this frame matches
 * the forearm twist of the body retarget (design 4.4). The bind arm hangs, so its elbow axis is
 * +x, normal to the forearm.
 */
function armFrame(
  rig: RigPoints,
  shoulder: Vector3,
  elbow: Vector3,
  wrist: Vector3,
  out: Quaternion,
): Quaternion {
  const bind = rig.armL.bind;
  armForearm.fromArray(bind.wrist).sub(carryPoint.fromArray(bind.elbow)).normalize();
  armHinge.set(1, 0, 0).addScaledVector(armForearm, -armForearm.x).normalize();
  setFromBasis(armBindTurn, armHinge, armForearm).invert();
  armForearm.subVectors(wrist, elbow).normalize();
  armUpper.subVectors(elbow, shoulder).normalize();
  armHinge.crossVectors(armUpper, armForearm);
  if (armHinge.lengthSq() < 1e-8) {
    // A straight arm has no plane: the elbow axis of the bind pose turns with the forearm.
    armHinge.set(1, 0, 0).addScaledVector(armForearm, -armForearm.x);
  }
  setFromBasis(out, armHinge.normalize(), armForearm);
  return out.multiply(armBindTurn);
}

/**
 * Gives the turn of the left paw in the frame of its arm ({@link armFrame}), with `poleIn` in
 * the axes of the chest. It leaves the solved arm in `carryArm` and `carryShoulder`.
 */
function handInArm(
  rig: RigPoints,
  frames: TorsoFrames,
  weight: number,
  poleIn: Vector3,
  hand: StopHand,
  out: Quaternion,
): Quaternion {
  const chest = frames.chest;
  shoulderTurnL(rig, weight, carryTurn);
  const shoulder = poseShoulder(rig.armL, chest, rig.chestBind, carryTurn, carryShoulder);
  carryPole.copy(poleIn).applyQuaternion(chest.rotation);
  solveArm(rig.armL.bind, shoulder.position, shoulder.rotation, hand.wrist, carryPole, carryArm);
  armFrame(rig, shoulder.position, carryArm.elbow, carryArm.wrist, out);
  return out.invert().multiply(hand.rotation);
}

const pawTurn = new Quaternion();

/**
 * Gives the left paw that the viewer sees: turned in the plane of its palm by `angle` radians
 * (design 4.4).
 */
function turnedPaw(hand: Quaternion, angle: number, out: Quaternion): Quaternion {
  return out.copy(hand).multiply(pawTurn.setFromAxisAngle(X_AXIS, angle));
}

const seenGrip = new Quaternion();
const seenMix = new Quaternion();

/**
 * Lets the left paw of a violin or a viola carry the instrument from the lap to the jaw and back
 * (design 5.2, 4.4): the paw leads and the instrument hangs from the seen paw
 * ({@link turnedPaw}), or with `BowedHold.carryVia`, the instrument leads on {@link viaTurn} and
 * the paw follows. Without a via, the palm turn uses `(1 - weight)²`: with `1 - weight`, the claws
 * of the cat go 2.4 cm into the viola in a lowering. It returns `pawTurnL` of `AnimalPose`, or
 * `null` when the paw does not carry the instrument or at the play.
 */
function carryLift(
  rig: RigPoints,
  frames: TorsoFrames,
  state: BowState,
  weight: number,
  note: number,
  elbow: Vector3,
  place: InstrumentPlace,
  out: StopHand,
): number | null {
  const hold = rig.hold;
  const restTurn = hold.restPawTurnL;
  if (restTurn === null || !hold.rest || weight >= 1) {
    return null;
  }

  instrumentAt(rig, frames, 0, liftRest);
  stringsAt(rig, liftRest, carryStrings);
  restHandAt(rig, liftRest, carryStrings, restHand);
  if (weight <= 0) {
    copyPlace(liftRest, place);
    out.wrist.copy(restHand.wrist);
    out.rotation.copy(restHand.rotation);
    return restTurn;
  }
  // A paw nearer to the nut by the rule of the wrist clearance (design 5.3) carries the instrument
  // on the path of the grip of `RigPoints.restCarryPlace`, and keeps its own grip up the neck from
  // that grip by a share of `1 - weight`.
  const slides = rig.restCarryPlace !== hold.restPlace;
  if (slides) {
    carryShift.copy(restHand.wrist);
    restHandAt(rig, liftRest, carryStrings, restHand, rig.restCarryPlace);
    carryShift.sub(restHand.wrist).applyQuaternion(carryInverse.copy(liftRest.rotation).invert());
  }

  instrumentAt(rig, frames, 1, liftPlay);
  stringsAt(rig, liftPlay, carryStrings);
  playFinger.reach = state.reach;
  playFinger.stopString = state.stopString;
  const playAngle = hold.turnL;
  const playTilt = leftTilt(hold, state.fingerboard);
  carryGrip.tilt = playTilt;
  carryGrip.curl = stopCurl(hold, playTilt, highShare(state.fingerboard));
  carryGrip.turn = playAngle;
  carryGrip.gap = rig.gapL;
  stopHandAt(rig, liftPlay, carryStrings, note, carryGrip, playFinger, playHand);

  handInArm(rig, frames, 0, carryRestPole.fromArray(rig.restPoleL), restHand, handInRest);
  const restTwist = bodyTwist(rig, restHand.rotation, restTurn);
  handInArm(rig, frames, 1, leftElbow(hold, state, playPoleL), playHand, handInPlay);
  const playTwist = bodyTwist(rig, playHand.rotation, playAngle);
  mixTwist(rig, handInRest, handInPlay, playTwist - restTwist, weight, handInMix);
  out.wrist
    .lerpVectors(restHand.wrist, playHand.wrist, weight)
    .addScaledVector(
      liftReach.fromArray(rig.liftReach).applyQuaternion(frames.root.rotation),
      4 * weight * (1 - weight),
    );
  shoulderTurnL(rig, weight, carryTurn);
  const shoulder = poseShoulder(rig.armL, frames.chest, rig.chestBind, carryTurn, carryShoulder);
  if (hold.moveReach !== null) {
    keepMoveBend(rig.armL, shoulder.position, hold.moveReach, weight, out.wrist);
  }
  carryPole.copy(elbow).applyQuaternion(frames.chest.rotation);
  solveArm(rig.armL.bind, shoulder.position, shoulder.rotation, out.wrist, carryPole, carryArm);
  out.wrist.copy(carryArm.wrist);
  armFrame(rig, shoulder.position, carryArm.elbow, carryArm.wrist, out.rotation).multiply(
    handInMix,
  );
  const angle = rig.carryVia
    ? restTurn + (playAngle - restTurn) * weight
    : playAngle + (restTurn - playAngle) * (1 - weight) ** 2;

  // The grip at this weight: each value of the grip mixes from the rest grip to the playing grip
  // of the note, so that the neck stays between the palm and the finger block on the whole way.
  const stop = rig.restCarryPlace + (note - rig.restCarryPlace) * weight;
  carryGrip.tilt = playTilt * weight;
  carryGrip.curl =
    hold.restCurlL +
    (stopCurl(hold, carryGrip.tilt, highShare(state.fingerboard) * weight) - hold.restCurlL) *
      weight;
  carryGrip.turn = angle;
  carryGrip.gap = rig.restGapL + (rig.gapL - rig.restGapL) * weight;
  playFinger.reach = state.reach * weight;
  playFinger.stopString =
    MIDDLE_FINGER.stopString + (state.stopString - MIDDLE_FINGER.stopString) * weight;
  stopHandAt(rig, liftPlay, carryStrings, stop, carryGrip, playFinger, mixHand);
  yawOnNeck(rig, liftPlay, carryStrings, stop, hold.restYawL * (1 - weight), mixHand);
  rollOnNeck(rig, liftPlay, carryStrings, stop, hold.restRollL * (1 - weight), mixHand);
  gripOf(liftPlay, mixHand.wrist, turnedPaw(mixHand.rotation, angle, seenGrip), grip);

  if (rig.carryVia) {
    viaTurn(rig, rig.carryVia, frames, weight, place.rotation);
    seenMix.copy(place.rotation).multiply(grip.turn);
    out.rotation.copy(seenMix).multiply(pawTurn.setFromAxisAngle(X_AXIS, -angle));
  } else {
    turnedPaw(out.rotation, angle, seenMix);
    place.rotation.copy(seenMix).multiply(gripInverse.copy(grip.turn).invert());
  }
  place.pivot.copy(out.wrist).sub(grip.wrist.applyQuaternion(place.rotation));
  const parent = rig.parent === BONES.chest ? frames.chest : frames.root;
  place.local.copy(parent.rotation).invert().multiply(place.rotation);
  placeOffset(rig, frames, place);
  if (slides) {
    out.wrist.addScaledVector(carryShift.applyQuaternion(place.rotation), 1 - weight);
  }
  return angle;
}

const viaControl = new Quaternion();
const viaFrom = new Quaternion();
const viaTo = new Quaternion();

/**
 * Gives the world rotation of a carried instrument with `carryVia` (design 5.2): a quadratic
 * curve from `liftRest.rotation` to `liftPlay.rotation` whose control point
 * `2 × via - (rest + play) / 2` passes near `carryVia` at `weight` 0.5 with no stop.
 */
function viaTurn(
  rig: RigPoints,
  carryVia: Quat,
  frames: TorsoFrames,
  weight: number,
  out: Quaternion,
): Quaternion {
  const parent = rig.parent === BONES.chest ? frames.chest : frames.root;
  const via = viaControl.fromArray(carryVia).premultiply(parent.rotation);
  const from = liftRest.rotation;
  const to = liftPlay.rotation;
  const fromSign = from.dot(via) < 0 ? -0.5 : 0.5;
  const toSign = to.dot(via) < 0 ? -0.5 : 0.5;
  via
    .set(
      2 * via.x - fromSign * from.x - toSign * to.x,
      2 * via.y - fromSign * from.y - toSign * to.y,
      2 * via.z - fromSign * from.z - toSign * to.z,
      2 * via.w - fromSign * from.w - toSign * to.w,
    )
    .normalize();
  mixRotation(from, via, weight, viaFrom);
  mixRotation(via, to, weight, viaTo);
  return mixRotation(viaFrom, viaTo, weight, out);
}

function copyPlace(from: InstrumentPlace, out: InstrumentPlace): void {
  out.local.copy(from.local);
  out.rotation.copy(from.rotation);
  out.pivot.copy(from.pivot);
  out.offset.copy(from.offset);
}

const twistAxis = new Vector3();
const twistRest = new Quaternion();
const twistPlay = new Quaternion();
const swingRest = new Quaternion();
const swingPlay = new Quaternion();

/**
 * Gives the twist angle around unit `axis`, from -π to π, with `q` as the swing after the twist.
 */
function twistOf(q: Quaternion, axis: Vector3): number {
  const angle = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w);
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * Gives the twist of the left paw from the bind of the body, from -π to π, using the arm in
 * `carryShoulder` and `carryArm`. `palmTurn` is in radians.
 */
function bodyTwist(rig: RigPoints, hand: Quaternion, palmTurn: number): number {
  const { position } = carryShoulder;
  return bodyPawTwist(rig.pawBindL, position, carryArm.elbow, carryArm.wrist, hand, palmTurn);
}

/**
 * Mixes two turns of the left paw in the frame of its arm ({@link armFrame}, design 5.2) by
 * separating the swing and the twist; a mix of the whole turns can bend the wrist far past both
 * ends in the middle. The twist follows `pawChange` (from -2π to 2π) so the twist of the body paw
 * stays between -π and π and the twist bone of the forearm does not turn over. `out` must not be
 * `from` or `to`.
 */
function mixTwist(
  rig: RigPoints,
  from: Quaternion,
  to: Quaternion,
  pawChange: number,
  weight: number,
  out: Quaternion,
): Quaternion {
  const bind = rig.armL.bind;
  twistAxis.fromArray(bind.wrist).sub(carryPoint.fromArray(bind.elbow)).normalize();
  const a = twistOf(from, twistAxis);
  const b = twistOf(to, twistAxis);
  const change = b - a + 2 * Math.PI * Math.round((pawChange - (b - a)) / (2 * Math.PI));
  swingRest.copy(from).multiply(twistRest.setFromAxisAngle(twistAxis, -a));
  swingPlay.copy(to).multiply(twistPlay.setFromAxisAngle(twistAxis, -b));
  mixRotation(swingRest, swingPlay, weight, out);
  return out.multiply(twistRest.setFromAxisAngle(twistAxis, a + change * weight));
}

function restCurlOf(hold: BowedHold): number {
  return hold.restPawTurnL === null ? stopCurl(hold, 0, 0) : hold.restCurlL;
}

interface HoldArm {
  /** In the model axes. */
  readonly wrist: Vector3;
  /** The world rotation of the hand. */
  readonly rotation: Quaternion;
  /** The direction of the elbow, in the model axes. */
  readonly pole: Vector3;
  /** The elbow of the last solve, in the model axes. */
  readonly elbow: Vector3;
  /** The wrist of the last solve, in the reach of the arm, in the model axes. */
  readonly reached: Vector3;
  /** The world rotation of the forearm of the last solve. */
  readonly forearm: Quaternion;
  /** The roll of the hand around the stick, in radians. */
  angle: number;
  /** The turn of the hand on the stick (`BowedHold.stickTurnR`), in radians. */
  onStick: number;
}

function createHoldArm(): HoldArm {
  return {
    wrist: new Vector3(),
    rotation: new Quaternion(),
    pole: new Vector3(),
    elbow: new Vector3(),
    reached: new Vector3(),
    forearm: new Quaternion(),
    angle: 0,
    onStick: 0,
  };
}

const bowArm = createHoldArm();
const pluckArm = createHoldArm();
const playArm = createHoldArm();
const steadyBow: BowPlace = { grip: new Vector3(), rotation: new Quaternion() };
const meanForearm = new Quaternion();
const basePole = new Vector3();

/**
 * Turns from `a` to `b` at an even speed on the side of {@link mixRotationNear} (nearer `near`).
 * On the long side, a normalized linear mix turns fastest in the middle: the contrabass paw
 * turned at 2,300°/s there. `out` must not be `a` or `b`.
 */
function turnNear(
  a: Quaternion,
  b: Quaternion,
  t: number,
  near: Quaternion,
  out: Quaternion,
): Quaternion {
  const sign = a.dot(near) * b.dot(near) < 0 ? -1 : 1;
  const half = Math.acos(MathUtils.clamp(sign * a.dot(b), -1, 1));
  const sin = Math.sin(half);
  if (sin < 1e-6) {
    return mixRotationNear(a, b, t, near, out);
  }
  const wa = Math.sin((1 - t) * half) / sin;
  const wb = (sign * Math.sin(t * half)) / sin;
  return out
    .set(wa * a.x + wb * b.x, wa * a.y + wb * b.y, wa * a.z + wb * b.z, wa * a.w + wb * b.w)
    .normalize();
}

/**
 * The weight of the playing pose up to which the bow wrist takes the full smooth reach limit
 * ({@link softReach}). From it to the play, the limit fades out, so the play keeps its targets.
 */
const SOFT_REACH_UNTIL = 0.9;
const softWrist = new Vector3();

/**
 * Moves `wrist` in place toward `shoulder` past `arm.reach` with a smooth limit in the lift and
 * the lowering ({@link ARM_REACH}), fading out from {@link SOFT_REACH_UNTIL} to the play. A
 * target out of reach straightened the arm, and the elbow stopped from 1,000°/s in one step, as
 * the rest bow of the rabbit moved on its path in the lift.
 */
function softReach(arm: ArmRig, shoulder: Vector3, weight: number, wrist: Vector3): Vector3 {
  const share = 1 - smoothstep((weight - SOFT_REACH_UNTIL) / (1 - SOFT_REACH_UNTIL));
  const distance = wrist.distanceTo(shoulder);
  if (share <= 0 || distance <= arm.reach) {
    return wrist;
  }
  const spare = arm.reach / ARM_REACH - arm.reach;
  const limited = arm.reach + spare * Math.tanh((distance - arm.reach) / spare);
  softWrist
    .copy(wrist)
    .sub(shoulder)
    .multiplyScalar(limited / distance)
    .add(shoulder);
  return wrist.lerp(softWrist, share);
}

const wristFrom = new Vector3();
const wristTo = new Vector3();

/**
 * Mixes the reached wrists of {@link bowArm} and {@link pluckArm}: the bend of the elbow mixes
 * on a straight line, and the direction from the shoulder to the wrist turns between the two
 * directions. The plucking palm of the red fox lies out of the reach of its arm: with a straight
 * line between the two wrists, the upper arm turned at 5,000°/s near the end of a change, and
 * with a straight line between the reached wrists, it stopped from 1,000°/s at the end.
 */
function mixWrist(arm: ArmRig, shoulder: Vector3, share: number, out: Vector3): Vector3 {
  const upper = arm.bind.upperLength;
  const lower = arm.bind.lowerLength;
  const bendOf = (distance: number): number =>
    Math.acos(
      MathUtils.clamp((upper ** 2 + lower ** 2 - distance ** 2) / (2 * upper * lower), -1, 1),
    );
  wristFrom.subVectors(bowArm.reached, shoulder);
  wristTo.subVectors(pluckArm.reached, shoulder);
  const from = bendOf(wristFrom.length());
  const bend = from + (bendOf(wristTo.length()) - from) * share;
  const distance = Math.sqrt(upper ** 2 + lower ** 2 - 2 * upper * lower * Math.cos(bend));
  mixDirection(wristFrom, wristTo, share, out);
  return out.multiplyScalar(distance).add(shoulder);
}

const steadyArm = createArmPose();

/**
 * Places the right hand on a playing bow as the steady hold of {@link holdArm} (`elbowPole` is
 * in the model axes). `bowRangeOf()` of `pose/bowed-rig.ts` uses it so that it tests the wrist of
 * the pose.
 */
export function steadyHand(
  rig: RigPoints,
  bow: BowPlace,
  shoulder: { readonly position: Vector3; readonly rotation: Quaternion },
  elbowPole: Vector3,
  out: BowHand,
): BowHand {
  gripHand(rig, bow, 0, out);
  for (let pass = 0; pass < ROLL_PASSES; pass++) {
    const { elbow } = solveArm(
      rig.armR.bind,
      shoulder.position,
      shoulder.rotation,
      out.wrist,
      elbowPole,
      steadyArm,
    );
    gripHand(rig, bow, rollToward(rig, bow, elbow), out);
  }
  const keep = rig.hold.stickTurnR;
  if (keep !== null) {
    turnOnStick(rig, keep, shoulder.position, shoulder.rotation, elbowPole, out);
  }
  return out;
}

const restShoulder = createFrame();
const restTurn = new Quaternion();
const restArmPole = new Vector3();
const restArm = createArmPose();
const restGrip: BowHand = { wrist: new Vector3(), rotation: new Quaternion() };

/**
 * Gives the roll of the right hand around `bow` (the rest bow with no move of the via) in the
 * rest pose, in radians (design 5.2). In a move, the roll mixes from this roll to the roll of the
 * play: the roll toward the elbow of the moving arm is far from steady where the stick points
 * near the elbow, and the rest bow of the red fox turned the bow paw by 180° in the first fifth
 * of each lift, at up to 2,000°/s.
 */
function restRollOf(rig: BowedRig, frames: TorsoFrames, bow: BowPlace): number {
  const shoulder = poseShoulder(
    rig.armR,
    frames.chest,
    rig.chestBind,
    shoulderTurn(rig, 0, restTurn),
    restShoulder,
  );
  restArmPole.fromArray(rig.restPoleR).applyQuaternion(frames.root.rotation);
  gripHand(rig, bow, 0, restGrip);
  let angle = 0;
  for (let pass = 0; pass < ROLL_PASSES; pass++) {
    const { elbow } = solveArm(
      rig.armR.bind,
      shoulder.position,
      shoulder.rotation,
      restGrip.wrist,
      restArmPole,
      restArm,
    );
    angle = rollToward(rig, bow, elbow);
    gripHand(rig, bow, angle, restGrip);
  }
  return angle;
}

/**
 * Places the bow hand of one hold: the bow on the strings (`pizzicato` 0) or pizzicato
 * (`pizzicato` 1). The caller places `places.bow`, `restBow`, `pluckBow`, `pluckPalm`, and
 * `basePole` first. The function takes separate arguments so that a frame and the call for the
 * steady hold make no object.
 */
function holdArm(
  rig: BowedRig,
  chest: { readonly rotation: Quaternion },
  shoulder: { readonly position: Vector3; readonly rotation: Quaternion },
  strings: StringsPlace,
  state: BowState,
  weight: number,
  restRoll: number,
  pizzicato: number,
  out: HoldArm,
): HoldArm {
  const bow = places.bow;
  const heldHand = places.hand;
  if (weight < 1) {
    // In the lift and the lowering, the hand mixes the rest bow with the bow of the steady hold
    // of the play, with its own roll. The roll toward the elbow of the moving arm passed the far
    // side of the stick and turned the bow paw of the hippo by 50° in 12 ms.
    holdArm(rig, chest, shoulder, strings, state, 1, restRoll, pizzicato, playArm);
    steadyBow.rotation
      .copy(playArm.rotation)
      .multiply(bowBack.setFromAxisAngle(X_AXIS, -playArm.onStick))
      .multiply(bowLocal.setFromAxisAngle(stickBind.fromArray(rig.stick), -playArm.angle));
    steadyBow.grip.fromArray(rig.grip).applyQuaternion(playArm.rotation).add(playArm.wrist);
  }
  pluckBow.grip.copy(pluckPalm);
  liftMix(restBow.rotation, bow.rotation, weight, held.rotation);
  held.grip.lerpVectors(restBow.grip, bow.grip, weight);
  gripHand(rig, held, 0, heldHand);
  wristR.lerpVectors(heldHand.wrist, pluckPalm, pizzicato * weight);
  holdPole.copy(basePole);
  if (pizzicato * weight > 0) {
    mixDirection(
      holdPole,
      tipPole.fromArray(rig.hold.polePizzicato).applyQuaternion(chest.rotation),
      pizzicato * weight,
      holdPole,
    );
  }
  // In a fast run across two strings, the elbow keeps the mean string of the run. In the lift and
  // the lowering, the rule fades in over the second half of the move, because the arm then comes
  // from the rest pose and not from the bow of the mean string.
  const crossShare = smoothstep(2 * weight - 1) * (1 - pizzicato);
  if (state.crossMean !== state.string && crossShare > 0) {
    mixDirection(
      holdPole,
      crossPole(rig, strings, state, shoulder, holdPole, weight, tipPole),
      crossShare,
      holdPole,
    );
  }
  pole.copy(holdPole);
  aim.copy(
    solveArm(rig.armR.bind, shoulder.position, shoulder.rotation, wristR, pole, solved).elbow,
  );

  let angle = 0;
  const steady = weight === 1 && pizzicato === 0;
  for (let pass = 0; pass < ROLL_PASSES; pass++) {
    const bowRoll = rollToward(rig, bow, aim);
    if (steady) {
      angle = bowRoll;
      gripHand(rig, bow, angle, heldHand);
    } else {
      let pluckRoll = 0;
      if (pizzicato > 0 && weight === 1) {
        pluckRoll = rollToward(rig, pluckBow, aim);
        gripHand(rig, pluckBow, pluckRoll, pluckHand);
        pluckHand.wrist
          .copy(pluckPalm)
          .sub(palmOffset.fromArray(rig.armR.palm).applyQuaternion(pluckHand.rotation));
        pluckBow.grip.fromArray(rig.grip).applyQuaternion(pluckHand.rotation).add(pluckHand.wrist);
      }
      const playRoll = weight < 1 ? playArm.angle : bowRoll + (pluckRoll - bowRoll) * pizzicato;
      gripHand(rig, bow, bowRoll, heldHand);
      if (pizzicato > 0 && weight === 1) {
        mixRotationNear(
          heldHand.rotation,
          pluckHand.rotation,
          pizzicato,
          solved.lower,
          heldHand.rotation,
        );
        heldHand.wrist.lerpVectors(heldHand.wrist, pluckHand.wrist, pizzicato);
      }
      if (weight < 1) {
        held.rotation.copy(steadyBow.rotation);
        held.grip.copy(steadyBow.grip);
      } else {
        held.rotation
          .copy(heldHand.rotation)
          .multiply(bowLocal.setFromAxisAngle(stickBind.fromArray(rig.stick), -playRoll));
        held.grip.fromArray(rig.grip).applyQuaternion(heldHand.rotation).add(heldHand.wrist);
      }
      const fromRoll = weight < 1 ? restRoll : 0;
      liftMix(restBow.rotation, held.rotation, weight, held.rotation);
      held.grip.lerpVectors(restBow.grip, held.grip, weight);
      const mixed = fromRoll + (playRoll - fromRoll) * weight;
      const own = rollToward(rig, held, aim);
      // In the lift and the lowering, the limit is soft, and the roll toward the elbow fades out
      // near the play, so that the roll meets the roll of the play at the weight 1. A hard limit
      // turned the bow paw of the dog at up to 4,350°/s at the start of a lowering.
      angle =
        weight < 1
          ? mixed + (1 - weight ** 3) * ROLL_SPREAD * Math.tanh((own - mixed) / ROLL_SPREAD)
          : MathUtils.clamp(own, mixed - ROLL_SPREAD, mixed + ROLL_SPREAD);
      gripHand(rig, held, angle, heldHand);
    }
    aim.copy(
      solveArm(rig.armR.bind, shoulder.position, shoulder.rotation, heldHand.wrist, pole, solved)
        .elbow,
    );
  }
  const keep = rig.hold.stickTurnR;
  out.onStick = 0;
  if (keep !== null) {
    out.onStick = turnOnStick(rig, keep, shoulder.position, shoulder.rotation, pole, heldHand);
    solveArm(rig.armR.bind, shoulder.position, shoulder.rotation, heldHand.wrist, pole, solved);
  }
  const moveReach = rig.hold.moveReach;
  if (weight < 1 && moveReach !== null) {
    // The elbow keeps a bend in the move. The hand keeps its turn, so that the roll of the hand
    // stays the roll of the passes above.
    keepMoveBend(rig.armR, shoulder.position, moveReach, weight, heldHand.wrist);
    solveArm(rig.armR.bind, shoulder.position, shoulder.rotation, heldHand.wrist, pole, solved);
  }
  out.wrist.copy(heldHand.wrist);
  out.rotation.copy(heldHand.rotation);
  out.pole.copy(pole);
  out.elbow.copy(solved.elbow);
  out.reached.copy(solved.wrist);
  out.forearm.copy(solved.lower);
  out.angle = angle;
  return out;
}

const armTask = createArmTask();

/**
 * Writes the arms and the instrument of a bowed string player into `rotations` and `offset`
 * (design 5.3, 4.7, 5.2, 5.5). `weight` is the eased weight of the playing pose (0 is the rest
 * pose). The caller writes the lean of the hold into the spine before it calculates `frames`. It
 * returns `pawTurnL` of `AnimalPose`: the turn of the left paw in the plane of its palm.
 */
export function poseBowed(
  rig: BowedRig,
  frames: TorsoFrames,
  state: BowState,
  weight: number,
  rotations: Float32Array,
  offset: [number, number, number],
): number {
  const h = BOWED_HANDS;
  const chest = frames.chest;
  const { place, strings, bow, hand: heldHand } = places;
  const carries = carriedFromLap(rig.hold);
  const weightL = instrumentWeight(rig.hold, weight);
  const weightR = carries
    ? smoothstep((weight - CARRY_STAGGER.bowFrom) / (1 - CARRY_STAGGER.bowFrom))
    : weight;
  instrumentAt(rig, frames, weightL, place);
  const [low, high] = rig.stopRange;
  const note = low + (state.fingerboard + state.vibrato) * (high - low);
  const stop = stopAt(rig.hold, note, weightL);
  leftElbow(rig.hold, state, poleL);
  leftPole(rig, weightL, poleL);
  const pawTurnL = carryLift(rig, frames, state, weightL, note, poleL, place, handL);
  const carried = pawTurnL !== null;
  // In a move, the bow goes to the strings of the instrument on its short path from the rest to
  // the play: on the strings of the carried instrument, the bow arm goes 6.3 cm into the body of
  // the cat in a lowering. The two paths meet at the play.
  const bowPlace = carries ? instrumentAt(rig, frames, weightR, bowInstrument) : place;
  turnToPlay(rig, frames, bowPlace);
  soundingPointAt(rig, state.loudness, stringsAt(rig, bowPlace, strings));
  const lift = state.lift + (carries ? MOVE_LIFT * smoothstep((1 - weightR) / MOVE_LIFT_SPAN) : 0);
  const tilt = heldBowAt(rig, strings, state.string, state.bow, lift, tilted, bow);

  tip.fromArray(rig.hold.pizzicatoTip).applyQuaternion(chest.rotation);
  tip.addScaledVector(strings.axis, -tip.dot(strings.axis)).normalize();
  setFromBasis(
    pluckBow.rotation,
    tip,
    tipSide.crossVectors(tip, strings.axis).normalize(),
  ).multiply(bowAlign.fromArray(rig.bowAlign));
  onInstrument(rig, bowPlace, pluckPalm.fromArray(rig.pluck))
    .addScaledVector(strings.top, h.pluckHeight)
    .addScaledVector(strings.across, state.pluck * h.pluck * state.gesture - rig.pluckSide);
  pluckBow.grip.copy(pluckPalm);

  const pizzicato = smoothstep(state.pizzicato);
  shoulderTurn(rig, weightR, turn);
  const shoulder = poseShoulder(rig.armR, chest, rig.chestBind, turn, shoulderR);

  restBow.rotation.fromArray(rig.restBow.rotation).premultiply(frames.root.rotation);
  posePoint(frames.root, ORIGIN, rig.restBow.grip, restBow.grip);
  restBowAt.rotation.copy(restBow.rotation);
  restBowAt.grip.copy(restBow.grip);
  liftVia(rig, frames, weightR, restBow);

  // Each mix runs only when it changes the direction, to keep the time of a frame.
  const [bowLow, bowHigh] = rig.bowRange;
  const tipShare = MathUtils.clamp((state.bow - bowLow) / (bowHigh - bowLow), 0, 1);
  restPole.fromArray(rig.hold.poleR);
  if (tipShare > 0) {
    mixDirection(restPole, tipPole.fromArray(rig.hold.poleTipR), tipShare, restPole);
  }
  restPole.applyQuaternion(chest.rotation);
  if (weightR < 1) {
    basePole.fromArray(rig.restPoleR).applyQuaternion(frames.root.rotation);
    mixDirection(basePole, restPole, weightR, basePole);
  } else {
    basePole.copy(restPole);
  }
  const restRoll = weightR < 1 ? restRollOf(rig, frames, restBowAt) : 0;
  let angle: number;
  let onStick: number;
  if (pizzicato <= 0 || pizzicato >= 1) {
    holdArm(rig, chest, shoulder, strings, state, weightR, restRoll, pizzicato, bowArm);
    heldHand.wrist.copy(bowArm.wrist);
    heldHand.rotation.copy(bowArm.rotation);
    pole.copy(bowArm.pole);
    angle = bowArm.angle;
    onStick = bowArm.onStick;
  } else {
    // A change between the bow and pizzicato mixes the two holds of the arm at the same time,
    // each with its own elbow. A roll toward the elbow of the moving arm swung the hand of the
    // cello by 68° in 1/240 s near the start of a change. The hand turns at an even speed on the
    // side on which it stays nearer the mean of the two forearms, as the two hands of the
    // contrabass are near 180° apart.
    holdArm(rig, chest, shoulder, strings, state, weightR, restRoll, 0, bowArm);
    holdArm(rig, chest, shoulder, strings, state, weightR, restRoll, 1, pluckArm);
    mixRotation(bowArm.forearm, pluckArm.forearm, 0.5, meanForearm);
    turnNear(bowArm.rotation, pluckArm.rotation, pizzicato, meanForearm, heldHand.rotation);
    mixWrist(rig.armR, shoulder.position, pizzicato, heldHand.wrist);
    angle = bowArm.angle + (pluckArm.angle - bowArm.angle) * pizzicato;
    onStick = bowArm.onStick + (pluckArm.onStick - bowArm.onStick) * pizzicato;
    // The elbow moves on a straight line between the elbows of the two holds. A mix of the two
    // directions of the elbow passed near the line from the shoulder to the wrist, and the upper
    // arm of the red fox turned at 4,300°/s there.
    pole.lerpVectors(bowArm.elbow, pluckArm.elbow, pizzicato).sub(shoulder.position);
  }

  softReach(rig.armR, shoulder.position, weightR, heldHand.wrist);
  poleR.copy(pole).applyQuaternion(chestInverse.copy(chest.rotation).invert()).toArray(poleTuple);
  armTask.arm = rig.armR;
  armTask.shoulder = shoulder;
  armTask.wrist = heldHand.wrist;
  armTask.hand = heldHand.rotation;
  armTask.pole = poleTuple;
  writeArm(armTask, chest.rotation, rotations);

  // The bow turns back in the hand by the roll, so that its hair keeps its side, and the fingers
  // turn it by the tilt while the bow plays. It also turns back by the turn of the hand on the
  // stick, so that it keeps its place.
  bowLocal.setFromAxisAngle(
    stickBind.fromArray(rig.stick),
    tilt * weightR * (1 - pizzicato) - angle,
  );
  if (onStick !== 0) {
    bowLocal.premultiply(bowBack.setFromAxisAngle(X_AXIS, -onStick));
  }
  setBoneRotation(rotations, BONES.bow, bowLocal);

  finger.reach = state.reach * weightL;
  finger.stopString = MIDDLE_FINGER.stopString + (state.stopString - 1.5) * weightL;
  const handTilt = leftTilt(rig.hold, state.fingerboard) * weightL;
  const restCurl = restCurlOf(rig.hold);
  const curlL =
    restCurl +
    (stopCurl(rig.hold, handTilt, highShare(state.fingerboard) * weightL) - restCurl) * weightL;
  if (!carried) {
    playGrip.curl = curlL;
    playGrip.tilt = handTilt;
    playGrip.turn = rig.hold.turnL;
    playGrip.gap = rig.gapL;
    // While the bow still moves after the instrument, the bow strings lie on the short path, so
    // the paw takes the strings of the held instrument.
    const stopStrings = weightR < 1 ? stringsAt(rig, place, heldStrings) : strings;
    stopHandAt(rig, place, stopStrings, stop, playGrip, finger, handL);
  }
  shoulderTurnL(rig, weightL, turnL);
  armTask.arm = rig.armL;
  armTask.shoulder = poseShoulder(rig.armL, chest, rig.chestBind, turnL, shoulderL);
  armTask.wrist = handL.wrist;
  armTask.hand = handL.rotation;
  armTask.pole = poleL.toArray(poleTuple);
  writeArm(armTask, chest.rotation, rotations);

  setBoneRotation(rotations, rig.armR.bones.shoulder, turn);
  setBoneRotation(rotations, rig.armL.bones.shoulder, turnL);
  setBoneRotation(rotations, BONES.instrument, place.local);
  place.offset.toArray(offset);
  const pressSize = Math.min(state.gesture, h.pressGestureMax);
  writeCurl(rig.armL, curlL + h.pressL * state.press * pressSize * weightL, rotations);
  writeCurl(rig.armR, rig.hold.curlR, rotations);
  return carried ? pawTurnL : rig.hold.turnL;
}
