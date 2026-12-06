import { MathUtils, Quaternion, Vector3 } from 'three';

import { boneIndex } from '@pawchestra/core/models/rig.ts';
import { bodyPawTwist } from '@pawchestra/core/models/body-rig.ts';
import type { Quat } from '@pawchestra/core/models/tuples.ts';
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
import { smoothstep } from '@pawchestra/core/math.ts';
import type { BowState } from './strokes.ts';
import { ORIGIN } from '@pawchestra/core/models/tuples.ts';

/** The sizes of the hand motion of the bowed strings, in meters and radians (design 5.3). */
export const BOWED_HANDS = {
  /** The right palm is this high above the strings to pluck. */
  pluckHeight: 0.035,
  /** The plucking hand moves this far to each side of the strings, at a gesture size of 1. */
  pluck: 0.012,
  /** The extra curl of the left fingers of a press at the note start, at a gesture size of 1. */
  pressL: 15 * MathUtils.DEG2RAD,
  /**
   * The largest gesture size of the press of the left fingers. The players take the loudness
   * stretched to the dynamics of the score, so a loud note has a gesture size of up to 1.2 times
   * the amplitude. With that size, the press of the first note folded the skin of the left paw at
   * the end of the lift: 14 faces at the 95th percentile against the limit 8 of the arm gate. With
   * 1, 10 faces folded, and with 0.95, 8.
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
   * The curl of the right fingers around the bow stick (design 4.6), for a hold with no own curl
   * (`BowedHold.curlR`).
   */
  curlR: 45 * MathUtils.DEG2RAD,
} as const;

const BONES = {
  chest: boneIndex('chest'),
  instrument: boneIndex('instrument'),
  bow: boneIndex('bow'),
} as const;

/** The instrument at its posed place. */
interface InstrumentPlace {
  /** The rotation of the `instrument` bone relative to its parent. */
  readonly local: Quaternion;
  /** The world rotation of the instrument. */
  readonly rotation: Quaternion;
  /** The posed place of the `instrument` bone. */
  readonly pivot: Vector3;
  /**
   * The move of the `instrument` bone from its bind place, in the axes of its parent: the
   * instrument offset of the pose (design 5.1).
   */
  readonly offset: Vector3;
}

/** The strings of an instrument at their posed place. */
interface StringsPlace {
  /** The point on the strings where the bow plays. */
  readonly contact: Vector3;
  readonly axis: Vector3;
  readonly top: Vector3;
  /** The direction across the strings to the side of the bow tip. */
  readonly across: Vector3;
}

/** The bow at its posed place: the bow bone at the grip, and its world rotation. */
interface BowPlace {
  /** The posed place of the `bow` bone: the grip on the stick. */
  readonly grip: Vector3;
  /** The world rotation of the `bow` bone. */
  readonly rotation: Quaternion;
}

/** The right hand that holds the bow. */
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
 * Places the instrument: the violin and the viola go down in the rest pose. While the player
 * plays, the instrument has the play shift and the play turn of its hold. A weight between 0 and 1
 * mixes the two places. In the lift and the lowering of a violin or a viola, the left paw carries
 * the instrument in place of this mix ({@link carryLift}).
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the torso.
 * @param weight The weight of the playing pose.
 * @param out The place to write.
 * @returns `out`, with the place of the instrument.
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
 * Writes the instrument offset of a place from its pivot: the move of the `instrument` bone from
 * its bind place, in the axes of its parent.
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the torso.
 * @param out The place. The function writes its offset.
 * @returns `out`.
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

/**
 * Gives the place of the left fingers on the target `fingerboard` at a weight of the playing pose
 * (design 5.2): the place of the rest at the rest, the place of the note at the play, and a mix
 * between them.
 *
 * @param hold The hold of the instrument.
 * @param note The place of the note.
 * @param weight The eased weight of the playing pose: 0 is the rest pose.
 * @returns The place, from 0 at the nut to 1 at the end of the fingerboard.
 */
function stopAt(hold: BowedHold, note: number, weight: number): number {
  return hold.restPlace + (note - hold.restPlace) * weight;
}

/**
 * Makes an instrument place with no turn at the origin.
 *
 * @returns The place.
 */
function createPlace(): InstrumentPlace {
  return {
    local: new Quaternion(),
    rotation: new Quaternion(),
    pivot: new Vector3(),
    offset: new Vector3(),
  };
}

/**
 * Moves a bind point of the instrument to its posed place.
 *
 * @param rig The points of the player.
 * @param place The place of the instrument.
 * @param point The bind point. The function moves it in place.
 * @returns `point`, at its posed place.
 */
function onInstrument(rig: RigPoints, place: InstrumentPlace, point: Vector3): Vector3 {
  return point.sub(pivotBind.fromArray(rig.pivot)).applyQuaternion(place.rotation).add(place.pivot);
}

/**
 * Gives the strings at the place of the instrument.
 *
 * @param rig The points of the player.
 * @param place The place of the instrument.
 * @param out The strings to write.
 * @returns `out`, with the strings.
 */
export function stringsAt(rig: RigPoints, place: InstrumentPlace, out: StringsPlace): StringsPlace {
  onInstrument(rig, place, out.contact.fromArray(rig.contact));
  out.axis.fromArray(rig.axis).applyQuaternion(place.rotation);
  out.top.fromArray(rig.top).applyQuaternion(place.rotation);
  out.across.fromArray(rig.across).applyQuaternion(place.rotation);
  return out;
}

/**
 * Gives the forward turn of the right shoulder bone, so that the bow arm reaches the strings. In
 * the lift and the lowering, the turn fades with the weight of the playing pose. The lift of a round body (`RigPoints.shoulderLift`) adds
 * to it in each pose.
 *
 * @param rig The points of the player.
 * @param weight The weight of the playing pose.
 * @param out The quaternion to write.
 * @returns `out`, with the local rotation of the `shoulderR` bone.
 */
export function shoulderTurn(rig: RigPoints, weight: number, out: Quaternion): Quaternion {
  return liftShoulder(
    out.setFromAxisAngle(Y_AXIS, rig.hold.reach * Math.min(1, weight)),
    rig.shoulderLift[1],
    'R',
  );
}

/**
 * Gives the forward turn of the left shoulder bone, so that the left arm reaches the fingerboard
 * (`BowedHold.reachL`). A violin or a viola on the lap in the rest pose turns it with the weight
 * of the playing pose, as a player brings the left shoulder forward under the instrument
 * (`docs/reference/string-technique.md`, section 1.10). A floor instrument keeps the turn in the
 * rest pose, because the left hand holds it at its playing place in the rest. The lift of a round
 * body (`RigPoints.shoulderLift`) adds to it in each pose.
 *
 * @param rig The points of the player.
 * @param weight The weight of the playing pose.
 * @param out The quaternion to write.
 * @returns `out`, with the local rotation of the `shoulderL` bone.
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
 * Places the bow so that its hair lies on a string, with a place of the hair on the contact
 * point. The string turns the bow around the strings, and the slant turns it in the plane of the
 * strings. The bow then turns around its hair by `BowedHold.bowTilt`, so that the stick leans
 * toward the fingerboard and the hair stays on the contact point
 * (`docs/reference/string-technique.md`, section 2.1). The function also gives the bow that the
 * right hand holds: the bow with no tilt, at the grip of the tilted bow. The fingers turn the
 * stick around its line by the tilt (`BowedHold.bowTilt`), so the hand keeps the turn of the bow
 * with no tilt, and the skin of the bow arm does not take the turn of the tilt.
 *
 * @param rig The points of the player.
 * @param strings The strings at their posed place.
 * @param string The string, from 0 (the lowest) to 3.
 * @param bow The place of the contact point on the hair, in meters from the frog end.
 * @param lift The distance of the hair above the strings.
 * @param out The bow to write, with its tilt.
 * @param held The bow of the hand to write: the rotation with no tilt, at the grip of `out`.
 * @returns The turn of the bow in the hand around the stick (`BowedRig.stick`), in radians.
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
 * Places the bow on a string with a tilt around its hair ({@link heldBowAt}).
 *
 * @param rig The points of the player.
 * @param strings The strings at their posed place.
 * @param string The string, from 0 (the lowest) to 3.
 * @param bow The place of the contact point on the hair, in meters from the frog end.
 * @param lift The distance of the hair above the strings.
 * @param tilt The tilt of the stick toward the fingerboard, in radians.
 * @param out The bow to write.
 * @returns The signed turn of the tilt around the hair: the turn of the bow around the stick
 *   from the bow with no tilt, in radians.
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
 * Gives the roll of the right hand around the stick that turns the back of the hand to a point,
 * such as the elbow. The roll stays within its range, and it fades to 0 near the far side of the
 * stick (`BowedHold.farSideR`), where it changes from one end of the range to the other end. An
 * aim near the line of the stick has less roll. Thus the roll changes with no jump when the aim
 * moves.
 *
 * @param rig The points of the player.
 * @param bow The bow at its posed place.
 * @param aim The point, in the model axes.
 * @returns The roll from the hold of the bind pose, in radians.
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
 * Places the right hand around a bow. The stick lies in the fingers (design 4.6), so the hand can
 * roll around the stick and keep its grip.
 *
 * @param rig The points of the player.
 * @param bow The bow at its posed place.
 * @param angle The roll of the hand around the stick from the hold of the bind pose, in radians.
 * @param out The hand to write.
 * @returns `out`, with the wrist and the rotation of the hand.
 */
export function gripHand(rig: RigPoints, bow: BowPlace, angle: number, out: BowHand): BowHand {
  stick.fromArray(rig.stick).applyQuaternion(bow.rotation);
  out.rotation.multiplyQuaternions(roll.setFromAxisAngle(stick, angle), bow.rotation);
  out.wrist.copy(bow.grip).sub(gripOffset.fromArray(rig.grip).applyQuaternion(out.rotation));
  return out;
}

/** The number of steps in which the right hand turns on the stick ({@link turnOnStick}). */
const STICK_PASSES = 3;

const stickGrip = new Vector3();
const stickStart = new Quaternion();
const stickTurn = new Quaternion();
const stickInverse = new Quaternion();
const stickFore = new Vector3();
const stickArm = createArmPose();

/**
 * Turns the right hand in the plane of its palm around the grip on the stick
 * (`BowedHold.stickTurnR`), so that the solved forearm keeps one angle in the plane of the palm,
 * with a turn of at most `most` to each side. The retarget turns the paw toward the forearm in
 * that plane (`PAW_TURN` of `models/body-rig.ts`), so the paw then keeps one turn on the hand,
 * and the stick keeps its place in the paw. Each step solves the arm and turns the hand by the
 * angle that is left. The move of the wrist moves the forearm a little, so three steps leave less
 * than 0.3° (design 5.3).
 *
 * @param rig The points of the player.
 * @param keep The angle of the forearm in the plane of the palm, and the largest turn.
 * @param shoulder The posed right shoulder joint.
 * @param parent The world rotation of the shoulder bone.
 * @param pole The direction of the right elbow, in the model axes.
 * @param hand The right hand on the bow. The function turns it in place.
 * @returns The turn of the hand around the normal of its palm, in radians.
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

/** The left hand that presses the strings. */
interface StopHand {
  readonly wrist: Vector3;
  /** The world rotation of the `handL` bone. */
  readonly rotation: Quaternion;
}

/** The finger of the left hand on the strings: its reach and its string. */
interface StopFinger {
  /** The reach of the finger from the middle of the hand frame, from -1 to 1. */
  readonly reach: number;
  /** The string under the finger, from 0 to 3. 1.5 is the middle of the strings. */
  readonly stopString: number;
}

/** The finger in the middle of the hand frame and of the strings: no turn and no roll. */
export const MIDDLE_FINGER: StopFinger = { reach: 0, stopString: 1.5 };

/** The grip of the left paw on the neck ({@link stopHandAt}). */
interface StopGrip {
  /** The curl of the finger block, in radians. */
  curl: number;
  /** The further tilt of the hand over the neck, in radians ({@link leftTilt}). */
  tilt: number;
  /**
   * The turn of the paw that the viewer sees in the plane of its palm, in radians (`pawTurnL` of
   * `AnimalPose`): a positive turn points the paw toward the scroll.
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
 * Gives the curl of the left finger block that lays its pads on the strings (design 5.3): 90°
 * minus the tilt of the hand over the neck, plus the dip of the hold (`BowedHold.dipL`). In a
 * high position, the dip changes to `BowedHold.highDipL`.
 *
 * @param hold The hold of the instrument.
 * @param tilt The further tilt of the hand over the neck, in radians ({@link leftTilt}).
 * @param high The share of the high position, from 0 to 1 ({@link highShare}).
 * @returns The curl, in radians.
 */
export function stopCurl(hold: BowedHold, tilt: number, high: number): number {
  const dip = hold.dipL + ((hold.highDipL ?? hold.dipL) - hold.dipL) * high;
  return Math.PI / 2 - hold.tiltL - tilt + dip;
}

/**
 * Places the left hand on the neck at a place on the fingerboard, as the hand of a player holds
 * it (`docs/reference/string-technique.md`, section 1.9): the palm stands beside the neck on the
 * side of the high strings and does not touch it, and the finger block curls over the fingerboard
 * and lies with its pads on the strings. The hand points up from the strings, tilted over the
 * neck by `BowedHold.tiltL` and the further tilt of a high position, and the palm faces the neck.
 *
 * The contact with the strings lies on the pads of the block, at the distance from the knuckles
 * that puts the pads of the palm on the edge of the fingerboard, within `BOWED_HANDS.padSpan` of
 * the block. The gap of the grip then moves the palm that far off the edge. The pads of each paw lie off its bones by
 * `BowedRig.padsL`. The paw that the viewer sees turns in the plane of its palm by the turn of
 * the grip (`pawTurnL` of `AnimalPose`). The wrist takes the place that keeps the contact of that
 * paw on the strings, so the paw turns around its contact, and not around its wrist.
 *
 * The hand turns around the normal of the strings toward the finger of the note, by
 * `BOWED_HANDS.reachTurn` at a reach of 1, and it rolls around the neck to the string of the
 * finger, by `BOWED_HANDS.rollL` for each string from the middle of the strings.
 *
 * @param rig The points of the player.
 * @param place The place of the instrument.
 * @param strings The strings at their posed place.
 * @param stop The place on the target `fingerboard`: 0 at the nut, 1 at the end.
 * @param grip The curl, the tilt, the turn, and the gap of the grip.
 * @param finger The reach and the string of the finger. {@link MIDDLE_FINGER} gives no turn.
 * @param out The hand to write.
 * @returns `out`, with the wrist and the rotation of the hand of the player, before the turn of
 *   the paw in the plane of its palm.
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
 * Places the left paw in its rest grip on the neck of a violin or a viola (design 5.2): the
 * playing grip of the middle finger in the first position, at the rest place
 * (`BowedHold.restPlace`), with the fingers closed around the neck by `BowedHold.restCurlL`, the
 * palm off the fingerboard by `BowedRig.restGapL`, turned around the normal of the top plate
 * through the middle of the neck by `BowedHold.restYawL`, and rolled around the neck by
 * `BowedHold.restRollL`. The paw that the viewer sees turns around its contact with the strings in
 * the plane of its palm by `BowedHold.restPawTurnL` (`carryLift()`, design 4.4). Thus the paw
 * holds the neck from the side of the high strings, near the grip of the play, or from the side
 * to which the roll moves it.
 *
 * @param rig The points of the player.
 * @param place The place of the instrument.
 * @param strings The strings at their posed place.
 * @param out The hand of the player to write.
 * @param at The place of the grip on the target `fingerboard`: 0 at the nut, 1 at the end.
 * @returns `out`, with the wrist and the rotation of the hand.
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

/**
 * Turns a hand on the neck around the normal of the top plate, through the middle of the neck at
 * a place on the fingerboard (`BowedHold.restYawL`).
 *
 * @param rig The points of the player.
 * @param place The place of the instrument.
 * @param strings The strings at their posed place.
 * @param at The place on the target `fingerboard`: 0 at the nut, 1 at the end.
 * @param yaw The turn, in radians.
 * @param out The hand. The function turns it in place.
 * @returns `out`.
 */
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

/**
 * Rolls a hand around the neck, around the axis of the strings through the middle of the neck at
 * a place on the fingerboard (`BowedHold.restRollL`). A positive roll moves the paw to the high
 * strings, as the roll of a finger on a higher string in {@link stopHandAt}.
 *
 * @param rig The points of the player.
 * @param place The place of the instrument.
 * @param strings The strings at their posed place.
 * @param at The place on the target `fingerboard`: 0 at the nut, 1 at the end.
 * @param angle The roll, in radians.
 * @param out The hand. The function turns it in place.
 * @returns `out`.
 */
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
 * Turns a hand around an axis through the middle of the neck at a place on the fingerboard.
 *
 * @param rig The points of the player.
 * @param place The place of the instrument.
 * @param strings The strings at their posed place.
 * @param at The place on the target `fingerboard`: 0 at the nut, 1 at the end.
 * @param axis The axis of the turn. It need not be a unit vector.
 * @param angle The turn, in radians.
 * @param out The hand. The function turns it in place.
 * @returns `out`.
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
 * Moves the contact point of the bow along the strings to the sounding point of the loudness
 * (design 5.3): from `BowedHold.soundingPoint[0]` of the string length from the bridge in piano to
 * `BowedHold.soundingPoint[1]` in forte. A louder note plays nearer to the bridge
 * (`docs/reference/string-technique.md`, section 2.4).
 *
 * @param rig The points of the player.
 * @param loudness The loudness that the sounding point follows, from 0 to 1.
 * @param strings The strings at their posed place. The function moves the contact point in place.
 * @returns `strings`.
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
 * Gives the direction of the right elbow in a fast run across two strings (design 5.3,
 * `docs/reference/string-technique.md`, section 2.3): the direction to the elbow of the bow on the
 * string of the arm (`BowState.crossMean`), the mean string of the run. With this direction, the
 * elbow stays as near to that elbow as the place of the wrist lets it, so the upper arm moves less
 * in a crossing, and the forearm and the wrist make the rest.
 *
 * @param rig The points of the player.
 * @param strings The strings at their posed place.
 * @param state The bow state.
 * @param shoulder The posed shoulder joint and the rotation of the `shoulder` bone.
 * @param hold The direction of the elbow of the hold, in the model axes.
 * @param out The direction to write, in the model axes. It must not be `hold`.
 * @returns `out`.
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

/** The places that the bow pose writes. */
interface BowPlaces {
  /** The instrument. */
  readonly place: InstrumentPlace;
  /** The strings of the instrument. */
  readonly strings: StringsPlace;
  /** The bow on the strings. */
  readonly bow: BowPlace;
  /** The right hand that holds the bow. */
  readonly hand: BowHand;
}

/**
 * Makes the places that the bow pose writes.
 *
 * @returns The place of the instrument, the strings, the bow, and the bow hand.
 */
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
 * The share of the move next to the play over which the bow rises to {@link MOVE_LIFT}, as one
 * less the weight of the playing pose, with an eased start (design 5.2).
 */
const MOVE_LIFT_SPAN = 0.1;

/**
 * The order of the arms in the move of a carried violin or viola (design 5.2). The instrument arm
 * takes the weight of the playing pose up to `leadUntil`, and the bow arm takes it from `bowFrom`,
 * each with a smoothstep. Thus in a lift the instrument comes up first and the bow follows, as a
 * real violinist brings the bow only to an instrument under the jaw. A lowering takes the reverse
 * order: the bow goes to the thigh first, then the instrument goes to the lap.
 */
const CARRY_STAGGER = {
  /** The weight of the playing pose at which the instrument arm arrives. */
  leadUntil: 0.7,
  /** The weight of the playing pose at which the bow arm starts. */
  bowFrom: 0.3,
} as const;

/**
 * Tells if the left paw carries the instrument from the lap in the lift and the lowering: the
 * violin and the viola ({@link carryLift}).
 *
 * @param hold The hold of the player.
 * @returns True for a carried instrument.
 */
function carriedFromLap(hold: BowedHold): boolean {
  return hold.restPawTurnL !== null && hold.rest !== null;
}

/**
 * Gives the weight of the instrument arm in a move (design 5.2). A carried violin or viola leads
 * the bow ({@link CARRY_STAGGER}), and a head that holds it takes the same weight. Another
 * instrument keeps the weight of the playing pose.
 *
 * @param hold The hold of the player.
 * @param weight The eased weight of the arms in the playing pose, in [0, 1].
 * @returns The weight of the instrument arm, in [0, 1], with the same ends.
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
 * Moves the rest bow of a hold with a via ({@link BowedRig}) for the lift and the lowering (design
 * 5.2): the pose mixes the moved rest bow and the playing bow by the weight of the playing pose.
 * The rest bow turns toward the via, all the way at the weight 0.5, so that the tip of an upright
 * bow turns through the side of the via and not through the head. The grip moves by
 * `4 × weight` times the reach of the via, so that the mixed grip moves by the reach at the weight
 * 0.5, and by 0 at the rest and at the play.
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the torso.
 * @param weight The eased weight of the playing pose: 0 is the rest pose.
 * @param bow The rest bow, in the posed axes. The function changes it in place.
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

/**
 * Turns a quaternion to the short turn: the quaternion with w ≥ 0.
 *
 * @param q The quaternion. The function changes it in place.
 * @returns `q`.
 */
function shortTurn(q: Quaternion): Quaternion {
  return q.w < 0 ? q.set(-q.x, -q.y, -q.z, -q.w) : q;
}

/**
 * Writes {@link toPlay}: the turn that moves the instrument from its posed place in a lift or a
 * lowering to its place in the playing pose, in the model axes. The instrument takes the short
 * turn from the rest to the play, so the short turn gives the turn.
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the torso.
 * @param place The posed place of the instrument.
 */
function turnToPlay(rig: RigPoints, frames: TorsoFrames, place: InstrumentPlace): void {
  const parent = rig.parent === BONES.chest ? frames.chest : frames.root;
  placeInverse.copy(place.rotation).invert();
  toPlay.copy(parent.rotation).multiply(playTurn.fromArray(rig.hold.playTurn));
  shortTurn(toPlay.multiply(placeInverse));
}

/**
 * Mixes the rest bow and the playing bow, or the hands on them, by the weight of the playing pose
 * (design 5.2). The bow on the strings of the moving instrument turns with it, and it comes near
 * 180° from the rest bow in the middle of the move. There, the short path of {@link mixRotation}
 * can jump to the other side and turn the bow paw by about 170° in one frame. So the side of the
 * path comes from the playing bow at its place in the playing pose ({@link toPlay}), which stays
 * far from 180°: the path is the same up to that point, and it keeps its side after it. At the
 * rest and at the play, the mix is the same.
 *
 * @param from The rest bow or hand, moved by {@link liftVia}.
 * @param play The playing bow or hand on the posed instrument.
 * @param weight The eased weight of the playing pose: 0 is the rest pose.
 * @param out The quaternion to write. It can be `from` or `play`.
 * @returns `out`.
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

/** The playing bow at its place in the playing pose, for {@link liftMix}. */
const playBow = new Quaternion();

/** The inverse of the turn of the posed instrument, for {@link turnToPlay}. */
const placeInverse = new Quaternion();

/** The finger of the left hand that the pose writes before each use. */
const finger = { reach: 0, stopString: 1.5 } satisfies StopFinger;
const playGrip: StopGrip = { curl: 0, tilt: 0, turn: 0, gap: 0 };

/**
 * The places of the hand frame of the violin in the fourth and in the sixth positions, on the
 * target `fingerboard`. Between them, the left elbow turns by `BowedHold.highElbow`: on the
 * violin and the viola, the hand goes over the shoulder of the instrument, and the elbow swings a
 * little toward the body (`docs/reference/string-technique.md`, section 1.5).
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

/**
 * Gives the further tilt of the left hand over the neck while the player plays (design 5.3): 0
 * up to the second position, `BowedHold.highTilt` from the fifth position, and a smooth change
 * between them ({@link HIGH_HAND}). The wrist comes up beside the shoulder of the instrument,
 * and the finger block keeps its place on the strings.
 *
 * @param hold The hold of the instrument.
 * @param fingerboard The place of the hand frame on the target `fingerboard`: 0 at the nut, 1 at
 *   the end.
 * @returns The tilt, in radians.
 */
function leftTilt(hold: BowedHold, fingerboard: number): number {
  return hold.highTilt * highShare(fingerboard);
}

/**
 * Gives the share of the high position of the left hand (design 5.3): 0 up to the second
 * position, 1 from the fifth position, and a smooth change between them ({@link HIGH_HAND}).
 *
 * @param fingerboard The place of the hand frame on the target `fingerboard`: 0 at the nut, 1 at
 *   the end.
 * @returns The share, from 0 to 1.
 */
function highShare(fingerboard: number): number {
  const [from, to] = HIGH_HAND;
  return smoothstep((fingerboard - from) / (to - from));
}

const turnAxis = new Vector3();
const elbowToward = new Vector3();

/**
 * Gives the direction of the left elbow while the player plays (design 5.3): the direction of
 * the hold, turned toward `BowedHold.elbowToward` by `BowedHold.elbowPerString` for each string
 * of the finger below the highest string, and by `BowedHold.highElbow` from the fourth position
 * to the sixth position. The violin and the viola bring the elbow toward the body for the low
 * strings, and the cello and the contrabass raise it (`docs/reference/string-technique.md`,
 * section 1.8).
 *
 * @param hold The hold of the instrument.
 * @param state The bow state: the string of the finger and the place of the hand.
 * @param out The direction to write, in the axes of the chest.
 * @returns `out`.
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

/** The left elbow in the middle of the move, for {@link leftPole}. */
const liftPole = new Vector3();

/**
 * Gives the direction of the left elbow at a weight of the playing pose (design 5.2): the rest
 * pole at the rest, the playing pole at the play, and a mix between them. With a pole of the
 * middle of the move (`BowedHold.liftPoleL`), the elbow turns from the rest pole to it, then to
 * the playing pole.
 *
 * @param rig The points of the player.
 * @param weight The eased weight of the playing pose: 0 is the rest pose.
 * @param play The playing pole, in the axes of the chest. The function writes the result into it.
 * @returns `play`, with the pole in the axes of the chest.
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

/** The grip of the left paw on an instrument: the paw in the axes of the instrument. */
interface PawGrip {
  /** The turn of the paw that the viewer sees, from the turn of the instrument. */
  readonly turn: Quaternion;
  /** The wrist from the pivot of the instrument, in the axes of the instrument. */
  readonly wrist: Vector3;
}

/**
 * Makes a grip with no turn at the pivot.
 *
 * @returns The grip.
 */
function createGrip(): PawGrip {
  return { turn: new Quaternion(), wrist: new Vector3() };
}

const toInstrument = new Quaternion();

/**
 * Gives the grip of a paw on an instrument: the paw in the axes of the instrument.
 *
 * @param place The place of the instrument.
 * @param wrist The wrist of the paw.
 * @param seen The world rotation of the paw that the viewer sees ({@link turnedPaw}).
 * @param out The grip to write.
 * @returns `out`.
 */
function gripOf(place: InstrumentPlace, wrist: Vector3, seen: Quaternion, out: PawGrip): PawGrip {
  toInstrument.copy(place.rotation).invert();
  out.turn.multiplyQuaternions(toInstrument, seen);
  out.wrist.copy(wrist).sub(place.pivot).applyQuaternion(toInstrument);
  return out;
}

/** The scratch objects of {@link carryLift}. */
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
 * Gives the frame of the left arm from its joints: the turn that moves the forearm and the elbow
 * axis of the bind pose to the posed forearm and the posed elbow axis (`upper × forearm`). The
 * twist of the paw in this frame is the twist that the body retarget gives the forearm (design
 * 4.4), and it does not depend on the path of the arm. The bind arm hangs, so its elbow axis is
 * +x, normal to the forearm.
 *
 * @param rig The points of the player.
 * @param shoulder The posed shoulder joint.
 * @param elbow The posed elbow joint.
 * @param wrist The posed wrist joint.
 * @param out The quaternion to write.
 * @returns `out`.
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
 * Gives the turn of the left paw in the frame of its arm ({@link armFrame}), with the arm solved to
 * the wrist of the paw. It leaves the solved arm in the module value `carryArm`.
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the torso.
 * @param weight The weight of the playing pose, for the turn of the left shoulder bone.
 * @param poleIn The direction of the left elbow, in the axes of the chest.
 * @param hand The paw.
 * @param out The quaternion to write.
 * @returns `out`.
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
 * Gives the left paw that the viewer sees: the hand of the player turned in the plane of its palm,
 * as the body retarget turns it (design 4.4). The instrument hangs from this paw.
 *
 * @param hand The world rotation of the hand of the player.
 * @param angle The turn of the paw in the plane of its palm, in radians.
 * @param out The quaternion to write.
 * @returns `out`.
 */
function turnedPaw(hand: Quaternion, angle: number, out: Quaternion): Quaternion {
  return out.copy(hand).multiply(pawTurn.setFromAxisAngle(X_AXIS, angle));
}

const seenGrip = new Quaternion();
const seenMix = new Quaternion();

/**
 * Lets the left paw of a violin or a viola hold the neck at rest in the playing grip
 * ({@link restHandAt}) and carry the instrument from the lap to the jaw and back (design 5.2), as
 * a player lifts the instrument by its neck. The paw leads, and the instrument hangs from the paw
 * that the viewer sees ({@link turnedPaw}): it turns with the paw, in the same direction, as one
 * rigid object in a hand. At rest, the paw takes its own turn in the plane of its palm
 * (`BowedHold.restPawTurnL`), and at the play the turn of the hold (`BowedHold.turnL`). In the
 * move, the paw takes the turn of the play plus the rest difference times `(1 - weight)²`: with
 * the difference times `1 - weight`, the claws of the cat go 2.4 cm into the viola in a lowering.
 * Each value of the grip (the place on the neck, the curl, the tilt, the turn, the gap, the turn
 * around the top plate, and the roll around the neck) goes from the rest grip to the playing grip
 * of the note, so that the
 * neck stays between the palm and the finger block on the way ({@link stopHandAt}). The wrist
 * moves on a
 * line from its rest place to its playing place, plus `4 × weight × (1 - weight)` times
 * `BowedHold.liftReach`. The twist of the paw on its forearm goes from the rest to the play with a
 * supination ({@link mixTwist}), as a real forearm turns. The bind of the left paw of these bodies
 * is supinated (design 4.4), so the twist of the body paw stays on one side of 180° on the way.
 *
 * With a via (`BowedHold.carryVia`), the instrument leads: it turns on a curve near the via
 * ({@link viaTurn}), and the paw follows it by the mixed grip. The arm keeps its path, and the turn
 * of the paw in the plane of its palm goes on a line from the rest turn to the playing turn.
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the torso.
 * @param state The bow state.
 * @param weight The eased weight of the playing pose: 0 is the rest pose.
 * @param note The place of the hand frame on the fingerboard at the play.
 * @param elbow The left elbow at this weight, in the axes of the chest.
 * @param place The place of the instrument to write.
 * @param out The left hand to write.
 * @returns The turn of the left paw in the plane of its palm (`pawTurnL` of `AnimalPose`), or
 *   `null` for an instrument that the paw does not carry and at the play, where the paw takes the
 *   turn of the hold.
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

  // The rest: the instrument on the lap, and the paw in the playing grip with its own turn.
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

  // The play: the instrument under the jaw, and the paw in the playing grip of the note.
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

  // The paw at this weight: the wrist on its path, and the twist and the turn mixed.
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

  // The instrument hangs from the paw that the viewer sees by this grip. With a via, the
  // instrument leads, and the paw follows it.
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
 * Gives the turn of a carried violin or viola with a via (`BowedHold.carryVia`, design 5.2): a
 * quadratic curve of turns from the rest turn to the playing turn ({@link liftRest},
 * {@link liftPlay}), whose middle at the weight 0.5 is near the via. The control turn of the
 * curve is `2 × via - (rest + play) / 2`, so the instrument turns on a smooth path with no stop at
 * the via.
 *
 * @param rig The points of the player.
 * @param carryVia The via of the rig (`RigPoints.carryVia`).
 * @param frames The posed frames of the torso.
 * @param weight The eased weight of the playing pose: 0 is the rest pose.
 * @param out The world rotation of the instrument to write.
 * @returns `out`.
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

/**
 * Copies the place of an instrument.
 *
 * @param from The place to copy.
 * @param out The place to write.
 */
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
 * Gives the angle of the twist of a turn around an axis: the twist part of the swing and twist
 * split, with the turn as the swing after the twist.
 *
 * @param q The turn.
 * @param axis The unit axis.
 * @returns The angle, from -π to π.
 */
function twistOf(q: Quaternion, axis: Vector3): number {
  const angle = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w);
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * Gives the twist of the left paw on its forearm from the bind of the body, for the arm in
 * the module values `carryShoulder` and `carryArm` (`bodyPawTwist()` of `models/body-rig.ts`).
 *
 * @param rig The points of the player.
 * @param hand The world rotation of the hand of the player.
 * @param palmTurn The turn of the paw in the plane of its palm, in radians.
 * @returns The twist, from -π to π.
 */
function bodyTwist(rig: RigPoints, hand: Quaternion, palmTurn: number): number {
  const { position } = carryShoulder;
  return bodyPawTwist(rig.pawBindL, position, carryArm.elbow, carryArm.wrist, hand, palmTurn);
}

/**
 * Mixes two turns of the left paw in the frame of its arm ({@link armFrame}, design 5.2): the
 * twist around the forearm goes on a straight line from its first angle to its second angle, and
 * the rest of the turn, the bend of the wrist, mixes on its own. The twist takes the way on which
 * the twist of the body paw from its bind stays between -π and π (`body`), so that the twist
 * bone of the forearm does not turn over in the move. On a supinated bind paw, this way is a
 * supination, as a real forearm turns from the rest grip to the playing grip of a violin. On a
 * pronated bind paw, the playing grip lies past π in the supination, so the paw turns the other way,
 * through the direction of no paw twist. A mix of the whole turns can bend the wrist far past both
 * ends in the middle.
 *
 * @param rig The points of the player.
 * @param from The turn at the weight 0.
 * @param to The turn at the weight 1.
 * @param body The change of the twist of the body paw from the rest to the play, from -2π to
 *   2π, with both ends between -π and π.
 * @param weight The weight.
 * @param out The quaternion to write. It must not be `from` or `to`.
 * @returns `out`.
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

/**
 * Gives the curl of the left fingers at rest: the curl of the rest grip of a violin or a viola
 * ({@link restHandAt}), and the curl of the play for an instrument that stays at its place
 * ({@link stopCurl}).
 *
 * @param hold The hold of the instrument.
 * @returns The curl, in radians.
 */
function restCurlOf(hold: BowedHold): number {
  return hold.restPawTurnL === null ? stopCurl(hold, 0, 0) : hold.restCurlL;
}

/** The bow arm of one hold: the bow on the strings, or pizzicato ({@link holdArm}). */
interface HoldArm {
  /** The wrist, in the model axes. */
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

/**
 * Makes a bow arm with no pose.
 *
 * @returns The arm.
 */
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
 * Turns from one rotation to another at an even speed, on the side of {@link mixRotationNear}:
 * the side on which the middle stays nearer a reference rotation. On the long side, a normalized
 * linear mix turns fastest in the middle: the contrabass paw turned at 2,300°/s there.
 *
 * @param a The rotation at the weight 0.
 * @param b The rotation at the weight 1.
 * @param t The weight.
 * @param near The reference rotation.
 * @param out The quaternion to write. It must not be `a` or `b`.
 * @returns `out`, a unit quaternion.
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
 * Moves the right wrist target toward the shoulder past `arm.reach` with a smooth limit in the
 * lift and the lowering ({@link ARM_REACH}): the distance comes nearer the full length of the
 * arm, and never reaches it. A target out of reach straightened the arm, and the elbow stopped
 * from 1,000°/s in one step, as the rest bow of the rabbit moved on its path in the lift. A target
 * in `arm.reach` does not move, and the limit fades out from {@link SOFT_REACH_UNTIL} to the play.
 *
 * @param arm The arm.
 * @param shoulder The posed shoulder joint.
 * @param weight The eased weight of the playing pose: 0 is the rest pose.
 * @param wrist The wrist target. The function moves it in place.
 * @returns `wrist`.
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
 * Mixes the wrists of the bow hold and of the pizzicato hold ({@link bowArm}, {@link pluckArm})
 * in a change: the bend of the elbow mixes on a straight line, and the direction from the shoulder
 * to the wrist turns between the two directions. Each hold gives the wrist that the arm reaches.
 * The plucking palm of the red fox lies out of the reach of its arm: with a straight line between
 * the two wrists, the upper arm turned at 5,000°/s near the end of a change, and with a straight
 * line between the reached wrists, it stopped from 1,000°/s at the end.
 *
 * @param arm The arm.
 * @param shoulder The posed shoulder joint.
 * @param share The share of pizzicato.
 * @param out The wrist to write.
 * @returns `out`.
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
 * Places the right hand on a bow that plays on the strings, as the steady hold of
 * {@link holdArm}: the hand rolls so that its back points to the elbow, {@link ROLL_PASSES}
 * times, and then it turns on the stick (`BowedHold.stickTurnR`). The search for the reached part
 * of the bow hair uses it (`bowRangeOf()` of `pose/bowed-rig.ts`), so that it tests the wrist of
 * the pose.
 *
 * @param rig The points of the player.
 * @param bow The bow of the hand on the strings ({@link heldBowAt}).
 * @param shoulder The posed right shoulder joint and the rotation of the `shoulder` bone.
 * @param elbowPole The direction of the right elbow, in the model axes.
 * @param out The hand to write.
 * @returns `out`, with the wrist and the rotation of the hand.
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
 * Gives the roll of the right hand around the rest bow in the rest pose, toward the elbow of the
 * rest arm, as {@link holdArm} gives it at the weight 0: the shoulder bone with no forward turn,
 * the rest pole, and {@link ROLL_PASSES} passes. In a move, the roll of the hand mixes from this
 * roll to the roll of the play (design 5.2). Reason: the roll toward the elbow of the moving arm
 * is far from steady where the stick points near the elbow, and the rest bow of the red fox
 * points up to the elbow. It turned the bow paw by 180° in the first fifth of each lift, at up to
 * 2,000°/s.
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the root and of the chest.
 * @param bow The rest bow with no move of the via, in the posed axes.
 * @returns The roll, in radians.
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
 * (`pizzicato` 1). The caller places the playing bow (`places.bow`), the rest bow, the plucking
 * bow, the plucking palm, and the pole of the hold without pizzicato (`basePole`) first.
 *
 * First the hand keeps the hold of the bind pose, and the elbow the direction of the hold. Then
 * the hand rolls so that its back points to the elbow, three times. Each hold of the bow has its
 * own roll. In the lift and the lowering, the roll of the hand stays near the mix of the rolls of
 * the rest and of the play. The plucking palm is above the strings: the grip of the plucking bow
 * follows the palm. Last, the hand turns on the stick, so that the paw keeps its place on the
 * stick.
 *
 * The function takes the parts of the pose as separate arguments, so that a frame and the call
 * for the steady hold make no object of them.
 *
 * @param rig The rig of the player.
 * @param chest The posed frame of the chest.
 * @param shoulder The posed `shoulder` bone of the bow arm.
 * @param strings The strings at their place.
 * @param state The state of the bow.
 * @param weight The eased weight of the playing pose.
 * @param restRoll The roll of the hand around the rest bow in the rest pose, in radians
 *   ({@link restRollOf}).
 * @param pizzicato 0 for the bow on the strings, 1 for pizzicato.
 * @param out The arm to write.
 * @returns `out`.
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
  // The elbow turns to the direction of pizzicato.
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
      // The bow plays: the hand holds it with its own roll.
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
        // In pizzicato, the hand is the plucking hand.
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

/** The task of each arm of {@link poseBowed}, which the function writes before each solve. */
const armTask = createArmTask();

/**
 * Writes the arms and the instrument of a bowed string player (design 5.3, 4.7). The bow plays
 * on the strings at the place of the bow state, on the string of the stroke, and lifts in a rest.
 * Pizzicato moves the right hand over the strings near the end of the fingerboard to pluck. The
 * pads of the left finger block press the strings at the middle of the hand frame of the
 * position on the fingerboard, with the palm beside the neck ({@link stopHandAt}), and the hand
 * moves only in a shift and in the vibrato. The block turns toward the finger of the note and
 * rolls to its string, the hand tilts further over the neck in a high position, and the left
 * elbow follows the string. The two-bone IK places each arm. In the rest pose (design 5.2), the
 * violin and the viola stand on the left thigh, and the left fingers keep the strings. The right
 * hand holds the bow on the right thigh.
 *
 * The right elbow points to the directions of the hold, so that the arms stay out of the body.
 * The right hand rolls around the stick so that the back of the hand points to the elbow. A change
 * between the bow and pizzicato mixes the bow hold and the pizzicato hold ({@link holdArm}). The
 * `bow` bone turns back by the roll, so that the hair stays on the strings.
 *
 * The caller writes the lean of the hold into the spine before it calculates the frames.
 *
 * @param rig The points of the player.
 * @param frames The posed frames of the root and of the chest.
 * @param state The bow state at the song time of the note layer.
 * @param weight The eased weight of the playing pose: 0 is the rest pose (5.2, 5.5).
 * @param rotations The rotations of the pose to write.
 * @param offset The instrument offset of the pose to write: the move of the violin and the viola
 *   to the lap.
 * @returns The turn of the left paw in the plane of its palm that the retarget takes in place of
 *   its own turn (`pawTurnL` of `AnimalPose`): the turn of the grip of a carried violin or viola
 *   at rest and in the lift and the lowering ({@link carryLift}), else the turn of the hold
 *   (`BowedHold.turnL`).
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
  // In the move of a carried violin or viola, the instrument arm leads and the bow arm follows. A
  // lowering takes the reverse order (design 5.2).
  const carries = carriedFromLap(rig.hold);
  const weightL = instrumentWeight(rig.hold, weight);
  const weightR = carries
    ? smoothstep((weight - CARRY_STAGGER.bowFrom) / (1 - CARRY_STAGGER.bowFrom))
    : weight;
  instrumentAt(rig, frames, weightL, place);
  // The place of the left hand on the fingerboard: the place of its hand frame at the play, in the
  // part of the fingerboard that the arm reaches, with the vibrato, and the place of the rest.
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
  // The hand holds the bow with no tilt, and the fingers turn the stick by the tilt. In the move
  // of a carried instrument, the bow is off the strings.
  const lift = state.lift + (carries ? MOVE_LIFT * smoothstep((1 - weightR) / MOVE_LIFT_SPAN) : 0);
  const tilt = heldBowAt(rig, strings, state.string, state.bow, lift, tilted, bow);

  // Pizzicato: the right palm above the strings, with the bow tip up.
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

  // The right shoulder turns forward while the player plays.
  const pizzicato = smoothstep(state.pizzicato);
  shoulderTurn(rig, weightR, turn);
  const shoulder = poseShoulder(rig.armR, chest, rig.chestBind, turn, shoulderR);

  // In the rest pose, the hand holds the bow on the right thigh.
  restBow.rotation.fromArray(rig.restBow.rotation).premultiply(frames.root.rotation);
  posePoint(frames.root, ORIGIN, rig.restBow.grip, restBow.grip);
  restBowAt.rotation.copy(restBow.rotation);
  restBowAt.grip.copy(restBow.grip);
  liftVia(rig, frames, weightR, restBow);

  // The right elbow points out to the side in the rest pose. While the player plays, it turns
  // from the direction of the frog to the direction of the tip with the place of the bow.
  // Each mix runs only when it changes the direction, to keep the time of a frame.
  const [bowLow, bowHigh] = rig.bowRange;
  const tipShare = MathUtils.clamp((state.bow - bowLow) / (bowHigh - bowLow), 0, 1);
  restPole.fromArray(rig.hold.poleR);
  if (tipShare > 0) {
    mixDirection(restPole, tipPole.fromArray(rig.hold.poleTipR), tipShare, restPole);
  }
  restPole.applyQuaternion(chest.rotation);
  if (weightR < 1) {
    // Below the full play, the elbow turns from the rest pole to the playing pole (design 5.2).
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

  // The left hand keeps the place of its hand frame on the fingerboard, in the part of the
  // fingerboard that the arm reaches, and moves with the vibrato. It turns toward the finger of
  // the note and rolls to its string, and in a high position it tilts further over the neck. In
  // the rest pose, it keeps the place of the rest. The press of a note curls the fingers more, but
  // it does not move the hand.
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
  // The press of a note curls the finger block further onto the strings. A soft note presses
  // less, and the press stops growing at the gesture size `pressGestureMax`.
  const pressSize = Math.min(state.gesture, h.pressGestureMax);
  writeCurl(rig.armL, curlL + h.pressL * state.press * pressSize * weightL, rotations);
  writeCurl(rig.armR, rig.hold.curlR, rotations);
  return carried ? pawTurnL : rig.hold.turnL;
}
