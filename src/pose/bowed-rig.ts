import { MathUtils, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { pawBindOf } from '../models/body-rig.ts';
import type { PawBind } from '../models/body-rig.ts';
import { boneIndex } from '../models/rig.ts';
import type { SpeciesId } from '../models/species.ts';
import { placePoint } from '../models/instruments/hold.ts';
import { FINGERBOARD, VIOLIN } from '../models/instruments/strings.ts';
import type { PlayTarget, PlayTargetKind } from '../models/instruments/types.ts';
import { IDENTITY, toQuat, toVec3 } from '../models/tuples.ts';
import type { Quat, Vec3 } from '../models/tuples.ts';
import {
  BOWED_HANDS,
  MIDDLE_FINGER,
  createBowPlaces,
  gripHand,
  heldBowAt,
  instrumentAt,
  restHandAt,
  rollToward,
  shoulderTurn,
  shoulderTurnL,
  soundingPointAt,
  steadyHand,
  stopCurl,
  stopHandAt,
  stringsAt,
} from './bowed.ts';
import { pawGirth, pawPads, wristGirth } from './girth.ts';
import type { PawPads } from './girth.ts';
import { hangingArm } from './hang.ts';
import type { HangAngles } from './hang.ts';
import type { InstrumentOf } from './family.ts';
import { setFromBasis } from './frames.ts';
import type { TorsoFrames } from './frames.ts';
import { armRig, poseShoulder, solveArm } from './ik.ts';
import { CELLO_PLACE } from '../models/instruments/cello-fit.ts';
import { fitCelloPlace } from './cello-place.ts';
import type { CelloFit } from './cello-place.ts';
import { fitViolinPlace } from './violin-place.ts';
import type { ChinFit } from './violin-place.ts';
import { lapPoint } from './lap.ts';
import { elbowOutTurn, shoulderLift, turnPoleOut } from './round-arms.ts';
import type { LapPlace } from './lap.ts';
import type { ArmRig } from './ik.ts';
import type { BowRange } from './strokes.ts';

/** The bowed strings of design 4.6. */
export type BowedInstrument = InstrumentOf<'bowed'>;

/**
 * The values of the hold of each bowed string (design 4.6, 4.7). The directions are in the model
 * axes of the bind pose: the player faces -z, and its left is -x.
 */
export interface BowedHold {
  /** The bow tip points to this side of the strings, across them. */
  readonly tip: Vec3;
  /** The left fingers tilt over the neck to this side of the strings. */
  readonly fingers: Vec3;
  /**
   * The tilt of the left hand from the normal of the strings to the side of
   * {@link BowedHold.fingers}, in the playing pose and the rest pose. The hand points up from the
   * strings, tilted over the neck, and the palm stands beside the neck, on the other side.
   */
  readonly tiltL: number;
  /**
   * The dip of the left finger block below the plane of the strings toward its tips while the
   * player plays, in radians (`stopCurl()` of `pose/bowed.ts`, design 5.3). The block curls 90°
   * minus the tilt of the hand plus this dip, so 0 lays its pads flat on the strings, and a larger
   * dip presses the tips down. An instrument that stays at its place keeps this curl at rest.
   */
  readonly dipL: number;
  /**
   * The dip of the left finger block in the high positions, in radians, or `null` to keep
   * {@link BowedHold.dipL} in each position. The dip changes smoothly from `dipL` at the second
   * position to this dip at the fifth position, as the tilt of {@link BowedHold.highTilt}
   * (`stopDip()` of `pose/bowed.ts`). A flat finger block puts the forearm lower, so a smaller dip
   * in the high positions keeps the forearm out of the upper bout.
   */
  readonly highDipL: number | null;
  /**
   * The turn of the left paw in the plane of its palm while the player plays, in radians
   * (`pawTurnL` of `AnimalPose`), in place of the turn of the retarget toward the forearm (design
   * 4.4). 0 keeps the knuckles along the neck. A positive turn points the paw toward the scroll,
   * onto the line of a forearm that comes from the side of the bridge. The paw turns around its
   * contact with the strings (`stopHandAt()` of `pose/bowed.ts`). An instrument that stays at its
   * place keeps this turn at rest.
   */
  readonly turnL: number;
  /**
   * The direction to which the left elbow points while the player plays, with the finger on the
   * highest string, below the fourth position.
   */
  readonly poleL: Vec3;
  /**
   * The direction toward which the left elbow turns for the lower strings and the high positions
   * (design 5.3): toward the body on the violin and the viola, and up on the cello and the
   * contrabass (`docs/reference/string-technique.md`, section 1.8).
   */
  readonly elbowToward: Vec3;
  /** The turn of the left elbow toward {@link BowedHold.elbowToward} for each lower string. */
  readonly elbowPerString: number;
  /**
   * The further turn of the left elbow toward {@link BowedHold.elbowToward} from the fourth
   * position to the sixth position (`docs/reference/string-technique.md`, section 1.5).
   */
  readonly highElbow: number;
  /**
   * The further tilt of the left hand over the neck, to the side of {@link BowedHold.fingers},
   * from the second position to the fifth position (`leftTilt()` of `pose/bowed.ts`): the hand
   * goes up and over the shoulder of the instrument, and the wrist comes up beside it
   * (`docs/reference/string-technique.md`, section 1.5). The finger block keeps its place on the
   * strings.
   */
  readonly highTilt: number;
  /** The direction to which the right elbow points while the bow plays at the frog. */
  readonly poleR: Vec3;
  /**
   * The direction to which the right elbow points while the bow plays at the tip. The direction
   * turns from {@link BowedHold.poleR} with the place of the contact point on the bow range.
   */
  readonly poleTipR: Vec3;
  /** The direction to which the right elbow points in pizzicato. */
  readonly polePizzicato: Vec3;
  /**
   * The far side of the stick for the roll of the right hand (`rollToward()` of `pose/bowed.ts`):
   * the angle of the elbow around the stick, from the back of the hand of the bind pose, at which
   * the roll changes from one end of its range to the other end, in radians. Near it, a small
   * move of the elbow turns the hand by about 200°, so no elbow of the hold comes near it. It is
   * π, the side of the stick opposite to the back of the hand, for a hold with no own value.
   */
  readonly farSideR: number;
  /**
   * The bend of the right paw off the line of its forearm while it holds the bow, in the plane of
   * its palm, in radians (`pawBendR` of `AnimalPose`, `poseBodyBones()` of
   * `models/body-rig.ts`): 0 turns the paw onto the line of the forearm, as the retarget does
   * for each paw. The bend counts from the forearm, so the paw keeps its place in the world with
   * each bind of the body (design 4.4).
   */
  readonly pawBendR: number;
  /**
   * The turn of the right hand around the grip on the stick, or `null` for no turn
   * (`turnOnStick()` of `pose/bowed.ts`). The hand turns in the plane of its palm around the
   * grip, so that the forearm keeps the angle `forearm` in that plane, in radians, with a turn of
   * at most `most` radians to each side. The retarget then turns the paw toward the forearm by one
   * angle (`PAW_TURN` of `models/body-rig.ts`), so that the stick keeps its place in the paw.
   * The bow keeps its place on the strings and turns in the paw, as the fingers of a player let
   * the bow turn in the hand over a stroke (design 5.3).
   */
  readonly stickTurnR: { readonly forearm: number; readonly most: number } | null;
  /**
   * The largest distance from each shoulder joint to its wrist in the middle of the lift and of
   * the lowering, as a share of the length of the arm (`keepMoveBend()` of `pose/round-arms.ts`,
   * design 5.2), or `null` for no limit: the bow arm, the left paw that carries a violin or a
   * viola, and the elbow of a run across two strings (`crossPole()` of `pose/bowed.ts`). Short
   * arms whose paths leave the reach take it, so that the elbows stay bent in the move.
   */
  readonly moveReach: number | null;
  /**
   * The curl of the right fingers around the bow stick, in radians (`writeCurl()` of `pose/ik.ts`,
   * design 4.6): `BOWED_HANDS.curlR` for a hold with no own value. A paw with short fingers curls
   * them further, so that the finger tips close over the stick.
   */
  readonly curlR: number;
  /**
   * The move of the instrument while the player plays, in head heights, in the axes of the parent
   * of the `instrument` bone. It makes room for the arms between the instrument and the body.
   */
  readonly playShift: Vec3;
  /**
   * The turn of the instrument around its bone while the player plays, in the axes of the parent
   * of the `instrument` bone. The holds of the stage keep the turn of the bind pose. The views
   * page turns the violin to the shoulder of its model sheets (design 7.1).
   */
  readonly playTurn: Quat;

  /** The direction to which the right elbow points in the rest pose, in the axes of the root. */
  readonly restPoleR: Vec3;
  /** The direction to which the left elbow points in the rest pose, in the axes of the chest. */
  readonly restPoleL: Vec3;
  /**
   * The rule of the round free arms (design 5.3): the out swing that the arms of the body that the
   * hold fits need (`armOut()`), in radians. A rounder body turns each elbow out, at rest, in the
   * moves, and in the play (`elbowOutTurn()`). `null` keeps the elbows of the hold on each body, as
   * an own hold does.
   */
  readonly roundArms: number | null;
  /** The bow tip points to this side in pizzicato, as the plucking hand holds it. */
  readonly pizzicatoTip: Vec3;
  /**
   * The turn of the bow around the strings from one string to the next: the angle between two
   * neighbor string planes. A positive turn moves the bow to the low strings on the bass side:
   * `top × axis`, the left of the strings for a viewer at the bridge who looks to the scroll with
   * the top plate up. Each hold takes the real angle of `docs/reference/string-technique.md`,
   * section 2.2, or the largest angle below it with which the bow arm still reaches the full hair
   * (`bowRangeOf()`).
   */
  readonly stringTurn: number;
  /**
   * The turn of the bow around its hair, so that the stick leans toward the fingerboard and the
   * hair touches the strings with its edge: about 30° on the violin, and less on the lower
   * instruments (`docs/reference/string-technique.md`, section 2.1).
   */
  readonly bowTilt: number;
  /**
   * The sounding point: the place of the bow on the strings, as a share of the string length from
   * the bridge, in piano (loudness 0) and in forte (loudness 1). A louder note moves the bow
   * toward the bridge (`docs/reference/string-technique.md`, section 2.4).
   */
  readonly soundingPoint: readonly [piano: number, forte: number];
  /**
   * The turn of the bow in the plane of the strings, from square across them. The frog comes
   * nearer to the right shoulder, so that the short arms of the animals reach the strings.
   */
  readonly slant: number;
  /** The forward turn of the right shoulder bone around y, so that the arm reaches further. */
  readonly reach: number;
  /**
   * The forward turn of the left shoulder bone around y, so that the left arm reaches the
   * fingerboard: of a floor instrument far in front of a round body, in the play and in the rest,
   * and of a violin or a viola turned toward the front, in the play only (`shoulderTurnL()` of
   * `pose/bowed.ts`). 0 keeps the shoulder of the bind pose.
   */
  readonly reachL: number;
  /**
   * The free part of the bow hair at each end, in meters. The reached part of the hair
   * (`BowedRig.bowRange`) starts at this distance from the frog and stops at this distance from
   * the tip, so the strokes come no nearer to the ends.
   */
  readonly freeHair: number;
  /**
   * The hair at the frog that the bow plays no part of, in meters, when it is longer than
   * {@link BowedHold.freeHair}. A short arm reaches the frog only nearly straight, and then the
   * forearm crosses the rim of a floor instrument. The reached part of the hair starts at this
   * distance from the frog. 0 keeps the free hair.
   */
  readonly frogHair: number;
  /** The forward lean of the spine. It brings the shoulders nearer to a floor instrument. */
  readonly lean: number;
  /**
   * The turn of the head down while the player plays, in radians, so that the jaw lies on the
   * chin rest, as a violinist rests the jaw on it (`docs/reference/string-technique.md`, section
   * 1.10). 0 keeps the head level, and a turn below 0 lifts the head, so that a long jaw lies on a
   * viola that sits near the neck.
   */
  readonly headDrop: number;
  /**
   * The lift of the head in the rest pose, in radians, or none for the head of the bind pose
   * (design 5.2). A head whose brow hides the top of the eyes from the height of the stage camera
   * lifts at rest, as a seated player looks up at the conductor.
   */
  readonly restHeadLift?: number;
  /**
   * The turn of the head to the left around the neck while the player plays, in radians, as a
   * violinist turns the head to the left over the chin rest (`docs/reference/string-technique.md`,
   * section 1.10). A long snout then points over the neck of the violin and away from the bow paw
   * at the frog. 0 keeps the head square to the chest.
   */
  readonly headTurn: number;
  /**
   * The place of the left fingers on the target `fingerboard` in the rest pose: 0 at the nut, 1
   * at the end of the fingerboard.
   */
  readonly restPlace: number;
  /**
   * The place of the pluck: 0 at the end of the fingerboard, 1 at the bow contact point. A value
   * below 0 lies over the fingerboard, toward the nut. The right palm is above it.
   */
  readonly pluckPlace: number;
  /**
   * The move of the plucking palm from the strings toward the frog side, in head heights `H`: a
   * real bassist brings the hand up from the side and rests the thumb on the edge of the
   * fingerboard (`docs/reference/string-technique.md`, section 2.8). 0 keeps the palm above the
   * strings.
   */
  readonly pluckSide: number;
  /**
   * The start of the part of the fingerboard that the left hand stops, from 0 at the nut
   * (`stopRangeOf()`), so that a wide paw stays off the pegs of the pegbox. 0 keeps the nut.
   */
  readonly stopStart: number;
  /**
   * The end of the part of the fingerboard that the left hand stops, from 0 at the nut to 1 at
   * the end (`stopRangeOf()`). A thick arm that comes from behind the upper bout cannot reach the
   * fingerboard over the bout without going through it. 1 keeps the whole fingerboard.
   */
  readonly stopEnd: number;
  /**
   * The rest pose of the instrument: its axis, the side of its top plate, and the place of its
   * bone (the tail end) on the left thigh. `null` keeps the instrument in its playing place, with
   * {@link BowedHold.playShift} and {@link BowedHold.playTurn}, as the cello and the contrabass
   * stand on the floor.
   */
  readonly rest: {
    /** The direction from the tail end to the scroll. */
    readonly axis: Vec3;
    /** The side of the top plate. */
    readonly top: Vec3;
    /** The place of the tail end on the left thigh. */
    readonly lap: LapPlace;
  } | null;
  /**
   * The largest move of the left wrist in the middle of the lift and of the lowering, in head
   * heights, in the axes of the root: a via of the paw that carries a violin or a viola (design
   * 5.2). It keeps the instrument on its way between the lap and the jaw off the belly.
   * `[0, 0, 0]` moves the wrist on a straight line.
   */
  readonly liftReach: Vec3;
  /**
   * The curl of the left fingers around the neck in the rest grip of a violin or a viola, in
   * radians (`restHandAt()` of `pose/bowed.ts`, design 5.2), so that the fingers close around the
   * neck.
   */
  readonly restCurlL: number;
  /**
   * The turn of the left paw of a violin or a viola in the plane of its palm at rest, in radians,
   * in place of the turn of the retarget toward the forearm (`pawTurnL` of `AnimalPose`, design
   * 4.4, 5.2). The paw holds the neck in the playing grip (`restHandAt()` of `pose/bowed.ts`), and
   * this turn brings its grip near the grip that the viewer sees in the play, where the retarget
   * turns the paw toward a forearm along the neck. The paw then carries the instrument in the lift
   * and the lowering (`carryLift()`). `null` mixes the rest place and the playing place of the
   * instrument directly, and the paw takes the playing grip at the rest place with the turn of the
   * retarget, as the cello and the contrabass.
   */
  readonly restPawTurnL: number | null;
  /**
   * The turn of the rest grip of the left paw around the normal of the top plate, through the
   * middle of the neck, from the playing grip at the rest place, in radians (`restHandAt()` of
   * `pose/bowed.ts`, design 5.2). At rest, the normal points about along the forearm, so the turn
   * twists the paw on its forearm and sets the path of the twist in the moves. It also turns the
   * neck in the paw, so it adds to the change of the grip from the rest to the play. 0 keeps the
   * playing grip.
   */
  readonly restYawL: number;
  /**
   * The roll of the rest grip of the left paw around the neck, around the axis of the strings
   * through the middle of the neck, from the playing grip at the rest place, in radians
   * (`restHandAt()` of `pose/bowed.ts`, design 5.2). A positive roll moves the paw to the high
   * strings. On an upright instrument, the roll turns the paw around the upright neck, so that the
   * line of the paw and the forearm meet with a straight wrist. In the moves, it goes to 0 at the
   * play, as {@link BowedHold.restYawL}. 0 keeps the playing grip.
   */
  readonly restRollL: number;
  /**
   * The free space between the pads of the left palm and the edge of the fingerboard in the rest
   * grip, in head heights `H` (`restHandAt()` of `pose/bowed.ts`). A space below 0 presses the
   * palm onto the edge.
   */
  readonly restGapL: number;
  /**
   * The free space between the pads of the left palm and the edge of the fingerboard, in head
   * heights `H` (`stopHandAt()` of `pose/bowed.ts`): in the play, and for a floor instrument also
   * in the rest and the moves between them. 0 puts the pads of the palm on the edge.
   */
  readonly gapL: number;
  /**
   * The rule of the grip clearance from the girth (design 5.3): the girth of the left paw of the
   * body that the hold fits (`pawGirth()`), in meters, as the rule measures the girth of each body.
   * A thicker paw keeps its palm further off the fingerboard by the difference, which adds to the
   * gap of
   * {@link BowedHold.gapL} in meters (`BowedRig.gapL`), so that it keeps the free gap of that body.
   * `null` keeps the gap of the hold on each body, as an own hold does.
   */
  readonly girthFit: number | null;
  /**
   * The rule of the wrist clearance from the girth (design 5.3), or `null` for no rule, as an own
   * hold has: a thicker wrist end of the left forearm holds the neck at rest nearer to the nut, so
   * that it stays out of the upper bout.
   */
  readonly wristFit: WristFit | null;
  /**
   * The direction to which the left elbow points in the middle of the lift and of the lowering, in
   * the axes of the chest (design 5.2). The elbow turns from the rest pole to this pole, then to
   * the playing pole. `null` mixes the rest pole and the playing pole directly.
   */
  readonly liftPoleL: Vec3 | null;
  /**
   * The violin or the viola in the middle of the lift and of the lowering, in the model axes: the
   * direction from the tail end to the scroll, and the side of the top plate (design 5.2). The
   * instrument then leads: it turns on a smooth path from its rest turn to its playing turn that
   * passes near this turn in the middle of the move, and the left paw follows it by its grip
   * (`carryLift()` of `pose/bowed.ts`). `null` lets the instrument hang from the paw.
   */
  readonly carryVia: { readonly axis: Vec3; readonly top: Vec3 } | null;
  /** The bow in the rest pose. */
  readonly restBow: {
    /** The place of the grip on the right thigh. */
    readonly lap: LapPlace;
    /**
     * The direction of the right forearm at rest, from the elbow of the bind pose, in the model
     * axes. When it is given, the grip lies at the end of the forearm and the paw in this
     * direction, in place of {@link BowedHold.restBow.lap}, so that the upper arm hangs as in the
     * bind pose on each body (`forearmGrip()`).
     */
    readonly forearm?: Vec3;
    /** The direction from the frog to the tip. */
    readonly tip: Vec3;
    /** The side of the hair, from the stick. */
    readonly hair: Vec3;
    /**
     * The bow in the middle of the lift and of the lowering, for a bow that rests upright: the
     * tip turns through this side, and the grip moves out of the way of the body. `null` mixes
     * the rest bow and the playing bow directly (design 5.2).
     */
    readonly via: BowVia | null;
  };
  /**
   * The bow in the rest pose of a soloist who stands, in the model axes of the bind pose (design
   * 5.2). `null` keeps the bow in the right hand as in the bind pose.
   */
  readonly standBow: {
    /** The direction from the frog to the tip. */
    readonly tip: Vec3;
    /** The side of the hair, from the stick. */
    readonly hair: Vec3;
    /**
     * The bow in the middle of the lift and of the lowering of the standing rest
     * ({@link BowedHold.restBow}). `null` mixes the hanging bow and the playing bow directly.
     */
    readonly via: BowVia | null;
  } | null;
  /**
   * The place of a cello or a contrabass from the body (`fitCelloPlace()` of
   * `pose/cello-place.ts`, design 5.3), in place of {@link BowedHold.playShift} and
   * {@link BowedHold.playTurn}: the instrument leans back until the middle line of its back stands
   * `gap` head heights in front of the body, and it leans `left` to the left. `null` keeps the
   * fixed place of the hold.
   */
  readonly fit: CelloFit | null;
  /**
   * The place of a violin or a viola under the jaw from the body (`fitViolinPlace()` of
   * `pose/violin-place.ts`, design 5.3), in place of {@link BowedHold.playShift}: the tail end on
   * the left collarbone beside the neck. `null` keeps the fixed place of the hold.
   */
  readonly chinFit: ChinFit | null;
  /**
   * The arms in the rest pose of a violin or a viola on the lap, from the hanging arms of the body
   * (`hangingArm()` of `pose/hang.ts`, design 5.2): each upper arm swings forward by its angle and
   * out until it clears the side of the body, and each elbow bends forward by its angle. The left
   * paw holds the upright instrument in its rest grip, and the right paw holds the bow in its rest
   * turn (`restBow`). Thus the rest elbows stay near the sides on each body. `null` keeps the rest
   * places of `rest.lap` and `restBow.lap`. A left arm of `null` keeps the instrument at its place
   * on the lap (`rest.lap`), and the left elbow points to `restPoleL`, so that an instrument can lie
   * on the thighs while the bow paw hangs.
   */
  readonly restArms: { readonly L: HangAngles | null; readonly R: HangAngles } | null;
}

/**
 * The rule of the wrist clearance from the girth ({@link BowedHold.wristFit}, design 5.3). The
 * girth counts as a share of the length of the fingerboard, so that a smaller instrument of the
 * size rule (design 4.6) counts as a thicker wrist.
 */
interface WristFit {
  /**
   * The girth of the wrist end of the left forearm of the body that the hold fits
   * (`wristGirth()`), as a share of the length of the fingerboard. A wrist with this share or
   * less keeps {@link BowedHold.restPlace}.
   */
  readonly girth: number;
  /** The share over {@link WristFit.girth} at which the rest grip reaches `restPlace`. */
  readonly full: number;
  /**
   * The place of the left fingers on the target `fingerboard` in the rest pose for a wrist with
   * a share of {@link WristFit.full} or more over the fit: 0 at the nut, 1 at the end of the
   * fingerboard. A wrist between the two takes a place between this place and
   * {@link BowedHold.restPlace}, in proportion.
   */
  readonly restPlace: number;
}

/**
 * The bow in the middle of the lift and of the lowering ({@link BowedHold}). The directions are
 * in the model axes of the bind pose.
 */
export interface BowVia {
  /** The direction from the frog to the tip. */
  readonly tip: Vec3;
  /** The side of the hair, from the stick. */
  readonly hair: Vec3;
  /** The largest move of the grip in the middle of the move, in head heights. */
  readonly reach: Vec3;
}

/** The free part of the bow hair at each end in the holds of the stage, in meters. */
const FREE_HAIR = 0.03;

/**
 * The violin and the viola share their hold under the chin. While the player plays, the right
 * elbow points out, forward, and down at the frog, and out and up at the tip. The left elbow
 * points down and forward, under the instrument and near the chest, as in the reference images.
 * With the left elbow out and down, the upper arm stands 45° out from the side. With the left
 * elbow straight down, the folded arm puts the elbow into the haunch. The instrument moves 0.15 H
 * forward and 0.05 H down, so that the frog of the bow on the lowest string keeps the hand off the
 * chin and the long muzzle of the fox, and the right shoulder turns 30°, so that the bow arm still
 * reaches the tip. With a move of 0.08 H to the left and the elbow forward and down at the frog,
 * the bow arm goes 0.065 H into the chest at the frog on the highest string.
 *
 * The string planes are 17° apart, the lower end of the 17° to 18° of a violinist in motion
 * capture (`docs/reference/string-technique.md`, section 2.2). The reference has no angle of the
 * viola, so the viola takes the angle of the violin. The stick leans 30° toward the fingerboard
 * (section 2.1). The bow plays at 1/8 of the string length from the bridge in piano and at 1/18
 * in forte, as two violinists of Askenfelt (section 2.4).
 *
 * In the rest pose, the instrument stands at 0.85 of the way to the knee, and the bow grip is
 * 0.18 H out from the knee and 0.08 H above it. The left elbow points down and a little back, so
 * that the upper arm hangs at the side. The right elbow points out and a little forward, so that
 * the forearm passes over the front of the thigh: nearer to the side, the arm goes into the
 * haunch and the thigh. The bow tip points 0.3 to the front, away from the scroll.
 *
 * The left paw tilts 15° over the neck (`tiltL`) and turns 25° toward the scroll in the plane of
 * its palm (`turnL`). The left forearm comes up from the side of the bridge, so the turn brings
 * the paw toward the line of the forearm: with no turn, the left wrist of the rabbit bent about
 * 55° to the side, and with this turn about 20° (song time 20 s of `mozart-k525`). With a tilt of
 * 30°, it bent 28°.
 */
const CHIN_HOLD = {
  tip: [0, 1, 0],
  fingers: [0, 1, 0],
  tiltL: 15 * MathUtils.DEG2RAD,
  dipL: 0,
  highDipL: null,
  turnL: 25 * MathUtils.DEG2RAD,
  poleL: [-0.5, -1, -1],
  elbowToward: [1, 0, 0],
  elbowPerString: 5 * MathUtils.DEG2RAD,
  highElbow: 4 * MathUtils.DEG2RAD,
  highTilt: 0,
  poleR: [1, -1, -1],
  poleTipR: [0.5, 1, -1],
  polePizzicato: [1, -0.5, -1],
  farSideR: Math.PI,
  pawBendR: 0,
  stickTurnR: null,
  moveReach: null,
  curlR: BOWED_HANDS.curlR,
  playShift: [0, -0.05, -0.15],
  playTurn: IDENTITY,
  restPoleR: [1, -0.9, -0.5],
  restPoleL: [0, -1, 0.5],
  roundArms: null,
  pizzicatoTip: [0.3, 1, 0.4],
  stringTurn: 17 * MathUtils.DEG2RAD,
  bowTilt: 30 * MathUtils.DEG2RAD,
  soundingPoint: [1 / 8, 1 / 18],
  slant: -20 * MathUtils.DEG2RAD,
  reach: 30 * MathUtils.DEG2RAD,
  reachL: 0,
  freeHair: FREE_HAIR,
  frogHair: 0,
  lean: 0,
  headDrop: 0,
  headTurn: 0,
  restPlace: 0.4,
  pluckPlace: 0.9,
  pluckSide: 0,
  stopStart: 0,
  stopEnd: 1,
  rest: {
    axis: [-0.17, 0.95, -0.26],
    top: [0, 0, -1],
    lap: { along: 0.85, offset: [0, 0.06, 0] },
  },
  liftReach: [0, 0, 0],
  restCurlL: 0,
  restPawTurnL: null,
  restYawL: 0,
  restRollL: 0,
  restGapL: 0,
  gapL: 0,
  girthFit: null,
  wristFit: null,
  liftPoleL: null,
  carryVia: null,
  restBow: {
    lap: { along: 1, offset: [0.18, 0.08, 0] },
    tip: [-1, 0, -0.3],
    hair: [0, -1, 0.2],
    via: null,
  },
  standBow: null,
  fit: null,
  chinFit: null,
  restArms: null,
} as const satisfies BowedHold;

/**
 * The cello and the contrabass share their hold on the floor. While the player plays, the right
 * elbow points out and up, the bow tip points up and to the left in pizzicato, and the elbow turns
 * 0.3 of the way to the back of the hand in the middle of a change. The left elbow points down,
 * so that the arm hugs the instrument. In the rest pose, the left elbow points down and a little
 * in. The instrument moves a little forward and to the right, so that the bow hand at the tip of a
 * down-bow on the lowest string stays off the right thigh. With the elbow back, (0.5, 0, 1), and
 * the bow tip up and to the right in pizzicato, the bow arm goes up to 0.44 H into the torso.
 *
 * The string planes of the cello are 17° apart, the angle of the violin, because the reference
 * has no angle of the cello (`docs/reference/string-technique.md`, section 2.2). The contrabass
 * takes its own 25°. The stick leans 20° toward the fingerboard on the cello and 10° on the
 * contrabass, less than on the violin (section 2.1). The bow plays at 1/9 of the string length
 * from the bridge in piano and at 1/15 in forte: the mean sounding points of six cellists were
 * 1/9 and 1/12 of the string (section 2.4), and no source measures the contrabass.
 *
 * The left paw tilts 5° over the neck (`tiltL`), with no turn in the plane of its palm (`turnL`).
 * The left forearm comes from behind the neck, so the paw points forward beside the neck, and
 * the finger block curls back onto the strings. With a tilt of 45°, the left wrist of the dog
 * bent 72° toward the palm, and with this tilt it bends less than 10° (`mozart-k525`).
 */
const FLOOR_HOLD = {
  tip: [-1, 0, 0],
  fingers: [1, 0, 0],
  tiltL: 5 * MathUtils.DEG2RAD,
  dipL: 0,
  highDipL: null,
  turnL: 0,
  poleL: [-0.6, -1, -0.2],
  elbowToward: [0, 1, 0],
  elbowPerString: 10 * MathUtils.DEG2RAD,
  highElbow: 6 * MathUtils.DEG2RAD,
  highTilt: 0,
  poleR: [1, 1.4, -0.3],
  poleTipR: [1, 1.4, -0.3],
  polePizzicato: [1, 0, 0],
  farSideR: Math.PI,
  pawBendR: 0,
  stickTurnR: null,
  moveReach: null,
  curlR: BOWED_HANDS.curlR,
  playShift: [0, 0, -0.05],
  playTurn: IDENTITY,
  restPoleR: [1, -0.6, -0.5],
  restPoleL: [0.3, -1, 0],
  roundArms: null,
  pizzicatoTip: [-1, 1, 0],
  stringTurn: 17 * MathUtils.DEG2RAD,
  bowTilt: 20 * MathUtils.DEG2RAD,
  soundingPoint: [1 / 9, 1 / 15],
  slant: -20 * MathUtils.DEG2RAD,
  reach: 30 * MathUtils.DEG2RAD,
  reachL: 0,
  freeHair: FREE_HAIR,
  frogHair: 0,
  lean: 10 * MathUtils.DEG2RAD,
  headDrop: 0,
  headTurn: 0,
  restPlace: 0.4,
  pluckPlace: 0.3,
  pluckSide: 0,
  stopStart: 0,
  stopEnd: 1,
  rest: null,
  liftReach: [0, 0, 0],
  restCurlL: 0,
  restPawTurnL: null,
  restYawL: 0,
  restRollL: 0,
  restGapL: 0,
  gapL: 0,
  girthFit: null,
  wristFit: null,
  liftPoleL: null,
  carryVia: null,
  restBow: {
    lap: { along: 1, offset: [0.2, 0.08, 0] },
    tip: [-0.1, -0.1, -1],
    hair: [0, -1, 0.3],
    via: null,
  },
  standBow: null,
  fit: null,
  chinFit: null,
  restArms: null,
} as const satisfies BowedHold;

/**
 * Makes the play turn of a violin on the shoulder: first a turn around the vertical axis, then a
 * tilt of the scroll. The violin of the chin hold points 70° to the left of the front, so a turn of
 * -20° gives 50° and a turn of -25° gives 45°, the angle of a real player
 * (`docs/reference/string-technique.md`, section 1.10). Last, a turn around the axis of the
 * violin lifts the top plate toward up. The top plate of the chin hold turns 50° from up to the
 * right, so a turn of 25° gives 25°: the violin tilts a little down toward the right and stays
 * about level, as a real player holds it.
 *
 * @param yawDeg The turn around the vertical axis, in degrees. A negative turn moves the scroll
 *   from the left toward the front.
 * @param tiltDeg The tilt of the scroll up, in degrees, after the turn. A negative tilt lowers it.
 * @param levelDeg The turn of the top plate toward up around the axis of the violin, in degrees.
 * @returns The turn, in the axes of the chest.
 */
export function violinTurn(yawDeg: number, tiltDeg: number, levelDeg = 0): Quat {
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yawDeg * MathUtils.DEG2RAD);
  // The axis of the violin after the turn, and the level axis across it.
  const axis = new Vector3(-1, 0, 0)
    .applyAxisAngle(new Vector3(0, 1, 0), (yawDeg - 20) * MathUtils.DEG2RAD)
    .normalize();
  const across = new Vector3().crossVectors(axis, new Vector3(0, 1, 0)).normalize();
  const tilt = new Quaternion().setFromAxisAngle(across, tiltDeg * MathUtils.DEG2RAD);
  // A turn around the axis toward the scroll turns the top plate down to the right.
  const level = new Quaternion().setFromAxisAngle(
    axis.applyQuaternion(tilt),
    -levelDeg * MathUtils.DEG2RAD,
  );
  return toQuat(level.multiply(tilt).multiply(yaw));
}

/**
 * The violin upright on the left thigh in the rest pose of the rabbit and the red fox: the scroll
 * up and a little forward, the top plate to the front, as a seated violinist rests it. The red fox
 * turns the top plate a little to the right (`FOX_HOLD`).
 */
const LAP_VIOLIN = { axis: [0, 1, -0.15], top: CHIN_HOLD.rest.top } as const;

/**
 * The upright bow at the right side in the rest pose of the rabbit and the red fox, as the seated
 * violinist rests it: the tip up and a little out, the hair to the front. In the lift and the
 * lowering, the tip turns through the front, and the grip moves 0.4 H to the front (`BowVia`):
 * with a direct mix, the tip turns through the head, and the bow goes up to 14.8 cm into the body
 * of the red fox while the arms lower.
 */
const UPRIGHT_BOW = {
  tip: [0.1, 1, 0],
  hair: [0, 0, -1],
  via: { tip: [-0.3, 0.3, -1], hair: [0, -1, 0], reach: [0, 0, -0.4] },
} as const satisfies { readonly tip: Vec3; readonly hair: Vec3; readonly via: BowVia };

/**
 * The bow of the standing rest of a soloist who hangs it from the right paw with the tip down, a
 * little forward and out (design 5.2, {@link BowedHold.standBow}). With the bow of the bind pose
 * of the hand, the long forearms of the cat, the rabbit, and the red fox hold the bow up in front
 * of the face. In the lift and the lowering, the tip turns through the front, as the tip of the
 * upright bow, and the grip moves 0.3 H out and 0.6 H to the front: with a direct mix of the
 * hanging bow and the playing bow, the bow goes 4.1 cm (cat), 3.9 cm (rabbit), and 3.3 cm (red
 * fox) into the arms (`pnpm pose-depth <role> --soloist`).
 */
const HANGING_BOW = {
  tip: [0.15, -1, -0.3],
  hair: [0, 0, 1],
  via: { ...UPRIGHT_BOW.via, reach: [0.3, 0, -0.6] },
} as const satisfies NonNullable<BowedHold['standBow']>;

/**
 * The hold of the violin on the left shoulder, the base of the holds of the rabbit
 * ({@link RABBIT_HOLD}), the red fox, and the wolf (design 4.6, 5.3), as a real
 * violinist holds it (violinonline.com, "How to hold the violin", and Simon Fischer, "Basics:
 * Holding the violin"): the tail end on the left collarbone against the left side of the neck,
 * under the jaw, the jaw on the violin, the violin about 38° to the left of the front, and the
 * scroll a little up, so that the strings are about level. The violin is 0.83 of the app violin, so
 * that the arms of the A-pose mesh stretch only a little (`violinScale`). The middle line of the
 * violin points 50° to the left of the front, near the 45° of a real player
 * (`docs/reference/string-technique.md`, section 1.10). The left shoulder bone turns 15.5° forward
 * in the play (`reachL`), so that the shoulder joint comes 2.9 cm forward, inside the forward move
 * of the shoulder of real violinists, and the left paw reaches the fingerboard from 0.01 of its
 * length (0.08 at 60° with no turn). At 45°, the bow paw at the frog goes 1.9 cm into the jaw
 * (1.2 cm at 50°). The violin sits 0.09 H below the tail end of the chin hold, and the head turns
 * 10° down while the rabbit plays (`headDrop`), so that the jaw lies on the chin rest on the side
 * of the G string, as a violinist rests the jaw on it: with 17°, the jaw goes 2.2 cm into the rim
 * of the chin rest, and with 10°, about 1.5 cm. The back stays straight. The bow lies nearly square
 * across the strings. The right arm has the shoulder turn of the chin hold. At the frog, the right
 * elbow points out and forward, and only a little down, (1.8, -0.3, -1), and the bow keeps 0.06 m
 * of free hair at each end. With the elbow (1.5, -1.5, -1), the broad side of the long upper arm
 * faces the front as a flat plank. With this elbow, the upper arm reads across the body. With the
 * A-pose mesh, 9 faces of the right arm fold in the arm gate (limit 8) at the elbow (1.8, -0.7, -1)
 * of the red fox, and 7 at this elbow. The bow plays no hair within 0.11 m of the frog
 * (`frogHair`): with the violin turned to 50°, the frog brings the bow paw to the jaw, and with
 * 0.09 m, the right forearm goes 1.7 cm into the body (1.2 cm with 0.11 m). In pizzicato, the paw
 * plucks over the end of the fingerboard (`pluckPlace` 0), with the bow tip up and back: with the
 * pluck of the chin hold, near the bow, the right forearm goes 3.5 cm into the body. The right
 * elbow points down at the tip too: up, as in the chin hold, the skin of the rabbit folds at
 * the right upper arm (`pnpm fold-probe violinist`). The left elbow points down, forward, and a
 * little out, (-0.5, -1, -0.5), so that it comes toward the middle of the body under the violin, as
 * the elbow of a real player (section 1.10): the upper arm turns 46° from the vertical to the side
 * (57° with the pole (-1, -1.4, -0.3)). With the elbow further in, the left paw twists 174° on its
 * forearm (limit 170).
 *
 * The string planes of the rabbit are 10° apart, below the 17° of the chin hold. A larger turn
 * folds the skin of the right arm and puts the bow paw into the violin at the frog on the E string:
 * the play folds in 2.5% of the samples at 10°, 3.9% at 11°, and 11.1% at 17°, and the paw goes
 * 1.7 cm into the violin at 10° and 2.0 cm at 11°.
 *
 * The rest pose and the lift follow the poses and the motion of the red fox: the violin stands
 * upright on the top of the left knee, at the knee joint, 0.1 H out and 0.1 H up, with the top
 * plate to the front. At 0.05 H down, the lower end sinks into the knee, and the left leg looks
 * cut from the left side. On the belly at 0.85 of the way, the scroll comes up to the chin, the
 * paw holds the neck at the mouth, and the violin goes 4.8 cm into the belly. The left paw holds
 * the neck at 0.4 of the fingerboard from the nut (`restPlace`), so that the paw closes around it:
 * at 0.1, the paw lies over the scroll and does not hold the violin. The left elbow points down, a
 * little out, and a little back, (-0.6, -1, 0.3).
 *
 * In the lift and the lowering, the violin hangs from the left paw, and the paw turns with it, so
 * that the violin turns in the same direction as the wrist and the arm (`carryLift()` of
 * `pose/bowed.ts`). The wrist moves on a line from its rest place to its playing place, and
 * 0.15 H out, 0.15 H up, and 0.15 H to the front in the middle (`liftReach`): with 0.35 H up and
 * 0.2 H to the front, the violin goes 2.8 cm into the body in a lowering, and with no move to the
 * front, the bow goes 3.6 cm into the body. At rest, the paw holds the neck in its rest grip
 * (`restHandAt()` of `pose/bowed.ts`): the playing grip at the rest place, with the fingers curled
 * 60° (`restCurlL`), the palm 5 mm off the fingerboard (`restGapL`), and turned -5° around the
 * normal of the top
 * plate (`restYawL`), and the paw takes a turn of 20° in the plane of its palm (`restPawTurnL`),
 * near the turn of 34° of the play, so that the grip in the paw changes by 22° in a move (56° with
 * the turn of 30° around the normal), and the paw goes 0.2 cm into the violin. With no turn around
 * the normal, the wrist skin flattens in the lift (flat p5 0.70 against 0.76), and with a turn of
 * 25° in the plane of the palm, the violin goes 2.0 cm into the body in a lift (1.8 cm with 20°).
 * In the middle of the move, the elbow points out and a little down, as at rest (`liftPoleL`):
 * down and to the front, (0, -1, -0.5), the left upper arm goes 2.5 cm into the body in the lift.
 * The left rest elbow points down and a little out and back, (-0.6, -1, 0.3), so that the left arm
 * bends at the side: with the elbow out, (-1, -0.6, 0), the arm reaches up to the nut and looks
 * long and bent. In the middle of the move, the bow tip points forward and a little out and up,
 * (0.4, 0.3, -1), with the hair to the back, and the grip moves 0.3 H out, 0.1 H up, and 0.3 H to
 * the front: with the tip up, (0.2, 0.8, -0.6), the bow stands upright in front of the face, and
 * with the grip 0.2 H to the front only, the right elbow of the red fox goes 4.3 cm into the body
 * in a lowering. With the via of `UPRIGHT_BOW`, the right paw turns 5,188°/s in a lowering. With
 * 0.2 H to the front, the right forearm goes 2.2 cm into the body in a lowering. With no move up,
 * the right elbow opens to 163° (147° with this move). With 0.05 H out, the right paw twists 145°
 * on its forearm in a lowering. With 0.3 H to the front and the violin at the jaw, the right paw
 * twists 147° in a lowering.
 *
 * The right elbow hangs near the side, as the elbows of a seated violinist. The belly is widest
 * below the elbow, so the right arm hangs out around it, and the paw does not reach the top of the
 * right thigh. The grip rests at the front of the lap, 0.25 H out from the top of the knee, 0.7 H
 * above it, and 0.2 H to the front, and the elbow points down and back, (0.3, -1, 0.6), so that
 * the upper arm hangs 19° from the vertical with a straight wrist. Thus the bow arm and the wrist
 * are relaxed, and the bow paw rests low near the belly and the lap. With the grip 0.4 H out and
 * 0.85 H up, the paw stands 0.48 H out at the side. With a grip further in on the lap, the place
 * falls on the top of the belly. With the grip 0.5 H to the front, the arm reaches nearly straight
 * to the front and looks long. With the grip 0.65 H out and 0.45 H up, the arm hangs straight down
 * at the side. With the paw on the top of the thigh, the short right arm folds 13 to 22 faces at
 * rest. With the grip 0.55 H out and 0.45 H above the knee, face 372 of the right upper arm turns
 * over in each rest sample. With the grip on the belly over the right thigh, the paw is 25 cm from
 * the shoulder joint, so the bent arm puts the elbow 19 cm out from the side, the upper arm turns
 * 81° from the vertical, and 20 faces of the right arm turn over. Each grip nearer to the thigh
 * puts the forearm into the belly or turns more faces over.
 */
const SHOULDER_HOLD = {
  ...CHIN_HOLD,
  poleL: [-0.5, -1, -0.5],
  playShift: [-0.054, -0.09, 0.185],
  playTurn: violinTurn(-20, 5),
  reachL: 15.5 * MathUtils.DEG2RAD,
  poleR: [1.8, -0.3, -1],
  freeHair: 0.06,
  frogHair: 0.11,
  pluckPlace: 0,
  pizzicatoTip: [0.3, 0.5, 1],
  poleTipR: CHIN_HOLD.poleR,
  headDrop: 10 * MathUtils.DEG2RAD,
  slant: -5 * MathUtils.DEG2RAD,
  stringTurn: 10 * MathUtils.DEG2RAD,
  restPoleL: [-0.6, -1, 0.3],
  restPoleR: [0.3, -1, 0.6],
  rest: { ...LAP_VIOLIN, lap: { along: 1, offset: [-0.1, 0.1, 0] } },
  liftReach: [0.15, 0.15, -0.15],
  restCurlL: 60 * MathUtils.DEG2RAD,
  restPawTurnL: 20 * MathUtils.DEG2RAD,
  restYawL: -5 * MathUtils.DEG2RAD,
  restGapL: 0.01675,
  liftPoleL: [-1, -0.6, 0],
  restBow: {
    lap: { along: 1, offset: [0.25, 0.7, -0.2] },
    tip: [0.2, 1, -0.1],
    hair: [0, 0, -1],
    via: { tip: [0.4, 0.3, -1], hair: [0, 0, -1], reach: [0.3, 0.1, -0.3] },
  },
  standBow: HANGING_BOW,
} as const satisfies BowedHold;

/**
 * The hold of the violin on the left shoulder, for the red fox (design 4.6, 5.3): the hold of the
 * rabbit, with the tail end against the left side of the short neck of the fox, under its long jaw.
 * The last paragraph gives the place of the violin and the turn of the head. The middle line of
 * the violin points 45° to the left of the front, as a real player holds it
 * (`docs/reference/string-technique.md`, section 1.10), and the left shoulder bone turns forward
 * in the play (`reachL`, below). The left elbow keeps the pole of the chin hold: further in, under the violin, the left paw
 * turns 9° to 15° further from its accepted grip. The bow slants 12° and the right shoulder turns
 * 15°, and the right elbow at the tip points less down: with the bow of the rabbit (5°, 30°), the
 * skin of the right shoulder of the fox mesh folds in 18% of the play samples
 * (`pnpm fold-probe fox-violinist`), and with the full violin, the turn of 15° folds fewer samples
 * than 25°. At the frog, the right elbow points out, forward, and a little down, (2.4, -0.7, -1),
 * and the bow keeps the 0.03 m of free hair of the stage at the tip (`freeHair`). It plays no
 * hair near the frog (`frogHair`, below): with 0.08 m of free hair at the frog and the violin
 * further back, the bow paw goes 3.7 cm into the body at the frog, with 0.1 m and the elbow
 * (1.4, -0.7, -1) 3.0 cm, and with the elbow (1.8, -0.7, -1) 2.4 cm, with the same share of folded
 * play samples. With 0.12 m of free hair at the tip, the bow played only 0.14 m of the hair of
 * 0.42 m. With 0.03 m, it plays 0.23 m, with the same depths and arm gate values
 * (`pnpm hold-fit fox-violinist`, `pnpm arm-check fox-violinist`). In pizzicato, the bow tip
 * points up, back,
 * and a little out, (0.3, 0.5, 1): with the tip of the chin hold, (0.3, 1, 0.4), the bent wrist of
 * the plucking paw moves the middle of the paw 2.1 cm from the stick, and with this tip 1.2 cm.
 *
 * The rest pose is the upright rest of the rabbit: the violin stands on the top of the left thigh
 * at 0.55 of the way to the knee, on the line of the thigh, 0.02 H down and 0.05 H forward, with
 * its lower end 0.2 cm in the skin of the thigh, and its top plate turns a little to the right,
 * (0.3, 0, -1) (`rest`). Thus the rest grip lies inside the reach of the short left arm: the elbow
 * opens to 115°, and the forearm is about level. At 0.45 of the way and 0.1 H out, the violin
 * hung from the paw beside the hip, with its lower end 3.3 cm over the outer side of the thigh.
 * With the violin at 0.6 of the way, 0.14 H down, and 0.2 H forward, the rest grip
 * was at the end of the reach: the arm locked straight down to the neck, and the paw bent 58° off
 * the forearm over the neck. A violin higher on the thigh, with a level forearm, stood 7.5 cm over
 * the thigh, and with the top plate to the front, the paw twisted 99° on its forearm at rest (43°
 * on the old straight arm). With the turned violin only 0.05 H out, its lower bout went 1.1 cm
 * into the belly. At 0.8 of the way and 0.18 H down, the rest grip was 5 cm out of the reach of the
 * arm, and in the first frame of each move the violin jumped 5.2 cm up into the paw (`carryLift()`
 * of `pose/bowed.ts`). The left paw holds the violin at 0.37 of the fingerboard (`restPlace`), so
 * that it closes around the neck: at 0.2, the paw lies over the scroll. The short right arm of the
 * fox does not reach the top of the right thigh: with the grip 0.1 H out at 0.4 of the way, the
 * frog end stays 7.7 cm above the thigh, and the right forearm goes into the belly.
 * The grip rests 0.2 H out at 0.5 of the way, at the height of the top of the thigh, and 0.3 H to
 * the front, and the bow tip points up and a little out and forward, (0.1, 1, -0.2), with the hair
 * to the front and in, (-1, 0, -1), and the right elbow points down, out, and a little to the
 * front, (0.5, -1, -0.2). Thus the right upper arm hangs 23° from the vertical, the bow leans 13°
 * from the vertical beside the right thigh, and the frog end stays 16 cm above the thigh, at the
 * reach of the arm. With the grip 0.25 H out, 0.5 H up, and the tip (0.3, 1, -0.2), the upper arm
 * stood 38° from the vertical, the bow leaned 20°, and the frog was not over the thigh. With the
 * grip 0.15 H out, the right forearm goes 1.7 cm into the belly at rest (1.1 cm at 0.2 H). The left
 * rest elbow points down, out, and back, (-0.75, -1, 0.5) (`restPoleL`). The left paw holds the
 * neck at rest in the rest grip of the rabbit, the palm 5 mm onto the fingerboard (`restGapL`),
 * with a turn of
 * -30° around the normal of the top plate (`restYawL`) and a turn of 10° in the plane of its palm
 * (`restPawTurnL`): the paw closes around the neck from the outer side, with the palm to the neck
 * and the fingers across the fingerboard, and the back of the paw stays in line with the forearm
 * (4° off the line of the bind), as a violinist keeps the back of the hand in line with the elbow
 * (`docs/reference/string-technique.md`, section 1.9). With the turn of -45°, the back of the paw
 * faced up over the neck, and with 25° in the plane of the palm, the paw pointed 15° up off the
 * level forearm. With the elbow (-1, -1, 0.5), the skin of the left upper arm twists 28° at rest
 * (16° before). In the lift and the lowering, the violin hangs from the left paw, as on the
 * rabbit, and the wrist moves 0.1 H out, 0.22 H up, and 0.15 H to the front in the middle
 * (`liftReach`), so that the lower bout passes in front of the belly and not of the lap: with no
 * move up, the lower bout stood in front of the crotch in the middle of the lift. The violin then
 * stays within the clip limit of the body (`pnpm body-clip fox-red:violin`). With 0.1 H up and
 * 0.2 H to the front, it went 2.6 cm into the body near the jaw. In the middle of the move, the bow
 * tip points to the left, to the front, and a little down, (-1, -0.3, -1), with the hair in and a
 * little down, (-1, -0.3, 0), and the grip moves 0.4 H out and 0.1 H up (`restBow.via`), so that
 * the tip passes below the snout and to the left of the violin. Thus the forearm turns the stick
 * from up to the left, as a violinist turns the forearm, the paw stays near the line of the
 * forearm, and the elbow stays bent and out at the side. With the tip further down,
 * (-1, -0.6, -0.5), and the grip also 0.2 H up and 0.3 H to the front, the paw bent up to 68° off
 * its forearm (26° in the play), and the elbow opened in the middle of the move and then folded
 * at up to 700°/s near the play (at most 420°/s with this via). With the tip level, (-1, 0, -1), the bow goes 1.4 cm into
 * the violin in a lowering (`pnpm carry-check fox-violinist`). The roll of the bow paw mixes from
 * the roll of the rest arm (`restRollOf()` of `pose/bowed.ts`).
 * The bow path leaves the reach of the short arm in the middle of the move, so each elbow keeps
 * a bend there (`moveReach`): the wrist comes no further than 0.9 of the arm length from the
 * shoulder joint. With no limit, the bow arm locked straight in each move and then folded its
 * elbow at up to 1.5 m/s, and the carrying left arm unfolded from straight in one step of 0.01 s.
 * With the tip
 * forward and a little up, (0.4, 0.3, -1), the bow stood up across the snout and the mouth in the
 * middle of each move. With the tip (-1, -0.2, -0.8) and the grip 0.3 H to the front, the bow went
 * 1.6 cm into the violin in a lowering. With the hair of the via down, (0, -1, 0), and of the rest
 * to the front, the right paw twisted up to 84° on its forearm in a move with the old via, and
 * with the hair of the via in, (-1, 0, 0), the tip passed 3 cm below the mouth. With these hairs
 * and this via, the right paw twists up to 76° on its forearm in a move (p95 44°, `pnpm
 * arm-check fox-violinist`).
 *
 * The left elbow turns toward the body by 2° for each lower string of the finger: with the 5° of
 * the chin hold, the left forearm goes 2.4 cm into the violin in the middle of the lift and of the
 * lowering, and with 2°, 1.9 cm and 2.1 cm.
 *
 * The arms of the hand rig of the Tripo P2 fox (design 4.4, "Hand rig") take each turn of the paw
 * on two parts: the roll of the upper arm and the twist of the forearm. Each part takes at most
 * 39° in each moment of the violinist and the flutist, so that the skin does not twist into a thin
 * neck. The arms of the Tripo fox are short: 0.348 m (1.0 H) from the shoulder joint to the middle
 * of the palm with the longer arms of its hand rig (`pnpm hold-reach fox-red --instrument
 * violin`). So the left shoulder bone turns 20° forward in the play (`reachL`), and the left paw
 * reaches the fingerboard of its violin of 0.83 (`violinScale`) from 0.31 of its length from the
 * nut (0.63 with the full violin). A violin of the rule of a violin shop for this arm is 0.56 of
 * the violin of the app. The top plate turns 25° toward up
 * (`violinTurn(-25, 5, 25)`), so that the violin lies about level and only a little down toward
 * the right: with the 50° of the chin hold, the bow at the frog stood up across the eye. The left
 * paw tilts 10° over the neck (`tiltL`) and turns 20° toward the scroll in the plane of
 * its palm (`turnL`), so that the left wrist bends less than 15° in the play of `mozart-k525`. The
 * right elbow
 * points out, forward, and a little up at the frog, (3, 0.8, -0.6), and at the tip, (1, 0.6, -1):
 * with (3, -0.3, -0.6) and (1, -0.15, -1), the right forearm of that fox twisted 59° at the frog
 * and 69° at the tip. The skin of the left forearm twists 35° at rest (p95 of `pnpm arm-check
 * fox-violinist`), and the paw 67° on its forearm, from 23° and 43° on the old straight arm.
 *
 * The string planes of the red fox stay 9° apart, and the stick leans 15°. A larger turn or tilt
 * folds the skin of the right arm of the fox mesh: the play folds in 21.7% of the samples at 17°
 * and 30°, 7.0% at 9° and 30°, 6.1% at 9° and 15°, and 6.0% at 10° and no tilt.
 *
 * The long snout of the Tripo fox lies over the violin and over the bow paw at the frog. So the
 * violin sits further left and lower on the collarbone, 0.16 H left of the bone, at its height,
 * and 0.22 H back (`playShift`). The head turns 20° to the left in the play (`headTurn`), as a
 * violinist turns the head over the chin rest (`docs/reference/string-technique.md`, section
 * 1.10), and lifts 9° (`headDrop`), so that the jaw lies on the lower violin. The snout then points
 * over the neck of the violin, above the bow paw. The bow plays no hair within 0.16 m of the frog
 * (`frogHair`). With the violin 0.07 H left, 0.05 H up, and 0.25 H back, a square head lifted 5°,
 * and the 0.12 m of free hair, the bow paw went 5.0 cm into the head at the frog in 12.7% of the
 * play samples of `boulanger-matin`, the right forearm 4.7 cm in 17.0%, and the violin 3.9 cm
 * into the jaw in each sample. With this hold, the paw and the violin stay out of the head, and
 * the right forearm goes at most 0.8 cm in. With the violin 0.05 H up, the paw went 1.8 cm in.
 *
 * In pizzicato, the short right arm of the fox plucks at the bow contact (`pluckPlace` 1), 0.15 m
 * right of the strings (`pluckSide`), as the paw of the dog, and the bow tip points out, up, and
 * back, (1, 0.4, 0.6) (`pizzicatoTip`). Over the end of the fingerboard and above the strings, the
 * straight arm reached across the chest: the right upper arm went 7.6 cm into the body and the
 * forearm 3.5 cm into the neck (`boulanger-matin`). With this pluck, they go 2.3 cm in (the arm
 * root, as in the bow play) and 0 cm. With the tip of the hold of the rabbit, (0.3, 0.5, 1), the stick passed across the
 * face at this paw.
 */
const FOX_HOLD = {
  ...SHOULDER_HOLD,
  tiltL: 10 * MathUtils.DEG2RAD,
  turnL: 20 * MathUtils.DEG2RAD,
  poleL: CHIN_HOLD.poleL,
  playTurn: violinTurn(-25, 5, 25),
  reachL: 20 * MathUtils.DEG2RAD,
  elbowPerString: 2 * MathUtils.DEG2RAD,
  poleR: [3, 0.8, -0.6],
  playShift: [-0.16, 0, 0.22],
  headDrop: -9 * MathUtils.DEG2RAD,
  headTurn: 20 * MathUtils.DEG2RAD,
  frogHair: 0.16,
  pluckPlace: 1,
  pluckSide: 0.39474,
  pizzicatoTip: [1, 0.4, 0.6],
  slant: -12 * MathUtils.DEG2RAD,
  stringTurn: 9 * MathUtils.DEG2RAD,
  bowTilt: 15 * MathUtils.DEG2RAD,
  reach: 15 * MathUtils.DEG2RAD,
  poleTipR: [1, 0.6, -1],
  freeHair: FREE_HAIR,
  restPoleR: [0.5, -1, -0.2],
  restPoleL: [-0.75, -1, 0.5],
  restPlace: 0.37,
  rest: { ...LAP_VIOLIN, top: [0.3, 0, -1], lap: { along: 0.55, offset: [0, -0.02, -0.05] } },
  liftReach: [-0.1, 0.22, -0.15],
  moveReach: 0.9,
  restPawTurnL: 10 * MathUtils.DEG2RAD,
  restYawL: -30 * MathUtils.DEG2RAD,
  restGapL: -0.013158,
  liftPoleL: null,
  restBow: {
    lap: { along: 0.5, offset: [0.2, 0, -0.3] },
    tip: [0.1, 1, -0.2],
    hair: [-1, 0, -1],
    via: { tip: [-1, -0.3, -1], hair: [-1, -0.3, 0], reach: [0.4, 0.1, 0] },
  },
} as const satisfies BowedHold;

/**
 * The hold of the violin on the left shoulder for the wolf, as the recast role `violinist@wolf` of
 * the role tools (design 4.4): a test of the wolf body in a role that is not its own. No wolf
 * plays the violin in the app. The hold is the hold of the rabbit ({@link SHOULDER_HOLD}), whose
 * values are in H, with the violin of the rule of a violin shop for the arm of the wolf
 * (`violinScale`). The bow plays no hair within 0.18 m of the frog (`frogHair`): with the 0.11 m
 * of the rabbit, the bow paw goes 3.8 cm into the body at the frog, and with 0.14 m, 2.3 cm.
 */
const WOLF_VIOLIN_HOLD = {
  ...SHOULDER_HOLD,
  frogHair: 0.18,
} as const satisfies BowedHold;

/**
 * The out swing of the arms of the body that each shared hold fits, in degrees
 * (`BowedHold.roundArms`, design 5.3): the larger `armOut()` of the two arms of its accepted player. The violin fits the
 * rabbit (29° and 30°), and the cello the dog (41° and 42°), so a rounder body turns its elbows
 * out, and these bodies keep the elbows of the hold.
 */
const ROUND_ARMS_FIT = { violin: 30, cello: 42 } as const;

/**
 * The girth of the left paw of the body that each shared hold fits, in meters
 * (`BowedHold.girthFit`, design 5.3): the girth of the paw of the dog for the cello
 * (`pawGirth()`). A thicker paw lies further off the neck by the difference.
 */
const GIRTH_FIT = { cello: 0.052 } as const;

/**
 * The rule of the wrist clearance of the shared violin hold (`BowedHold.wristFit`, design 5.3):
 * the girth of the wrist end of the left forearm of the rabbit, as a share of its fingerboard
 * (`wristGirth()`).
 */
const WRIST_FIT = { girth: 0.28, full: 0.04, restPlace: 0.25 } as const satisfies WristFit;

/**
 * The hold of the violin on the left shoulder for each seated body (design 4.6, 5.3): the arm
 * values of the accepted rabbit violinist ({@link SHOULDER_HOLD}), as directions and in head
 * heights, with a place and a rest from the body. With the chin hold, the left upper arms and the
 * forearms of the recast bodies went 2.2 cm to 28 cm into the body in the rest and the moves.
 *
 * The tail end lies on the left collarbone (`chinFit`, `fitViolinPlace()`): 0.45 of the way from
 * the middle line to the left shoulder joint, 0.05 H above the base of the neck, and 0.18 H behind
 * the front of the upper chest, between the 0.19 H of the rabbit and the 0.22 H of the red fox.
 * The head turns until the jaw touches the chin rest and the strings at the bow: a press of
 * 0.02 H put the jaw of the deer and the cat up to 1.0 cm deeper into the violin. With 0.22 H, the
 * violin of the beaver went 5.8 cm into the body in the play.
 *
 * At rest, the arms hang out to the sides until they clear the body (`restArms`): the left upper
 * arm swings 20° forward and the elbow bends 80°, so that the left paw holds the upright violin in
 * front of the thigh. With 100°, the violin of the beaver went 4.0 cm into the belly at rest. The
 * right upper arm swings 45° forward and the elbow bends 80°: with 20°, the right upper arm of the
 * recast red fox went 2.0 cm into the body at rest and in the moves (1.5 cm with 35°).
 *
 * In the middle of the lift and the lowering, the left wrist moves 0.3 H to the front
 * (`liftReach`): with the 0.15 H of the rabbit, the violin of the mouse and the panda went 2.2 cm
 * and 3.3 cm into the body in a lowering. The bow plays no hair within 0.15 m of the frog
 * (`frogHair`): with the 0.11 m of the rabbit, the bow paw of the deer and the dog went 1.9 cm and
 * 2.2 cm into the body at the frog.
 *
 * The hold keeps the rest gap of the left paw on each body, with no rule of the girth
 * (`girthFit`). A rest gap from the girth of the wrist moved the left forearm of the recast polar
 * bear out of the upright violin (1.8 cm to 0.0 cm), but the paw keeps its hanging wrist, so the
 * violin moved into the belly: the violin of the elephant 6.1 cm, and of the bear 5.3 cm.
 *
 * A thicker wrist end of the left forearm holds the neck at rest nearer to the nut (`wristFit`):
 * the girth over the fingerboard (`wristGirth()`) over the 0.28 of the rabbit moves the rest grip
 * from 0.4 toward 0.25 of the fingerboard, the whole way at 0.04 over it. At 0.4, the wrist end of
 * the forearm of the recast mannequin and polar bear went 1.8 cm to 1.9 cm into the upper bout at
 * rest and in the moves, and with the rule 1.0 cm or less. At 0.15, the big paw of the recast
 * panda closed over the pegbox, and at 0.25 it holds the neck. The violin keeps the rest place and
 * the path of the grip at 0.4 (`RigPoints.restCarryPlace`), and the paw slides up the neck: with
 * the violin hung from the grip at 0.15, the violin of the recast rhino went 2.6 cm into the belly
 * at rest (1.3 cm with the path of 0.4), and of the penguin 4.0 cm in the moves (3.2 cm). A
 * further tilt of the paw over the neck in the play (20° at 0.04 over the fit) moved the forearm
 * of the polar bear out of the upper bout in the play (1.7 cm to 1.2 cm), but the violin of the
 * penguin went 3.5 cm to 4.5 cm into the belly in the moves, so the play keeps its grip.
 */
const VIOLIN_HOLD = {
  ...SHOULDER_HOLD,
  roundArms: ROUND_ARMS_FIT.violin * MathUtils.DEG2RAD,
  wristFit: WRIST_FIT,
  chinFit: { side: 0.45, up: 0.05, back: 0.18, press: 0 },
  frogHair: 0.15,
  liftReach: [0.15, 0.15, -0.3],
  restArms: {
    L: { forward: 20 * MathUtils.DEG2RAD, bend: 80 * MathUtils.DEG2RAD },
    R: { forward: 45 * MathUtils.DEG2RAD, bend: 80 * MathUtils.DEG2RAD },
  },
} as const satisfies BowedHold;

/**
 * The bow of the cellist at rest (design 5.2): the right paw holds the bow over the right knee,
 * 0.25 H out and 0.5 H above the top of the thigh at 0.9 of the way to the knee, with the tip up
 * and leaned out and forward, away from the cello. In the lift and the lowering, the tip turns
 * from up to the left, through (-0.6, 0.8, -0.3) in the middle of the move, so that it stays above
 * the strings, as a cellist brings the bow to the strings. The grip moves 0.3 H out and 0.4 H to
 * the front, away from the cello. With the via of the upright violin bow, (-0.3, 0.3, -1), the
 * tip turned to the front, and then down in front of the cello, before it came to the strings.
 * The dog keeps the bow and moves the grip lower and further out ({@link DOG_HOLD}).
 */
const LAP_CELLO_BOW = {
  lap: { along: 0.9, offset: [0.25, 0.5, 0] },
  tip: [0.6, 1, -0.6],
  hair: UPRIGHT_BOW.hair,
  via: { ...UPRIGHT_BOW.via, tip: [-0.6, 0.8, -0.3], reach: [0.3, 0, -0.4] },
} as const satisfies BowedHold['restBow'];

/**
 * The hold of the cello between the knees for each seated body (design 4.6, 5.3), as a real
 * cellist holds it (`docs/reference/string-technique.md`, section 2.7). The place comes from the
 * body (`fit`, `fitCelloPlace()` of `pose/cello-place.ts`): the end pin on the floor right of the
 * middle, the cello leaned back 25.7° and 14° to the left (`CELLO_PLACE`), and moved back until
 * its back presses the front of the trunk by 1 cm, with the top of the back at the chest. The arm
 * values are the values of the accepted dog cellist, in head heights and as directions, so they
 * fit each body. With the bow arm of the floor hold (the elbow out and up), the bow paw of 12
 * recast bodies turned 134° to 172° from the accepted grip or flipped through 180°. With the
 * right elbow out and down, near the body, the paw keeps near the direction of no paw twist.
 *
 * The left paw keeps the small tilt of {@link FLOOR_HOLD}, and the left elbow points out to the
 * left and
 * nearly level, because the leaned neck comes near the left shoulder, and turns up 2° for each
 * lower string. From the second position to the fifth position, the left paw tilts 20° further
 * over the neck (`highTilt`), so that the wrist comes up beside the upper bout, as the hand of a
 * real player goes over the shoulder of the instrument (`docs/reference/string-technique.md`,
 * section 1.5): with no further tilt, the left forearm of the recast deer goes 1.9 cm into the
 * upper bout in a high position of `mendelssohn-op61` (0.5 cm with this tilt). The right shoulder
 * turns 30°.
 *
 * The short arms reach the strings only nearly straight. The trunk leans 3° forward, so that the
 * shoulders come nearer to the strings, and the right elbow points out and down, near the body.
 * The bow plays no hair within 0.12 m of the frog (`frogHair`), and the string planes are 6°
 * apart, so that the paw at the frog and on the C string stays out of the right rim of the
 * cello. In pizzicato, the right paw comes up from the side, as a real player plucks with the hand
 * hanging from the wrist and the thumb near the edge of the fingerboard
 * (`docs/reference/string-technique.md`, section 2.8): it plucks 0.2 of the way from the end of the
 * fingerboard to the bow contact, 0.15 m right of the strings (`pluckSide`), with the elbow out and
 * down (`polePizzicato`). Over the fingerboard (`pluckPlace` -0.3), the paw of the dog lies flat
 * across the strings, the right upper arm turns 101° and goes 5.2 cm into the body, and the front
 * of the right shoulder folds in 87% of the pizzicato samples. With this pluck, the upper arm turns
 * 79° and goes 2.2 cm in, and 20% of the samples fold.
 *
 * In the rest pose, the right upper arm hangs as in the bind pose, and the forearm points forward,
 * a little out, and up, (0.3, 0.3, -1), from the bind elbow (`restBow.forearm`). The paw holds the
 * bow with the tip up and leaned out and forward, away from the cello ({@link LAP_CELLO_BOW}). With
 * the grip of the dog, 0.5 H above the thigh, the bow paw of the recast rabbit, panda, monkey, and
 * mouse twisted 136° to 179° at rest, folded 10 to 11 faces at the right arm, and flipped in the
 * lift. The left paw holds the neck at 0.4 of the fingerboard with the elbow down and out, near
 * the side, as a real player holds the neck and keeps the forearm off the body of the
 * instrument. At 0.6, the paw holds the fingerboard at the top of the upper bout, so the left
 * forearm or the left paw goes into the upper bout at rest and in the moves: the forearm of the
 * recast red fox 3.9 cm, and the paw of the bear 3.5 cm (0.1 cm and 1.6 cm at 0.4).
 *
 * A thicker paw holds the neck further off (`girthFit`): the gap of the left paw grows by the
 * girth of the paw over the girth of the dog, in the play, at rest, and in the moves. A thick paw
 * otherwise goes into the neck: the paw of the recast panda went 1.9 cm into the neck in 83% of
 * the play samples and 1.9 cm in the moves, and with the rule less than 1.0 cm and 0.0 cm.
 */
const CELLO_HOLD = {
  ...FLOOR_HOLD,
  roundArms: ROUND_ARMS_FIT.cello * MathUtils.DEG2RAD,
  girthFit: GIRTH_FIT.cello,
  lean: 3 * MathUtils.DEG2RAD,
  stringTurn: 6 * MathUtils.DEG2RAD,
  frogHair: 0.12,
  highTilt: 20 * MathUtils.DEG2RAD,
  poleL: [-1, -0.15, 0],
  elbowPerString: 2 * MathUtils.DEG2RAD,
  poleR: [1, -1.2, -0.3],
  poleTipR: [1, -0.5, -0.5],
  pluckPlace: 0.2,
  pluckSide: 0.360378,
  polePizzicato: [1, -1, -0.3],
  restPoleL: [-0.5, -1, 0],
  restPoleR: [0.6, -1, 0.75],
  restBow: { ...LAP_CELLO_BOW, forearm: [0.3, 0.3, -1] },
  fit: { gap: 0.28, left: CELLO_PLACE.left },
} as const satisfies BowedHold;

/** The holds of the bowed strings. */
export const BOWED_HOLDS = {
  violin: VIOLIN_HOLD,
  // The left arm reaches the nut of the viola only with a smaller forward move.
  viola: { ...CHIN_HOLD, playShift: [0, -0.05, -0.04] },
  cello: CELLO_HOLD,
  // The base of the hold of the hippo (HIPPO_HOLD), which moves and turns the contrabass to its
  // body. The real string planes are 25° apart, and the stick leans 10°.
  contrabass: {
    ...FLOOR_HOLD,
    stringTurn: 25 * MathUtils.DEG2RAD,
    bowTilt: 10 * MathUtils.DEG2RAD,
    lean: 5 * MathUtils.DEG2RAD,
    poleR: [0.5, 1, 0.5],
    poleTipR: [0.5, 1, 0.5],
    playShift: [0, 0, 0],
  },
} as const satisfies Readonly<Record<BowedInstrument, BowedHold>>;

/**
 * The hold of the viola under the chin, for the cat mesh (design 4.6, 5.3). The arms of the cat
 * are 1.10 H long, and its jaw lies in front of its chest under the long muzzle, so the tail end
 * of the viola lies about 0.14 m in front of the left shoulder joint. The cat plays a viola of
 * about 12 inches, 0.85 of the viola of the app (`SpeciesParams.violaScale`), larger than a violin
 * shop gives for the arm, and holds it nearer to the body than the viola hold
 * of {@link BOWED_HOLDS}: 0.17 H further left, 0.14 H higher, and 0.18 H further back
 * (`playShift`). The tail end lies on the left collarbone, 0.17 H left of the middle line, as a
 * real player holds it (`docs/reference/string-technique.md`, section 1.10). The head of the cat
 * is 0.48 m wide, so a viola under the middle of the jaw has its bridge under the left cheek: with
 * the tail end 0.05 H right of the middle line and 0.19 H back, the stick of the bow was nearer
 * than 1 cm to the left cheek in 75% of the play samples of `mozart-k525`, and up to 1.8 cm in it
 * in 18%. With this place, it is in the cheek in 0.2% of the samples. With this place 0.05 H
 * right of the middle line, it is nearer than 1 cm in 50%, and 0.19 H back, in 21%. The viola
 * points about 40° to the left of the front, near the angle of a real
 * player (section 1.10), with the scroll a little up and
 * the top plate 25° down toward the right (`violinTurn(-25, 5, 25)`), so that it lies about
 * level. With the old turn, the viola fell 10° to the scroll and its top plate turned 60° to the
 * front: it read as upright on the chest, and the bow at the frog stood up across the eye. The
 * head lifts 12° in the play (`headDrop` below 0), and the viola sits 0.04 H higher under the
 * jaw: from the height of the stage camera, 40° above the floor, the brow hid the top of each eye
 * with a lift of 5°, and the face read as angry. With the lift of 12°, the stick also keeps 2 cm
 * or more off the left cheek in each play sample of `mozart-k525` and `bach-bwv1048`. With a lift
 * of 15°, the cat looked up over the viola. At rest, the head keeps the lift of 12°
 * (`restHeadLift`), so that the eyes show from the stage camera, and the head does not nod
 * between the rest and the play. The left
 * shoulder bone turns 25° forward in the play (`reachL`), so that the left paw reaches the
 * fingerboard from 0.52 of its length (0.20 with the viola under the middle of the jaw): with 35°
 * and the viola tilted 5°, the back of the left arm
 * root sinks into pits of 14.5 cm³ in the play. The nearly straight left arm runs from the
 * shoulder up to the neck. With the viola of 0.925, the paw reached the fingerboard only from 0.51
 * of its length, at the upper bout, so that the forearm crossed the upper bout: 2.2 cm deep in
 * each sample of the play with the tilt of `tiltL`, and with 0.875, 2.2 cm in 99% of the play.
 * With 0.85, the paw stops the strings nearer to the nut, and the left forearm goes at most 1.6 cm
 * into the viola in 3% of the lift (limit 1.5, `pnpm body-clip violist`).
 * The bow slants 12° in the plane of the strings (`slant`), with the tip toward the scroll, so
 * that the stick keeps off the left cheek and the short bow arm reaches 0.37 m of the hair of
 * 0.43 m: square across the strings, the stick is nearer than 1 cm to the cheek in 49% of the
 * play samples of `mozart-k525` (0.8% with this slant), and the arm reaches 0.305 m. With the
 * slant of -20° of the viola hold, the right paw swung 76° on the wrist in the lift (limit 70).
 *
 * The deep chest of the cat takes the room of the left elbow: with the left elbow pole of the
 * chin hold, the left upper arm goes 5.5 cm into the body in the play. The left elbow points down
 * and forward, and a little less out, so that it comes toward the middle under the viola: the
 * upper arm turns 38° from the vertical to the side. With the elbow (-0.5, -1, -0.75), the left
 * upper arm goes 2.4 cm into the body in the play (1.2 cm with this elbow). The stick of the bow
 * passes through the middle of the paw (`SpeciesParams.bowGrip`), and the hand sits about 4 cm
 * further out on the bow, so the right elbow of the play points a little further out than the
 * elbow of the chin hold. The right elbow of the play points out to the side, a little down, and
 * forward, (2, -0.45, -0.7), so that it comes near the height of the hand, as the elbow of a real
 * violist at the frog, and the arm does not bend in an unnatural way. With the elbow level,
 * (2, 0, -0.5), the paw twist of the bow arm passes the margin of the arm gate. With
 * (1.2, -0.5, -1), the upper arm hangs down the side of the body, and the forearm folds up to the
 * chin. With (1.1, -1, -1), the back of the upper arm goes 3.8 cm into the body. At the tip, the
 * right elbow points out, forward, and a little down, (1.5, -0.6, -1), further out than the elbow
 * of the rabbit, because the shorter arm reaches the tip nearly straight across the round belly:
 * with (1, -1, -1), the right upper arm goes 2.7 cm into the belly at the tip. With the viola on
 * the left collarbone, the bow arm reaches further across the chest: with the elbows
 * (2, -0.3, -0.7) and (1.5, -1, -1), 9 faces of the right arm fold near the play of `mozart-k525`
 * (p95 of `pnpm arm-check violist`, limit 8), and the bow paw twists 76° on its forearm. With these
 * elbows, 8 faces fold, and the paw twists 72°.
 * With the elbow up of the chin hold, (0.5, 1, -1), a dark wedge fold opens under the right armpit
 * at the tip, the right paw turns 116° on its forearm (90° with this elbow), and the narrowest ring
 * of the right arm keeps 0.14 of its axis (0.49 with this elbow). The right shoulder bone turns 36°
 * forward (`reach`, 30° in the viola hold), so that the nearly straight bow arm passes in front of
 * the even oval belly: with 30°, the right upper arm goes 2.9 cm into the belly in the play, and
 * with 40°, new faces at the back of the right shoulder fold in each play sample. The front of the
 * upper belly is a little flatter, most at the middle line, where the upper arm lies. In
 * pizzicato, the right elbow points out, a little down, and forward, (1.2, -0.5, -1), a little
 * further out than the chin hold, and the right palm plucks 0.1 m from the strings toward the frog
 * side (`pluckSide`), as the hand of a real player comes up from the side: with the palm over the
 * strings, the middle of the upper arm goes 2.1 cm into the top of the chest under the chin in a
 * pizzicato and in the lowering after it (1.3 cm in the lowering with this side). With 0.05 m, it
 * goes 1.9 cm in, and with the elbow (1.3, -0.35, -1) or (1.5, -0.5, -1), the move twist of the arm
 * gate passes its margin.
 *
 * The rest pose is the upright rest of the red fox and the rabbit, as a seated violinist rests
 * (`docs/reference/string-technique.md`, section 2.9), at the outer front of the left knee, as a
 * school orchestra rests the fiddle on the knee: the tail end stands 0.25 H out from the line of
 * the thigh at the knee, 0.25 H below the top of the leg there, and 0.15 H to the front
 * (`rest.lap`). Thus the lower end stands 1.2 cm off the skin of the knee, the lower bout touches
 * the thigh 0.4 cm deep (`pnpm hold-fit violist`), and the viola stays out of the round belly. The
 * scroll leans 6° back (`rest.axis`). The left paw holds the viola at 0.44 of the fingerboard from
 * the nut, above the upper bout (`restPlace`). The left elbow hangs a little out and in front of
 * the shoulder joint (`restPoleL`): the upper arm stands 42° from the vertical, the elbow opens to
 * 140°, and the wrist comes 0.21 m to the front of the shoulder joint. At the outer side of the
 * thigh, 0.42 H out at 0.6 of the way to the knee, the viola hung beside the chair: the elbow stood
 * 6.2 cm behind the shoulder joint as a wing, bent to 94°, and the forearm stayed level as a tray.
 * At 0.15 H out from the knee, the lower bout went 1.8 cm into the thigh. The round belly covers
 * the top of the thighs: on the top of the thigh at 0.7 of the way, the lower bout went 1.1 cm
 * into the belly, and the upright neck stood near the shoulder, so the elbow folded to 41°. At
 * 0.55 of the way or less, the top of the leg is the belly, and the viola stood 0.7 H higher. With
 * the scroll 20° back, the scroll went into the left upper arm.
 *
 * The left paw holds the neck from the outer side in the rest grip, as a seated violist holds the
 * neck with the left hand (`docs/reference/string-technique.md`, section 2.9): the back of the
 * paw faces out, the pads face the neck, the fingers close around the front of the neck, the thumb
 * side is up, and the wrist is in line with the forearm. The grip is the playing grip at the rest
 * place, curled 90° (`restCurlL`), rolled 40° around the neck to the high strings (`restRollL`),
 * turned -30° in the plane of its palm, down onto the line of the forearm (`restPawTurnL`), and
 * pressed 0.06 H into the edge of the fingerboard (`restGapL`). The neck stays in the closed paw (`pnpm wind-grip
 * violist`: holds and grasps at rest, 3.5 cm from the middle of the paw). With a curl of 115°, the
 * palm crease of the short paw folded 37 faces at rest and in the lift (`pnpm arm-check violist`,
 * limit 8), and with 90°, 11. With 80°, it folded 7, but the paw went 1.6 cm into the viola in the
 * lowering (limit 1.5, `pnpm pose-depth violist`). With 90° at 0.45 of the fingerboard, the paw
 * went 1.5 cm into the viola in the lift and the lowering of `mozart-k525`, and at 0.44, 1.4 cm
 * (1.3 cm on `bach-bwv1047`). At 0.42, the palm left the neck for the upper bout in a lowering
 * (`pnpm hold-fit violist`). The paw bends 10° on its wrist
 * (`scratch/paw-grip-probe.ts`). With the grip turned -130° around the normal of the top
 * plate, toward the grip of the play, the palm faced out and up, the back of the paw faced in, and
 * the paw bent 59° on its wrist. The grip holds the neck at 0.44 of the fingerboard (`restPlace`):
 * at 0.6, the wrist end of the forearm went 2.0 cm into the upper bout at rest (0.5 cm at 0.45,
 * `pnpm body-clip violist`, limit 1.5). The left elbow points down, out, and a little back,
 * (-0.9, -1, 0.2) (`restPoleL`), so that the forearm comes forward and down to the paw, and the paw
 * twists about 108° on its forearm at rest (`pnpm arm-check violist`, 114° at the side of the
 * thigh). The upper arm swings forward from the side, so its root goes 2.4 cm into the deep chest
 * at rest (`pnpm hold-fit violist`, limit 1.5), and 2.6 cm in the first part of the lift (1.0 cm
 * and 1.3 cm at the side of the thigh, `pnpm pose-depth violist`). The skin of the arm root hides
 * the depth in the close views. Each forward elbow puts it 1.8 cm to 2.9 cm in, and only the
 * elbow behind the back, at the side of the thigh, kept it near 1 cm. With the elbow
 * forward, (-0.6, -1, -0.2), it goes 2.6 cm in, and with the elbow out, (-1.5, -1, 0), 2.2 cm,
 * with the elbow 10 cm out from the shoulder joint. With the top plate 45° to the right, the
 * viola showed its rib to the front.
 *
 * In each move, the left paw supinates the short way, about 154°, and carries the viola with it,
 * with no turn of the grip around the normal of the top plate (`restYawL` 0): the viola leaves its
 * short arc by 44° at most, and the paw and the viola turn in the same sense (`pnpm carry-check
 * violist`). The left paw of the cat rig turns by 5 ring steps (`pawTurn` of
 * `tools/blender/hand/cat/params.json`), so the paw twists from 108° at rest to about -40° in the
 * play, through 0, and the twist of the forearm stays under 180° (`mixTwist()` of
 * `pose/bowed.ts`). With 1 ring step, the playing grip lay past 180° of supination from the bind:
 * the paw turned the long way, and the viola left its short arc by about 120°, or, with the grip
 * turned one full turn around the top plate (`restYawL` -360°), the paw turned on the neck against
 * the viola. The supination then passed 180°, where the twist bone turns over. A carry via
 * (`carryVia`) and a rest elbow or a lift elbow did not remove the long way.
 *
 * The grip of the bow rests at the front of the lap, 0.25 H out, 0.45 H up, and 0.35 H to the
 * front at 0.6 of the way to the knee, with the tip a little forward, (0.15, 1, -0.45). The right
 * elbow hangs down, out, and a little forward, (0.5, -1, -0.2), near the side of the round belly
 * and at the line of the shoulder joint: the upper arm stands 28° from the vertical, the elbow
 * opens to 119°, and the wrist comes 16 cm to the front of the shoulder joint, in front of the
 * belly. With the grip 0.3 H out, 0.3 H up, and 0.2 H to the front and the elbow (0.6, -1, 0.1),
 * the paw rested low beside the hip, with the wrist 11 cm to the front of the shoulder joint, and
 * the arm hung back along the side. With the grip 0.4 H up and 0.2 H to the front, the shorter
 * right forearm goes 1.2 cm into the belly at rest. With (0.8, -1, 0.3), the right upper arm goes
 * 1.4 cm into the belly at rest, and with (0.7, -1, 0.3), 1.7 cm. With the paw high at the chest,
 * the elbow bends to 76° as a wing. The round belly keeps the upper arm near 30° from the
 * vertical: with the elbow further down and in, (0.3, -1, 0.1), the right upper arm goes 4.1 cm
 * and the forearm 3.1 cm into the belly. A place of the lap between 0.5 and 0.6 of the way
 * lies on the top of the belly. The arm of the cat, with the reach of the red fox, reaches the top
 * of the thigh only nearly straight: a grip at 0.7 of the way puts the elbow at 180°. A level bow
 * runs forward past the knees, and a real violist rests as a violinist.
 *
 * In the lift and the lowering, the viola hangs from the left paw, and the paw turns with it, as
 * on the red fox (`carryLift()` of `pose/bowed.ts`). The paw carries the upright viola out and
 * forward, and the viola tips onto the shoulder at the end of the lift. In the middle, the wrist
 * moves 0.4 H out, 0.1 H up, and 0.3 H to the front (`liftReach`), the elbow mixes the rest
 * elbow and the play elbow (`liftPoleL` null), and the wrist stays within 0.85 of the arm length
 * from the shoulder (`moveReach`), so that the elbow keeps a bend. The scroll never swings in
 * toward the chest, and the paw twists 109° at most on its forearm (`pnpm arm-check violist`:
 * twist p95 12, forearm twist p95 74). The viola turns 125° with a detour of 44° from the short
 * arc (`pnpm carry-check violist`). With the wrist 0.1 H up only, the
 * viola rises close in front of the chest and goes 7.5 cm into the belly in the lift. With no
 * `moveReach`, the left arm goes straight to the front in the middle of the move. With the paw in
 * front of the chest, the top plate 53° to the left, and the paw turned 45° on the neck, the
 * supination of the forearm swung the scroll in toward the chest and around through the front,
 * and a via that kept the scroll up rolled the whole upper arm a full turn in each move. In the
 * middle, the bow tip points to the left, to the front,
 * and a little down, (-0.8, -0.2, -0.6), with the hair back and down, (0, -0.5, 1), and the grip
 * moves 0.5 H out,
 * 0.5 H up, and 0.15 H to the front (`restBow.via`), so that the stick comes to the strings from
 * the left, below the chin, and the bow arm passes outside the round belly and the viola. With
 * the short paw turn of the left paw, a grip 0.3 H up put the stick 0.7 cm into the viola body
 * for 0.1 s in one lowering of 102 (`pnpm carry-check violist`), and this grip gives 0 moves. With
 * the tip forward and a little out and up, (0.4, 0.3, -1), the bow stood up in front of the left
 * cheek in the last quarter of the lift and in the first half of the lowering, 0.9 cm from the
 * left eye in the front view. With this via, the stick keeps 15.8 cm off the eyes in that view
 * and 15 cm off the music desk. With a level tip, (-0.8, 0, -0.6), the stick stands in front of
 * the edge of the left cheek at the start of the lowering, and with the tip further down,
 * (-0.8, -0.35, -0.6), it comes 12 cm from the music desk.
 * With the hair down and to the front, (0, -1, -0.3), the bow paw twists 73° on its forearm in the
 * middle of the lift (56° with this hair, 44° in the play, `pnpm arm-check violist --trace`). With
 * the grip 0.3 H out and 0.15 H to the front, the right upper arm goes 7.2 cm into the belly in a
 * lowering of `brahms-2`.
 *
 * A cat soloist who stands hangs the bow from the right paw with the tip down, a little forward and
 * out, and turns it through the front in the lift and the lowering (`HANGING_BOW`).
 *
 * The string planes of the cat are 7° apart, below the 17° of the chin hold: with the shorter arm
 * and the stick leaned 30°, the bow arm reaches the end of the hair with 7°, and only to 2 cm
 * short of the end with 11°.
 *
 * The left elbow turns toward the body by 2° for each lower string of the finger: with the 5° of
 * the chin hold, the left upper arm goes 1.5 cm into the deep chest in the play, and with 2°,
 * 0.0 cm.
 *
 * From the second position to the fifth position, the left paw tilts 20° further over the neck, so
 * that the wrist comes up toward the upper bout (`highTilt`, `leftTilt()` of `pose/bowed.ts`). The
 * viola sits back toward the neck, so the left forearm runs from the wrist back under the viola,
 * and with no tilt it goes 2.7 cm into the upper bout near the wrist in the fifth position at the
 * end of `mozart-k191`, also while the arms lower. A turn of the left elbow does not change it,
 * because the forearm leaves the wrist toward the shoulder. With 45°, the forearm goes 0.4 cm into
 * the viola, but the paw lies flat across the fingerboard, and the wrist bends 75°: a broken wrist.
 * With 20°, the fingers still point down to the strings, and the wrist bends 48°. The remaining
 * depth of the forearm at the upper bout is accepted.
 *
 * The left paw tilts 10° over the neck (`tiltL`), so that the wrist stays on the side of the back
 * of the viola, as the wrist of a real violist stays under the neck
 * (`docs/reference/string-technique.md`, section 1.9). The left forearm comes from under the
 * middle of the viola, so a tilt bends the wrist toward the palm: about 25° with this tilt, and
 * about 40° with 25° (`mozart-k525`). In the fifth position, the paw tilts 30° with `highTilt`.
 *
 * In the rest pose, the top plate of the viola faces the front and a little to the right, as the
 * red fox rests its violin (`rest.top` (0.3, 0, -1), `docs/reference/string-technique.md`,
 * section 2.9). Thus the audience sees the top plate and the neck in the closed paw. With the top
 * plate to the left, the paw turns the viola the long way in the lift.
 *
 * The arms of the hand rig of the Tripo P2 cat (design 4.4, "Hand rig") take each turn of the paw
 * on two parts: the roll of the upper arm and the twist of the forearm. Each part takes at most
 * about 45° in each moment of the violist, so that the skin does not twist into a thin neck. The
 * left elbow points further out in the play, (-2, -0.8, -0.71), so that the upper arm
 * takes 44° of the turn: with (-1, -1, -0.75), it takes 15°, and the forearm 90°.
 *
 * The thighs of the Tripo cat are thinner than the lower bout of the viola, so the viola stands on
 * the thigh only at its middle line, and the viola stands beside the knee. With the bow grip 0.4 H
 * out and 0.6 H up, the right upper arm stood 55° from the vertical at rest, as a wing, and with
 * this grip and elbow, 28°. The left paw swings 33° on the wrist, in the lift (p95 of `pnpm
 * arm-check violist`, limit 70): with the grip turned around the top plate toward the grip of the
 * play, it swung 53° at rest.
 */
const CAT_HOLD = {
  ...BOWED_HOLDS.viola,
  stringTurn: 7 * MathUtils.DEG2RAD,
  playShift: [-0.17, 0.09, 0.14],
  playTurn: violinTurn(-25, 5, 25),
  reachL: 25 * MathUtils.DEG2RAD,
  headDrop: -12 * MathUtils.DEG2RAD,
  restHeadLift: 12 * MathUtils.DEG2RAD,
  slant: -12 * MathUtils.DEG2RAD,
  tiltL: 10 * MathUtils.DEG2RAD,
  poleL: [-2, -0.8, -0.71],
  elbowPerString: 2 * MathUtils.DEG2RAD,
  highTilt: 20 * MathUtils.DEG2RAD,
  poleR: [2, -0.45, -0.7],
  poleTipR: [1.5, -0.6, -1],
  polePizzicato: [1.2, -0.5, -1],
  pluckSide: 0.294654,
  reach: 36 * MathUtils.DEG2RAD,
  restPoleR: [0.5, -1, -0.2],
  restPoleL: [-0.9, -1, 0.2],
  restPlace: 0.44,
  rest: {
    axis: [0, 1, 0.1],
    top: [0.3, 0, -1],
    lap: { along: 1, offset: [-0.25, -0.25, -0.15] },
  },
  liftReach: [-0.4, 0.1, -0.3],
  moveReach: 0.85,
  restCurlL: 90 * MathUtils.DEG2RAD,
  restPawTurnL: -30 * MathUtils.DEG2RAD,
  restYawL: 0,
  restRollL: 40 * MathUtils.DEG2RAD,
  restGapL: -0.06,
  liftPoleL: null,
  restBow: {
    lap: { along: 0.6, offset: [0.25, 0.45, -0.35] },
    tip: [0.15, 1, -0.45],
    hair: [0, 0, -1],
    via: { tip: [-0.8, -0.2, -0.6], hair: [0, -0.5, 1], reach: [0.5, 0.5, -0.15] },
  },
  standBow: HANGING_BOW,
} as const satisfies BowedHold;

/**
 * The hold of the cello between the knees, for the dog mesh (design 4.6, 5.3): the arm values of
 * {@link CELLO_HOLD} with the place from the body (`fit`, `fitCelloPlace()`). The Tripo beagle
 * sits on a seat of 0.19 m, and its right arm reaches only 0.30 m from the shoulder joint. So it
 * plays a 1/2 cello, the 1/10 of the cello rule times the scale of its body
 * (`SpeciesParams.celloScale`). The cello leans 20° to the left, so that the neck passes over the
 * left shoulder and the scroll stands beside the left ear, and 20° back, as on a real cellist
 * (`docs/reference/string-technique.md`, section 2.7). The fit tests the whole width of the upper
 * half of the back (`across` 0.2), and the back stands 0.02 H in front of the body. Then the back
 * of the upper bout touches the chest at the sternum, and the trunk, which leans 9° forward in the
 * play (`lean`), presses it about 1.8 cm. With the middle line alone and 0.1 H, the upper bout
 * stood 12.3 cm deep in the chest at the sternum in each sample, because the middle line of the
 * back lay left of the round chest. In front of the chest, the short right arm reaches the bow
 * targets only with this lean of the trunk and of the cello: with the lean of 25.7° of
 * `CELLO_PLACE`, the right paw missed them by up to 2.0 cm, and with a lean of the trunk of 3°,
 * by up to 3.2 cm (`mozart-k191`). With the fixed place of the dog of main, the end pin stood far
 * in front of the seat, the pegbox stood in front of the muzzle and the eye, the bow arm reached
 * no part of the hair, and the bow went behind the strings through the waist of the cello. With
 * the 14° of `CELLO_PLACE`, the nut stays 0.55 H in front of the head at the side of the muzzle.
 * With the middle line 0.28 H in front of the body, the left paw reaches the fingerboard only to
 * 0.74 of its length. The cello keeps the place in the rest pose (`BowedHold.rest` null). In the
 * high positions, the left paw tilts further over the neck, as in {@link CELLO_HOLD}.
 *
 * The rebuilt arms of the dog are round tubes with their full inner half width (design 5.3, "Free
 * round arms"), so the elbows keep away from the sides, as a cellist starts a stroke open at the
 * shoulder with the arm out from the body (`docs/reference/string-technique.md`, section 2.2):
 *
 * - The bow elbow points further out in the play, (1.5, -1, -0.3) at the frog and
 *   (1.5, -0.5, -0.5) at the tip: with the elbow of {@link CELLO_HOLD}, the right upper arm goes
 *   2.1 cm into the chest. With 2 in place of 1.5, it goes 0.9 cm in, but the bow paw turns 21° from
 *   its accepted grip. The right shoulder turns 36° forward (`reach`), so that the bow paw plays
 *   0.22 m of the hair, from 0.215 m to the tip end (`bowRangeOf()`), and the paw moves away from
 *   the strings and back in a stroke, as the hand of a cellist does. With 28°, it played 0.17 m,
 *   and with 20°, it missed the strings by up to 1.2 cm. With 40°, face 1889 of the right
 *   shoulder folds in 27% of the play (`pnpm hold-fit cellist`), and a lean of the trunk of 10°
 *   puts the left forearm 2.1 cm into the neck of the cello in place of 1.8 cm.
 * - In pizzicato, the right paw plucks 0.25 m right of the strings (`pluckSide`), with the elbow
 *   out and a little down, (2.5, -0.5, -0.3): with the pluck of {@link CELLO_HOLD}, the right upper
 *   arm goes 3.0 cm into the chest.
 * - At rest, the bow grip lies 0.35 H out, 0.5 H up, and 0.1 H forward from the thigh at 0.9 of
 *   the way to the knee, with the tip up and a little forward, (0.2, 1, -0.6), and the elbow out,
 *   down, and a little back, (0.8, -1, 0.4). The paw of the Tripo beagle then twists 81° on its
 *   forearm at rest (`pnpm arm-check cellist`): with the grip 0.5 H out and the tip of
 *   {@link LAP_CELLO_BOW}, 92°. A grip at the end of the forearm (`restBow.forearm`) twists it 94°
 *   to 105°.
 * - The bow lies 5° slanted in the plane of the strings (`slant`), nearly square, as a real bow:
 *   with the -20° of {@link CELLO_HOLD}, the right arm of the Tripo beagle folds 22 faces in the
 *   play (11 with -5°).
 * - In the play, the left elbow points out to the left and a little down, (-1, -0.25, 0), so
 *   that the forearm rises from the elbow to the neck, as a cellist holds the left elbow out from
 *   the body (`docs/reference/string-technique.md`, section 1.8). The left upper arm of the Tripo
 *   beagle is then about level in the play: from 1° up to 5° down in the mean of a play. A
 *   cellist holds it lower. The elbow turns
 *   up 15° further from the fourth position to the sixth position (`highElbow`), so that the
 *   forearm keeps out of the upper bout: with the 6° of {@link CELLO_HOLD}, the left forearm goes
 *   1.7 cm into the cello in a high position of `boulanger-matin`.
 * - At rest, the left elbow points out to the left and down, (-2, -1, 0): with the elbow of
 *   {@link CELLO_HOLD}, the left upper arm goes 3.2 cm into the chest, and the left forearm 1.5 cm
 *   into the cello.
 * - At rest, the left paw holds the cello at 0.25 of the fingerboard (`restPlace`): at 0.6, the
 *   paw went 4.4 cm into the upper bout at rest and in the moves, and at 0.3, 2.1 cm in 10% of
 *   the lowering (`pnpm body-clip cellist`, limit 1.9 cm).
 * - The left paw stops the strings from 0.12 of the fingerboard (`stopStart`), so that it stays
 *   off the pegs: from the nut, two pegs went through the back of the paw.
 * - The bow paw turns in the plane of its palm around the grip on the stick, so that the forearm
 *   stays on the line of the palm in that plane (`stickTurnR`), as on the hippo. With no turn, the
 *   bow paw flipped by about 180° on its forearm in 1.4% of the play samples in front of the
 *   chest, such as at 119.75 s of `beethoven-1` (`pnpm arm-check cellist`, paw jumps). With the
 *   bow grip of the dog at the finger tips (`SpeciesParams.bowGrip`), a forearm angle of 26° bent
 *   the bow elbow further, and the right arm folded 10 faces (p95, limit 8, 4 with 0°).
 * - The right fingers curl 65° around the stick (`curlR`), so that the finger tips of the short
 *   paw close over it, as the fingers of a cellist drape over the stick. With 75° or more, the
 *   skin of the right knuckles folds over in each play sample.
 */
const DOG_HOLD = {
  ...CELLO_HOLD,
  lean: 9 * MathUtils.DEG2RAD,
  reach: 36 * MathUtils.DEG2RAD,
  poleR: [1.5, -1, -0.3],
  poleTipR: [1.5, -0.5, -0.5],
  polePizzicato: [2.5, -0.5, -0.3],
  pluckSide: 0.600629,
  restPoleR: [0.8, -1, 0.4],
  slant: -5 * MathUtils.DEG2RAD,
  stopStart: 0.12,
  poleL: [-1, -0.25, 0],
  highElbow: 15 * MathUtils.DEG2RAD,
  restPoleL: [-2, -1, 0],
  stickTurnR: { forearm: 0, most: 90 * MathUtils.DEG2RAD },
  curlR: 65 * MathUtils.DEG2RAD,
  roundArms: null,
  girthFit: null,
  restPlace: 0.25,
  restBow: {
    ...LAP_CELLO_BOW,
    tip: [0.2, 1, -0.6],
    lap: { along: 0.9, offset: [0.35, 0.5, -0.1] },
  },
  fit: { gap: 0.02, left: 20 * MathUtils.DEG2RAD, back: 20 * MathUtils.DEG2RAD, across: 0.2 },
} as const satisfies BowedHold;

/**
 * The hold of the contrabass of the hippo, which stands (design 4.6, 5.3), as a real standing
 * bassist holds the bass (`docs/reference/string-technique.md`, section 2.8): the bass stands
 * upright at the left side of the body, tilted a little back, and turned a little to the right.
 * The body is the hand rig of the Tripo P2 hippo (`assets/models/hippo/README.md`), with arms 1.2
 * times longer than the arms of the source: each arm reaches 0.38 m from the shoulder joint to the
 * wrist, and the round belly stands 0.39 m in front of the shoulder joints.
 *
 * The place of the contrabass comes from the body (`fit`, `fitCelloPlace()`). The end pin stands
 * on the floor in front of the hippo, 0.26 H left of the middle. The contrabass leans 24° back and
 * 12° to the left, its top plate turns 16° to the right, and it moves back until the middle line
 * of its back stands 0.23 H in front of the belly. Then the lower bout rests against the left
 * thigh, as a bassist leans the bass on the left leg. The hippo plays a contrabass of 0.7 of the
 * contrabass of the app (`SpeciesParams.bassScale`) on a short end pin (`BASS_END_PIN`), so that
 * the upper bout stands below the left shoulder, and the left arm passes over it to the neck, as
 * the arm of a real bassist passes over the shoulder of the bass. The scroll stands beside the
 * head on the left. With the bass of 0.8 on an end pin of 0.2 m and 0.1 H in front of the belly,
 * the left upper arm and forearm went up to 7 cm into the upper bout in each sample of the play,
 * and the bass went 9 cm into the body at the left arm root. A bass of 0.75 kept the upper arm
 * 4.4 cm in it, and an end pin of 0.1 m kept it 2.6 cm in it. With no move from the belly, the
 * bass went up to 15 cm into the belly, and the bow paw up to 3 cm. Further left (0.55 H), the
 * back of the bass missed the belly, and the bow went into it. The trunk leans 8° forward, and
 * both shoulders turn forward (`reach`, `reachL`).
 *
 * The bow plays at 0.3 of the string length from the bridge (`soundingPoint`), near the end of the
 * fingerboard, in piano and in forte, so that the bow arm keeps the height of the higher bass.
 * With the sounding
 * point of the cello hold on the lower bass, the bow paw rolled to the other side of the stick on
 * the lowest string, and the skin of the forearm flipped by about 150° in 1.6% of the play
 * samples (`pnpm arm-check bassist`, paw jumps).
 *
 * The bow arm plays 0.15 m of the hair, from 0.21 m to 0.36 m of 0.39 m (`bowRangeOf()`), so that
 * the paw moves away from the strings and back in a stroke, as the hand of a bassist does. The
 * short arm reaches the strings only over the round belly, so the place of the bass and the
 * shoulder give it the reach. The top plate turns 16° to the right, which brings the frog side
 * of the bow nearer to the right shoulder, the right shoulder turns 56° forward (`reach`), the
 * string planes are 4° apart, and a louder note keeps the sounding point. With a turn of 8°, a
 * shoulder turn of 48°, string planes 6° apart, and a sounding point of 0.25 in forte, the arm
 * reached 0.01 m of the hair with the bend of `ARM_REACH`, and the hippo showed no bow stroke.
 * Each further step has a cost. A shoulder turn of 60° folds 47 faces of the right arm (p95 of
 * `boulanger-matin` and `bach-bwv1048`, `pnpm arm-check bassist`), 56° folds 41, and 48° folds
 * 30. A slant of the bow of -28° turns the bow paw 39° from its accepted grip (24° with the -20°
 * of the floor hold). A lean of the trunk of 9° puts the left forearm 3.2 cm into the bass, and
 * a lean of the bass of 22° back swings the left paw 71° on its wrist (limit 70). A gap of
 * 0.22 H presses the lower bout 2.8 cm into the left thigh in the lowering (2.3 cm with 0.23 H,
 * `pnpm hold-fit bassist`).
 *
 * The left elbow points out to the left, (-1, -0.3, 0), in the play and at rest, so that the left
 * arm goes up to the neck from the side, as a bassist raises the left elbow. The left paw keeps
 * the small tilt of {@link FLOOR_HOLD}, and its wrist bends about 25° toward the palm in the play
 * of `bach-bwv1048`. The right elbow points out and down,
 * (1, -0.7, 0.2), so that the bow arm bows near level in front of the belly: with the elbow down
 * and back, the forearm lay on the belly at the tip. The string planes are 4° apart, below the
 * 25° of a real contrabass, so that the arm reaches the hair on the two outer strings. The left
 * paw stops the strings from 0.15 of the fingerboard (`stopStart`), so that the wide paw stays
 * off the machine heads, and only up to 0.9 of the fingerboard (`stopEnd`).
 *
 * In the rest pose, the contrabass stays at its playing place, and the left paw holds the neck at
 * 0.3 of the fingerboard (`restPlace`), above the upper bout, as the fingers of a bassist hold the
 * neck and the forearm stays free of the body (`docs/reference/string-technique.md`, section
 * 1.9). At 0.6, where the neck meets the upper bout, the left claws went 4.4 cm into the bass at
 * rest and up to 4.7 cm in the lift and the lowering (limit 2.3, `pnpm body-clip bassist`), and at
 * 0.4, 2.8 cm. The right arm hangs at the side of the belly with the bow tip down and a little
 * forward, and the grip rests 1.0 H out from the right knee, so that the arm hangs off the round
 * belly: with 0.65 H, the right elbow went 6.4 cm into the belly at rest, and the arm lay flat on
 * it with a crease at the shoulder (`pnpm hold-fit bassist --sets lift,rest,lower`), and with
 * 1.0 H, 2.9 cm. In the lift and the lowering, the tip turns from down to the left and the front,
 * through (-0.5, -0.5, -1) in the middle of the move, the short way to the strings. With
 * (0.3, 0, -1), the tip turned to the front first, and it stayed 52° or more from its playing
 * line over the first 0.4 of the move.
 *
 * In pizzicato, the right paw comes up from the side, right of the strings (`pluckSide`), and
 * the bow tip points down and forward (`pizzicatoTip`): with the tip down, the bow went 17.6 cm
 * into the belly, and with the tip up, the right forearm twisted 96°. The tip points as far
 * forward as down, (0.2, -1, -1): with the tip (0.5, -1, -0.6), the stick swept up through the
 * mouth in a change to pizzicato of `boulanger-matin` at 231.88 s, up to 15.8 cm deep.
 *
 * The paw turns and the elbow axis turns of the hand rig keep each part of each arm at most 40°
 * of roll or twist in the bowing, the rest, and the moves (`assets/models/hippo/README.md`, "Arm
 * twist"). In pizzicato, the right upper arm and forearm each take about 62°. The bow paw bends 24.94° off the forearm (`pawBendR`), as a bassist holds the French
 * bow "as if the hand is resting by the side" (`docs/reference/string-technique.md`, section 2.1).
 * The bow hand turns in the plane of its palm around the grip on the stick, so that the forearm
 * keeps 26° in that plane (`stickTurnR`). The far side of the stick for the roll of the bow hand
 * lies at 30° (`farSideR`).
 */
const HIPPO_HOLD = {
  ...BOWED_HOLDS.contrabass,
  lean: 8 * MathUtils.DEG2RAD,
  reach: 56 * MathUtils.DEG2RAD,
  reachL: 34 * MathUtils.DEG2RAD,
  stringTurn: 4 * MathUtils.DEG2RAD,
  soundingPoint: [0.3, 0.3],
  frogHair: 0.12,
  stopStart: 0.15,
  gapL: 0.029859,
  restPlace: 0.3,
  poleL: [-1, -0.3, 0],
  elbowPerString: 2 * MathUtils.DEG2RAD,
  poleR: [1, -0.7, 0.2],
  poleTipR: [1, -0.7, 0.2],
  polePizzicato: [1.5, 0.4, -0.75],
  pizzicatoTip: [0.2, -1, -1],
  pluckSide: 0.477746,
  stopEnd: 0.9,
  farSideR: 30 * MathUtils.DEG2RAD,
  pawBendR: 24.94 * MathUtils.DEG2RAD,
  stickTurnR: { forearm: 26 * MathUtils.DEG2RAD, most: 90 * MathUtils.DEG2RAD },
  restPoleR: [0.3, -1, 0.5],
  restPoleL: [-1, -0.3, 0],
  restBow: {
    lap: { along: 1, offset: [1, 0.5, -0.2] },
    tip: [0.2, -1, -0.5],
    hair: HANGING_BOW.hair,
    via: { ...UPRIGHT_BOW.via, tip: [-0.5, -0.5, -1], reach: [0.1, 0.5, -0.9] },
  },
  fit: {
    gap: 0.23,
    left: 12 * MathUtils.DEG2RAD,
    back: 24 * MathUtils.DEG2RAD,
    turn: 16 * MathUtils.DEG2RAD,
    side: -0.26,
  },
} as const satisfies BowedHold;

/**
 * The hold of the violin of the rabbit: the shoulder hold ({@link SHOULDER_HOLD}) with the left
 * elbow of the Tripo P2 hand rig (design 4.4, 5.3). In the play, the left elbow comes in under
 * the violin, down, out, and forward, (-1.3, -1, -0.5), as a real violinist swings the
 * left elbow under the instrument (`docs/reference/string-technique.md`, section 1.10). At rest, the left
 * elbow points out, down, and a little back, (-1, -0.9, -0.2). The two elbows and the rest turn
 * move a part of the turn of the left paw from the forearm to the upper arm.
 *
 * The violin lies about level, as a real player holds it (`docs/reference/string-technique.md`,
 * section 1.10): the top plate turns 25° toward up (`violinTurn(-20, 5, 25)`), so that it tilts
 * only 25° down toward the right. With the 50° of the chin hold, the violin read as upright on the
 * chest, and the bow at the frog stood up beside the face. The violin sits 0.01 H higher and
 * 0.03 H further left than in the shoulder hold, the head turns only 3° down onto it
 * (`headDrop`), and the left shoulder bone turns 25° forward (`reachL`). Reason: the head of the
 * fifth Tripo rabbit is wide and low over the shoulders. With the place and the 10° of the
 * shoulder hold, the jaw went 2.1 cm into the violin, and the bow paw 2.0 cm into the cheek
 * (`pnpm pose-depth violinist`). With 5°, the jaw went 2.1 cm into the violin at the end of the
 * lift of `beethoven-6-1` (1.9 cm with 3°). The arms of the body are 1.28 times longer than the arms of the
 * mesh, and the violin
 * is 0.75 of the violin of the app (`SpeciesParams.violinScale`), so the left paw stops the
 * strings from the nut (`stopRange` 0 to 1), as a violinist in the first position. In the play,
 * the paw holds the neck next to the pegbox, the forearm rises under the neck from the elbow under
 * the violin, and the back of the paw stays near the line of the forearm
 * (`docs/reference/string-technique.md`, section 1.9). With the arms of the mesh and a violin of
 * 0.9, the paw stopped the strings only from 0.64 of the fingerboard, next to the upper bout.
 * The left palm stays 0.1 H off the edge of the fingerboard (`gapL`), because the large paw of
 * the source closes deep around the neck. With the elbow (-0.3, -1, -0.5), the left upper arm went
 * 4.5 cm into the round belly in the play (1.8 cm with this elbow), and with a gap of 0.05 H, the
 * left paw went 1.8 cm into the violin in the lowering of `beethoven-8-4` (1.6 cm with 0.09 H and
 * less than 1.5 cm with 0.1 H, `pnpm hold-fit violinist --sets lift,rest,lower`).
 *
 * From the second position to the fifth position, the left paw tilts 6° further over the neck
 * (`highTilt`), so that the wrist comes up beside the upper bout, as the hand of a real violinist
 * (`docs/reference/string-technique.md`, section 1.5). With no tilt, the smaller paw of the body
 * (the point edit `paw` of its chain) went 1.8 cm into the upper bout in the high positions of
 * `boulanger-matin`, in 13% of its play samples (1.5 cm with the tilt, `pnpm pose-depth
 * violinist --demo boulanger-matin`). A larger gap of the palm (`gapL` 0.12 H) did not change
 * that depth. The tilt also turns the carried violin at the end of a lift to a high position: in
 * one lift sample of `beethoven-7-4`, the violin goes 2.1 cm into the head (1.7 cm with no tilt,
 * 2.2 cm with 10°, and 2.3 cm with 15°).
 *
 * At rest, the rabbit sits as a seated orchestra violinist (`docs/reference/string-technique.md`,
 * section 2.9): the violin stands upright on the lap, the left paw holds its neck, and the right
 * paw holds the bow up with a fist around the frog. The tail end of the violin stands on the top
 * of the left thigh at 0.6 of the way from the hip to the knee, 0.15 H out from the line of the
 * thigh and 0.035 H below the top of the leg there (`rest.lap`), so that the lower end touches the
 * thigh with a gap of 0.2 cm (`pnpm hold-fit violinist`). The scroll leans a little in toward the
 * body and forward, (0.1, 1, -0.1) (`rest.axis`), so that the violin stands on the thigh as on a
 * knee. The left arm holds the violin at its place on the lap (`restArms.L` null): the elbow points
 * out, down, and a little back, (-1.5, -1, 0.3) (`restPoleL`), and the forearm comes level from
 * the side to the neck. With the violin at the hanging left wrist, the arm swung 18° further out
 * than the side of the body, and the violin hung beside the thigh with its lower end 4 cm from the
 * skin. At 0.5 of the way, the lower bout went 1.6 cm into the belly.
 *
 * The left paw holds the neck at 0.3 of the fingerboard (`restPlace`): at 0.45, the large paw
 * went 1.7 cm into the upper bout in the lift (1.0 cm at 0.3). It holds the neck from the outer
 * side, as a seated violinist holds the neck: the back of the paw faces out, the pads face the
 * neck, and the wrist is in line with the forearm. The rest grip is the playing grip turned -20° around the normal of the top plate (`restYawL`), with no roll around the
 * neck (`restRollL`) and no turn in the plane of its palm (`restPawTurnL`). It curls 75° around the
 * neck (`restCurlL`) with the palm on the edge of the fingerboard (`restGapL`): with the palm
 * 0.08 H into the edge, the paw went 1.6 cm into the violin in the lift (1.2 cm on the edge).
 * Thus the paw bends 14° on its wrist (`scratch/paw-grip-probe.ts`), and the neck turns 33° in the
 * paw in a move (`pnpm carry-check violinist`). With the grip turned 45° toward the scroll in the
 * plane of its palm and no roll, the level forearm met a paw that bent 76° on its wrist over the
 * neck, as a hook. With a curl of 85° or more, the faces of the paw fold at rest (`pnpm arm-check
 * violinist`: left folds 16 with 100°, 2 with 75°). At rest, the left forearm goes 1.0 cm into the
 * violin (`pnpm body-clip violinist`, limit 1.4 cm).
 *
 * The right upper arm swings 10° forward and the elbow bends 50° (`restArms`), so that the paw
 * rests at the top of the right thigh near the hip, with the elbow near the side. The paw holds the
 * bow at the frog with the tip up, out, and forward, (0.45, 1, -0.45), as a seated
 * violinist rests the bow pointing up with a fist around the frog
 * (`docs/reference/string-technique.md`, section 2.9). With the tip (0.2, 1, 0.1), the stick stood
 * up in front of the right cheek and the whiskers in the side view.
 * The bow paw grips the stick across the palm, so the stick rises from the thumb side of the
 * closed paw: a tip down twists the right forearm, and a tip straight down twisted it by about
 * 175°. The short arms do not reach the top of the thigh in front of the hip, so the frog end
 * stands beside the thigh. The hair faces the front and in, (-1, 0, -1), so that the right forearm
 * twists 44° at rest (`pnpm hold-fit violinist --sets rest`): with the hair to the back and out,
 * (1, 0, 1), the forearm twisted 8° at rest, but the bow turned about 150° in a move,
 * and the paw flipped early in each lift (`pnpm arm-check violinist`). In the lift and the
 * lowering, the bow tip turns to the left through the front, (-0.8, 0, -0.6), with the hair back
 * and down, (0, -0.5, 1), and the grip moves 0.4 H out, 0.2 H up, and 0.4 H to the front
 * (`restBow.via`), so that the stick comes to the strings from the left, below the chin, as on the
 * cat, and passes in front of the violin. The bow paw twists 44° on its forearm at most in a move
 * (`pnpm arm-check violinist`). With the grip 0.4 H out and 0.15 H to the front only, the stick
 * crossed the violin body in the middle of the lowering, 1.9 cm deep (`pnpm carry-check
 * violinist`). With the grip 0.3 H out and 0.1 H to the front, the right upper arm went 2.3 cm
 * into the belly in a lowering. With the tip out to the right through the front,
 * (0.7, 0.05, -1), and the hair to the front, the bow stood in front of the left cheek in the
 * last quarter of the lift, 5.2 cm from the left eye in the front view (13.1 cm with the tip to
 * the left),
 * and the bow paw twisted 65° in a move. With the tip (0.3, 0.6, -1), the bow tip stood
 * over the right eye in the front view in the middle of the lift, and the stick crossed the mouth
 * in the lowering. With the tip (0.7, 0.3, -1), the tip came to the right eye in the lowering.
 * With the tip (1, 0.2, -0.5), the right paw turned at 17,169°/s in a lowering (limit 3,000,
 * `pnpm arm-check violinist`). In the play of the fifth Tripo rabbit, the left forearm
 * twists 10° and the right forearm 10° (`pnpm hold-fit violinist`, assets/models/rabbit/README.md,
 * "Arm twist").
 *
 * In the middle of the lift and the lowering, the left wrist moves 0.15 H up and 0.15 H to the
 * front (`liftReach`), and the left elbow points out and down, (-1, -1.2, 0) (`liftPoleL`), so
 * that the violin turns the short way: with the elbow of the shoulder hold, the violin left the
 * short arc by 43° (`pnpm carry-check violinist`), and with this elbow by 29°. A move of the wrist
 * further out to the left took the violin less deep into the head at the start of the lowering,
 * but it left the short arc by up to 57°. From the lap, a wrist 0.3 H up took the violin 2.1 cm
 * into the head in the lift (`pnpm hold-fit violinist`, 1.7 cm with 0.15 H in the play).
 *
 * The bow paw turns on the stick (`stickTurnR`), so that the forearm keeps 50° in the plane of the
 * palm, and the visible paw keeps one turn on the bow: the stick stays in the hollow under the
 * curled digits (`SpeciesParams.bowGrip` of the rabbit). With the turn of the body toward the
 * forearm alone (`PAW_TURN`), the paw turned 38° at rest and 38° to 70° in the play (p5 to
 * p95), and the curled digits moved off the stick by up to 3 cm. A fixed turn of the body paw
 * failed the arm gate (folds p95 7 in the lift, and a paw swing of 36° against 20°).
 *
 * The bow slants 10° in the plane of the strings (`slant`), with the tip toward the scroll. With
 * the longer arms, the bow paw reaches the hair from 0.15 m to 0.32 m of 0.38 m (`frogHair`).
 * With the frog end at 0.11 m, the large fingers of the bow paw went 1.9 cm into the top plate
 * (0.9 cm at 0.15 m, `pnpm pose-depth violinist`). With 15°, the stick went up
 * to 2.0 cm into the fur of the left cheek in the play of `mozart-k525` (1.4 cm with 5° and with
 * 10°).
 */
const RABBIT_HOLD = {
  ...SHOULDER_HOLD,
  playShift: [-0.084, -0.08, 0.17],
  playTurn: violinTurn(-20, 5, 25),
  reachL: 25 * MathUtils.DEG2RAD,
  slant: -10 * MathUtils.DEG2RAD,
  headDrop: 3 * MathUtils.DEG2RAD,
  frogHair: 0.15,
  gapL: 0.1,
  stickTurnR: { forearm: 50 * MathUtils.DEG2RAD, most: 40 * MathUtils.DEG2RAD },
  highTilt: 6 * MathUtils.DEG2RAD,
  rest: {
    ...SHOULDER_HOLD.rest,
    axis: [0.1, 1, -0.1],
    lap: { along: 0.6, offset: [-0.15, -0.035, 0] },
  },
  restPlace: 0.3,
  restArms: {
    L: null,
    R: { forward: 10 * MathUtils.DEG2RAD, bend: 50 * MathUtils.DEG2RAD },
  },
  poleL: [-1.3, -1, -0.5],
  restPoleL: [-1.5, -1, 0.3],
  restCurlL: 75 * MathUtils.DEG2RAD,
  restPawTurnL: 0,
  restYawL: -20 * MathUtils.DEG2RAD,
  restGapL: 0,
  liftReach: [0, 0.15, -0.15],
  liftPoleL: [-1, -1.2, 0],
  restBow: {
    ...SHOULDER_HOLD.restBow,
    tip: [0.45, 1, -0.45],
    hair: [-1, 0, -1],
    via: { tip: [-0.8, 0, -0.6], hair: [0, -0.5, 1], reach: [0.4, 0.2, -0.4] },
  },
} as const satisfies BowedHold;

/**
 * The holds of the species that hold a bowed string in their own way, in place of
 * {@link BOWED_HOLDS}: the rabbits and the red foxes hold the violin on the left shoulder, as in
 * `rabbit-views.png`, the cat holds the viola with its own hold, and the dog holds the cello
 * between its knees.
 * The tools change them in memory with `--set '<instrument>@<species>.<path>=<value>'`
 * (`tools/hold-sets.ts`).
 */
export const SPECIES_HOLDS: Partial<
  Record<SpeciesId, Partial<Record<BowedInstrument, BowedHold>>>
> = {
  rabbit: { violin: RABBIT_HOLD },
  'fox-red': { violin: FOX_HOLD },
  cat: { viola: CAT_HOLD },
  dog: { cello: DOG_HOLD },
  hippo: { contrabass: HIPPO_HOLD },
  wolf: { violin: WOLF_VIOLIN_HOLD },
};

/**
 * Gives the hold of a bowed string for a species: its own hold, or the hold of
 * {@link BOWED_HOLDS}.
 *
 * @param species The species of the player.
 * @param instrument The instrument.
 * @returns The hold.
 */
export function holdOf(species: SpeciesId, instrument: BowedInstrument): BowedHold {
  return SPECIES_HOLDS[species]?.[instrument] ?? BOWED_HOLDS[instrument];
}

/**
 * The rest pose of the violin and the viola of a soloist who stands (design 5.2): the left hand
 * holds the instrument at the left side, with the scroll forward and a little up, and the top plate
 * out. The bow hangs from the right hand. With the scroll up, the body of the instrument hangs
 * below the hanging hand, and it goes 0.05 m (violin) to 0.12 m (viola) into the floor.
 */
const STANDING_REST = { axis: [0, 0.15, -1], top: [-1, 0, 0] } as const satisfies {
  readonly axis: Vec3;
  readonly top: Vec3;
};

/** The step of the search for the reached part of the bow hair, in meters. */
const BOW_STEP = 0.005;

const BONES = {
  spine: boneIndex('spine'),
  chest: boneIndex('chest'),
  instrument: boneIndex('instrument'),
  handL: boneIndex('handL'),
  fingersL: boneIndex('fingersL'),
  handR: boneIndex('handR'),
  bow: boneIndex('bow'),
} as const;

/**
 * The points of a bowed string player in the bind pose, in the model axes, that the pose needs
 * at each frame.
 */
export interface BowedRig {
  readonly hold: BowedHold;
  /** The bind position of the `instrument` bone, and the index and bind position of its parent. */
  readonly pivot: Vec3;
  readonly parent: number;
  readonly parentBind: Vec3;
  /** The bind positions of the `spine` and the `chest` bones. */
  readonly spineBind: Vec3;
  readonly chestBind: Vec3;
  /** The point on the strings where the bow plays in the model. */
  readonly contact: Vec3;
  /** The length of the strings from the bridge to the nut. */
  readonly stringLength: number;
  /** The place of {@link BowedRig.contact} as a share of the string length from the bridge. */
  readonly contactShare: number;
  /** The unit direction from the tail end to the scroll. */
  readonly axis: Vec3;
  /** The unit normal of the top plate, to the strings. */
  readonly top: Vec3;
  /** The unit direction across the strings to the side of the bow tip. */
  readonly across: Vec3;
  /** The unit direction across the strings to which the left fingers tilt. */
  readonly fingers: Vec3;
  /** The start of the target `fingerboard`: the nut, on the strings. */
  readonly nut: Vec3;
  /** The vector of the target `fingerboard`, from the nut to the end of the fingerboard. */
  readonly neck: Vec3;
  /** The `fingersL` bone, from the `handL` bone. */
  readonly knuckles: Vec3;
  /** The middle of the left finger block, from the `fingersL` bone. */
  readonly fingerBlock: Vec3;
  /** The depth of the pads of the left paw below its bones (`pawPads()` of `pose/girth.ts`). */
  readonly padsL: PawPads;
  /** The half width of the fingerboard at the nut and at its end, in meters. */
  readonly boardHalf: readonly [nut: number, end: number];
  /** The point on the strings above which the right hand plucks. */
  readonly pluck: Vec3;
  /** The start of the bow hair at the frog, from the `bow` bone at the grip. */
  readonly hairStart: Vec3;
  /** The `bow` bone at the grip, from the `handR` bone. */
  readonly grip: Vec3;
  /** The unit direction of the stick from the frog to the tip, in the bind pose. */
  readonly stick: Vec3;
  /** The length of the right forearm, from the elbow to the wrist. */
  readonly forearm: number;
  readonly hairLength: number;
  /** The rotation that turns the bow axes (along the hair, to the strings) to the bind pose. */
  readonly bowAlign: Quat;
  readonly armL: ArmRig;
  readonly armR: ArmRig;
  /**
   * The bind of the left paw of the body, from which its twist on the forearm counts
   * (`bodyPawTwist()` of `models/body-rig.ts`): the lift of a violin or a viola keeps the twist
   * between -π and π on its way.
   */
  readonly pawBindL: PawBind;
  /** The rotation of the `instrument` bone in the rest pose, relative to its parent. */
  readonly restRotation: Quat;
  /**
   * The rotation of the `instrument` bone in the middle of the lift and of the lowering, relative
   * to its parent (`BowedHold.carryVia`), or `null` for no via and for a soloist who stands.
   */
  readonly carryVia: Quat | null;
  /** The move of the instrument while the player plays, in meters (`BowedHold.playShift`). */
  readonly playShift: Vec3;
  /** The move of the plucking palm toward the frog side, in meters (`BowedHold.pluckSide`). */
  readonly pluckSide: number;
  /**
   * The free space between the left palm of the rest grip and the fingerboard, in meters
   * (`BowedHold.restGapL`).
   */
  readonly restGapL: number;
  /**
   * The free space between the left palm and the fingerboard, in meters: the gap of
   * {@link BowedHold.gapL} with the rule of the girth ({@link BowedHold.girthFit}).
   */
  readonly gapL: number;
  /** The place of the `instrument` bone in the rest pose, in the model axes. */
  readonly restPivot: Vec3;
  /**
   * The place of the left fingers on the target `fingerboard` that sets the place of a violin or
   * a viola at rest and in the moves: 0 at the nut, 1 at the end of the fingerboard. It is the
   * rest place of the hold before the rule of the wrist clearance (`BowedHold.wristFit`, design
   * 5.3). The paw holds the neck at `BowedHold.restPlace`, and the instrument keeps its rest place
   * and its path in the moves.
   */
  readonly restCarryPlace: number;
  /**
   * The move of the instrument in the middle of the lift and of the lowering, in meters, in the
   * axes of the root (`BowedHold.liftReach`).
   */
  readonly liftReach: Vec3;
  /** The direction to which the right elbow points in the rest pose, in the axes of the root. */
  readonly restPoleR: Vec3;
  /** The direction to which the left elbow points in the rest pose, in the axes of the chest. */
  readonly restPoleL: Vec3;
  /**
   * The lift of each shoulder bone up and out in each pose, in radians, by the rule of the round
   * free arms (`shoulderLift()`, design 5.3): 0 for a hold with no rule and for a thin body.
   */
  readonly shoulderLift: readonly [left: number, right: number];
  /** The bow in the rest pose: the place of the `bow` bone and its rotation, in the model axes. */
  readonly restBow: {
    /** The place of the `bow` bone: the grip on the stick. */
    readonly grip: Vec3;
    /** The rotation of the `bow` bone from the bind pose. */
    readonly rotation: Quat;
    /**
     * The bow in the middle of the lift and of the lowering ({@link BowVia}): the rotation of the
     * `bow` bone from the bind pose, and the move of the grip in meters, in the model axes.
     * `null` mixes the rest bow and the playing bow directly.
     */
    readonly via: { readonly rotation: Quat; readonly reach: Vec3 } | null;
  };
  /** The part of the bow hair that the bow arm reaches on all strings (design 5.3). */
  readonly bowRange: BowRange;
  /**
   * False when the bow arm reaches no place of the hair on all strings. Then
   * {@link BowedRig.bowRange} is the 0.04 m around the nearest place, and the bow shows nearly no
   * stroke. The probe tools warn about such a hold (`bowWarning()` of `tools/bow-warning.ts`).
   */
  readonly bowReached: boolean;
  /**
   * The part of the target `fingerboard` that the left arm reaches, from 0 at the nut to 1 at the
   * end (design 5.3). The places of the notes map into it.
   */
  readonly stopRange: readonly [low: number, high: number];
}

/** The points of a rig before its ranges. */
export type RigPoints = Omit<BowedRig, 'bowRange' | 'bowReached' | 'stopRange'>;

/**
 * Finds a target of an instrument.
 *
 * @param model The player model.
 * @param kind The kind of the target.
 * @returns The target.
 * @throws Error if the instrument has no target of the kind.
 */
function targetOf(model: PlayerModel, kind: PlayTargetKind): PlayTarget {
  const target = model.instrument.targets.find((t) => t.kind === kind);
  if (!target) {
    throw new Error(`The ${model.instrument.id} has no target "${kind}".`);
  }
  return target;
}

/**
 * Gives a unit vector normal to an axis, on the side of a preferred direction.
 *
 * @param v A vector normal to the axis.
 * @param prefer The preferred side.
 * @returns `v` or `-v`, as a unit vector.
 */
function toSide(v: Vector3, prefer: Vec3): Vec3 {
  const unit = v.clone().normalize();
  return toVec3(unit.dot(new Vector3(...prefer)) < 0 ? unit.negate() : unit);
}

/**
 * Makes the frames of the torso in the playing pose with no idle motion: the bind pose with the
 * lean of the hold. The reach searches of the rig and `pnpm hold-reach` use them.
 *
 * @param rig The points of the player.
 * @returns The frames.
 */
export function playingFrames(rig: RigPoints): TorsoFrames {
  const lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -rig.hold.lean);
  const spine = new Vector3(...rig.spineBind);
  return {
    root: { rotation: new Quaternion(), position: new Vector3() },
    chest: {
      rotation: lean,
      position: new Vector3(...rig.chestBind).sub(spine).applyQuaternion(lean).add(spine),
    },
  };
}

/** The reached part of the bow hair of a rig ({@link bowRangeOf}). */
interface BowReach {
  /** The longest reached part of the hair, in meters from the frog end. */
  readonly range: BowRange;
  /** False when the arm reaches no place, and the range is the part around the nearest place. */
  readonly reached: boolean;
}

/**
 * Finds the part of the bow hair that the bow arm reaches on all strings in the playing pose, from
 * the frog hair of the hold (`BowedHold.frogHair`) on. A small player cannot reach the tip of a
 * long bow.
 *
 * A hold whose bow hand turns on the stick (`BowedHold.stickTurnR`) takes the hand of the pose
 * (`steadyHand()` of `pose/bowed.ts`), at the sounding point of the hold in piano and in forte
 * (`BowedHold.soundingPoint`). The turn and the further rolls move the wrist, and the sounding
 * point of the hippo lies 0.19 m from the contact point of the model. With one roll of the bind
 * grip at the contact point of the model, the search gave the dog 0.10 m of hair near the tip and
 * the hippo no place, and the arms of the pose reach 0.17 m and 0.01 m. Each other hold keeps
 * that search.
 *
 * @param rig The points of the player.
 * @returns The longest reached part of the hair. If the arm reaches no part, the 0.04 m around
 *   the nearest place, with `reached` false.
 */
function bowRangeOf(rig: RigPoints): BowReach {
  const frames = playingFrames(rig);
  const { place, strings, bow: placed, hand } = createBowPlaces();
  const tilted = { grip: new Vector3(), rotation: new Quaternion() };
  instrumentAt(rig, frames, 1, place);
  const keep = rig.hold.stickTurnR;
  // The contact points of the search: the sounding point in piano and in forte for the hand of
  // the pose, else the contact point of the model.
  const contacts = (keep ? [0, 1] : []).map((loudness) =>
    soundingPointAt(rig, loudness, stringsAt(rig, place, strings)).contact.clone(),
  );
  stringsAt(rig, place, strings);
  if (!keep) {
    contacts.push(strings.contact.clone());
  }
  const pole = new Vector3(...rig.hold.poleR).applyQuaternion(frames.chest.rotation);
  const shoulder = poseShoulder(
    rig.armR,
    frames.chest,
    rig.chestBind,
    shoulderTurn(rig, 1, new Quaternion()),
  );
  // The hand rolls so that its back points to the elbow of the hold, as in the pose.
  const wristAt = (contact: Vector3, string: number, at: number): Vector3 => {
    strings.contact.copy(contact);
    heldBowAt(rig, strings, string, at, 0, tilted, placed);
    if (keep) {
      return steadyHand(rig, placed, shoulder, pole, hand).wrist;
    }
    const wrist = gripHand(rig, placed, 0, hand).wrist;
    const { elbow } = solveArm(rig.armR.bind, shoulder.position, shoulder.rotation, wrist, pole);
    return gripHand(rig, placed, rollToward(rig, placed, elbow), hand).wrist;
  };
  const reach = rig.armR.reach;
  const free = rig.hold.freeHair;
  const frog = Math.max(free, rig.hold.frogHair);
  const end = rig.hairLength - free;
  // The places of the search: each step from the frog, and the end of the hair last, so that the
  // search also tests the tip. With the steps alone, the hair of the cat ends 4.9 mm after the
  // last step, and its bow stops there although the arm reaches the end.
  const places: number[] = [];
  for (let bow = frog; bow < end - 1e-9; bow += BOW_STEP) {
    places.push(bow);
  }
  places.push(end);
  let best: [number, number] | null = null;
  let start = -1;
  let nearest = frog;
  let nearestDistance = Infinity;
  let previous = frog;
  for (const [k, bow] of places.entries()) {
    let distance = 0;
    for (const contact of contacts) {
      distance = Math.max(
        distance,
        wristAt(contact, 0, bow).distanceTo(shoulder.position),
        wristAt(contact, 3, bow).distanceTo(shoulder.position),
      );
    }
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = bow;
    }
    const reached = distance <= reach;
    if (reached && start < 0) {
      start = bow;
    }
    if (start >= 0 && (!reached || k === places.length - 1)) {
      const stop = reached ? bow : previous;
      if (!best || stop - start > best[1] - best[0]) {
        best = [start, stop];
      }
      start = -1;
    }
    previous = bow;
  }
  return best
    ? { range: best, reached: true }
    : { range: [Math.max(0, nearest - 0.02), nearest + 0.02], reached: false };
}

/** The step of the search for the reached part of the fingerboard. */
const STOP_STEP = 0.01;

/**
 * Finds the part of the fingerboard that the left arm reaches in the playing pose, from the start
 * of the hold (`BowedHold.stopStart`) up to its end (`BowedHold.stopEnd`). The neck of a
 * contrabass goes high above the shoulder, so a small
 * player cannot reach the nut.
 *
 * @param rig The points of the player.
 * @returns The longest reached part, from 0 at the nut to 1 at the end. If the arm reaches no
 *   place, the place nearest to the shoulder.
 */
function stopRangeOf(rig: RigPoints): readonly [low: number, high: number] {
  const frames = playingFrames(rig);
  const { place, strings } = createBowPlaces();
  instrumentAt(rig, frames, 1, place);
  stringsAt(rig, place, strings);
  const shoulder = poseShoulder(
    rig.armL,
    frames.chest,
    rig.chestBind,
    shoulderTurnL(rig, 1, new Quaternion()),
  ).position;
  const hand = { wrist: new Vector3(), rotation: new Quaternion() };
  let best: [number, number] | null = null;
  let start = -1;
  let nearestDistance = Infinity;
  const grip = {
    curl: stopCurl(rig.hold, 0, 0),
    tilt: 0,
    turn: rig.hold.turnL,
    gap: rig.gapL,
  };
  const first = Math.round(rig.hold.stopStart / STOP_STEP);
  const steps = Math.round(rig.hold.stopEnd / STOP_STEP);
  let nearest = first * STOP_STEP;
  for (let k = first; k <= steps; k++) {
    const stop = k * STOP_STEP;
    const distance = stopHandAt(
      rig,
      place,
      strings,
      stop,
      grip,
      MIDDLE_FINGER,
      hand,
    ).wrist.distanceTo(shoulder);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = stop;
    }
    const reached = distance <= rig.armL.reach;
    if (reached && start < 0) {
      start = stop;
    }
    if (start >= 0 && (!reached || k === steps)) {
      const end = reached ? stop : stop - STOP_STEP;
      if (!best || end - start > best[1] - best[0]) {
        best = [start, end];
      }
      start = -1;
    }
  }
  return best ?? [nearest, nearest];
}

/**
 * Gives the place of the `instrument` bone in the rest pose (design 5.2), in the model axes.
 *
 * @param model The player model.
 * @param hold The hold of the instrument.
 * @param atSide True when the left hand holds the instrument at the side in the rest pose.
 * @param pivot The bind position of the `instrument` bone.
 * @param playShift The move of the instrument while the player plays, in meters.
 * @returns The place on the left thigh, the bind place for an instrument at the side (the rest
 *   at the side moves it later), or the playing place for an instrument on the floor.
 */
function restPivotOf(
  model: PlayerModel,
  hold: BowedHold,
  atSide: boolean,
  pivot: Vec3,
  playShift: Vector3,
): Vec3 {
  if (!hold.rest) {
    return toVec3(new Vector3(...pivot).add(playShift));
  }
  return atSide ? pivot : lapPoint(model, 'L', hold.rest.lap);
}

/**
 * Finds the points of a bowed string player that the pose needs.
 *
 * @param model A player with a violin, a viola, a cello, or a contrabass.
 * @param instrument The instrument of the model.
 * @param given The hold of the instrument. The stage uses the hold of {@link BOWED_HOLDS}. A hold
 *   with a fit takes the place of the cello from the body (`BowedHold.fit`).
 * @returns The rig.
 * @throws Error if the instrument has no bow or no target of a bowed string.
 */
export function bowedRig(
  model: PlayerModel,
  instrument: BowedInstrument,
  given: BowedHold = BOWED_HOLDS[instrument],
): BowedRig {
  const floor = given.fit ? { ...given, ...fitCelloPlace(model, given.fit) } : given;
  const placedHold = floor.chinFit
    ? { ...floor, ...fitViolinPlace(model, floor.chinFit, floor.playTurn) }
    : floor;
  const hold = wristRest(model, placedHold);
  const { positions, parents } = model.skeleton;
  const at = (bone: number): Vec3 => positions[bone] ?? [0, 0, 0];
  const pieceRotation = (bone: 'instrument' | 'bow'): Quaternion => {
    const placed = model.pieces.find((p) => p.piece.bone === bone);
    if (!placed) {
      throw new Error(`The ${instrument} has no piece on the bone "${bone}".`);
    }
    return new Quaternion(...placed.at.rotation);
  };
  const placed = (bone: 'instrument' | 'bow', point: Vec3): Vector3 =>
    new Vector3(...placePoint(model.pieces, { bone, at: point }));
  const contactTarget = targetOf(model, 'bow-contact');
  const board = targetOf(model, 'fingerboard');
  const hair = targetOf(model, 'bow-hair');

  const contact = placed('instrument', contactTarget.from);
  // The model of each bowed string is the violin model at its scale.
  const contactShare = (VIOLIN.bowContact - VIOLIN.bridge) / (VIOLIN.nut - VIOLIN.bridge);
  const top = new Vector3(...contactTarget.normal)
    .applyQuaternion(pieceRotation('instrument'))
    .normalize();
  const nut = placed('instrument', board.from);
  const neckEnd = placed('instrument', board.to);
  const neck = neckEnd.clone().sub(nut);
  // The model of each bowed string is the violin model at its scale.
  const boardScale = neck.length() / (VIOLIN.nut - VIOLIN.fingerboardEnd);
  const axis = neck.clone().negate().normalize();
  const hairFrom = placed('bow', hair.from);
  const hairTo = placed('bow', hair.to);
  const hairAxis = hairTo.clone().sub(hairFrom).normalize();
  const hairNormal = new Vector3(...hair.normal).applyQuaternion(pieceRotation('bow')).normalize();

  const parent = parents[BONES.instrument] ?? 0;
  const atSide = model.support === 'stand' && hold.rest !== null;
  const lapRest = atSide ? STANDING_REST : hold.rest;
  const restRotation = new Quaternion();
  const bindTurn = setFromBasis(new Quaternion(), axis, top).invert();
  const turnTo = (
    turn: { readonly axis: Vec3; readonly top: Vec3 },
    out: Quaternion,
  ): Quaternion => {
    const toAxis = new Vector3(...turn.axis).normalize();
    const toTop = new Vector3(...turn.top);
    toTop.addScaledVector(toAxis, -toTop.dot(toAxis)).normalize();
    return setFromBasis(out, toAxis, toTop).multiply(bindTurn);
  };
  if (lapRest) {
    turnTo(lapRest, restRotation);
  } else {
    // An instrument on the floor rests at its playing place.
    restRotation.fromArray(hold.playTurn);
  }
  const restBow = hold.restBow;
  const bowBind = setFromBasis(new Quaternion(), hairAxis, hairNormal).invert();
  const bowRotation = (tip: Vec3, side: Vec3): Quat => {
    const t = new Vector3(...tip).normalize();
    const n = new Vector3(...side);
    n.addScaledVector(t, -n.dot(t)).normalize();
    return toQuat(setFromBasis(new Quaternion(), t, n).multiply(bowBind));
  };
  const via = restBow.via;
  const strings = new Vector3().crossVectors(top, axis);
  const h = model.body.headHeight;
  const playShift = new Vector3(...hold.playShift).multiplyScalar(h);
  const pivot = at(BONES.instrument);
  const rig: RigPoints = {
    hold,
    pivot,
    parent,
    parentBind: at(parent),
    spineBind: at(BONES.spine),
    chestBind: at(BONES.chest),
    contact: toVec3(contact),
    stringLength: contact.distanceTo(nut) / (1 - contactShare),
    contactShare,
    axis: toVec3(axis),
    top: toVec3(top),
    across: toSide(strings, hold.tip),
    fingers: toSide(strings, hold.fingers),
    nut: toVec3(nut),
    neck: toVec3(neck),
    knuckles: toVec3(new Vector3(...at(BONES.fingersL)).sub(new Vector3(...at(BONES.handL)))),
    fingerBlock: toVec3(
      new Vector3(...model.body.fingerBlockL).sub(new Vector3(...at(BONES.fingersL))),
    ),
    padsL: pawPads(model, 'L'),
    boardHalf: [(FINGERBOARD.nutWidth / 2) * boardScale, (FINGERBOARD.endWidth / 2) * boardScale],
    pluck: toVec3(contact.clone().sub(neckEnd).multiplyScalar(hold.pluckPlace).add(neckEnd)),
    hairStart: toVec3(hairFrom.clone().sub(new Vector3(...at(BONES.bow)))),
    grip: toVec3(new Vector3(...at(BONES.bow)).sub(new Vector3(...at(BONES.handR)))),
    stick: toVec3(hairAxis),
    forearm: new Vector3(...at(BONES.handR)).distanceTo(new Vector3(...at(boneIndex('forearmR')))),
    hairLength: hairTo.distanceTo(hairFrom),
    bowAlign: toQuat(setFromBasis(new Quaternion(), hairAxis, hairNormal).invert()),
    armL: armRig(model, 'L'),
    armR: armRig(model, 'R'),
    pawBindL: pawBindOf(model.bodyRig.arms.L),
    restRotation: toQuat(restRotation),
    carryVia: hold.carryVia && !atSide ? toQuat(turnTo(hold.carryVia, new Quaternion())) : null,
    playShift: toVec3(playShift),
    pluckSide: hold.pluckSide * h,
    restGapL: hold.restGapL * h,
    gapL: hold.gapL * h + girthGap(model, hold),
    restPivot: restPivotOf(model, hold, atSide, pivot, playShift),
    restCarryPlace: placedHold.restPlace,
    liftReach: toVec3(new Vector3(...hold.liftReach).multiplyScalar(model.body.headHeight)),
    restPoleR: hold.restPoleR,
    restPoleL: hold.restPoleL,
    shoulderLift: [0, 0],
    restBow: {
      grip: restBow.forearm
        ? forearmGrip(model, restBow.forearm)
        : lapPoint(model, 'R', restBow.lap),
      rotation: bowRotation(restBow.tip, restBow.hair),
      via: via
        ? {
            rotation: bowRotation(via.tip, via.hair),
            reach: toVec3(new Vector3(...via.reach).multiplyScalar(model.body.headHeight)),
          }
        : null,
    },
  };
  const standBow = hold.standBow ? bowRotation(hold.standBow.tip, hold.standBow.hair) : null;
  const standVia = hold.standBow?.via;
  const rest = atSide
    ? standingRest(
        model,
        rig,
        standBow,
        standVia
          ? {
              rotation: bowRotation(standVia.tip, standVia.hair),
              reach: toVec3(new Vector3(...standVia.reach).multiplyScalar(model.body.headHeight)),
            }
          : null,
      )
    : hold.restArms && hold.restPawTurnL !== null
      ? armRest(model, rig, hold.restArms)
      : rig;
  const round = liftShoulders(model, roundElbows(model, rest));
  const bow = bowRangeOf(round);
  return { ...round, bowRange: bow.range, bowReached: bow.reached, stopRange: stopRangeOf(round) };
}

/**
 * Gives the further gap of the left paw of a thicker body off the neck by the rule of the grip
 * clearance from the girth ({@link BowedHold.girthFit}, design 5.3): the girth of the left paw of
 * the body over the girth of the body that the hold fits. A paw with the same girth or less gets
 * no further gap.
 *
 * @param model The player model.
 * @param hold The hold.
 * @returns The further gap, in meters: 0 for a hold with no rule.
 */
function girthGap(model: PlayerModel, hold: BowedHold): number {
  const fit = hold.girthFit;
  if (fit === null) {
    return 0;
  }
  return Math.max(0, pawGirth(model, 'L') - fit);
}

/**
 * Moves the rest grip of the left paw of a thicker wrist toward the nut by the rule of the wrist
 * clearance from the girth ({@link BowedHold.wristFit}, design 5.3): the girth of the wrist end
 * of the left forearm, as a share of the length of the fingerboard, over the girth of the body
 * that the hold fits sets the share of the way from the rest place of the hold to the rest place
 * of the rule. A wrist with the same share or less keeps the rest place of the hold.
 *
 * @param model The player model.
 * @param hold The hold.
 * @returns The hold with the rest place of the body, or `hold` for a hold with no rule.
 */
function wristRest(model: PlayerModel, hold: BowedHold): BowedHold {
  const fit = hold.wristFit;
  if (fit === null) {
    return hold;
  }
  const board = targetOf(model, 'fingerboard');
  const end = (at: Vec3): Vector3 =>
    new Vector3(...placePoint(model.pieces, { bone: 'instrument', at }));
  const share = wristGirth(model, 'L') / end(board.from).distanceTo(end(board.to));
  const over = MathUtils.clamp((share - fit.girth) / fit.full, 0, 1);
  return { ...hold, restPlace: MathUtils.lerp(hold.restPlace, fit.restPlace, over) };
}

/**
 * Turns the elbows of a round body out by the rule of the round free arms
 * ({@link BowedHold.roundArms}, design 5.3): each elbow of the hold and of the rest. The paws keep
 * their places, so only the elbows move.
 *
 * @param model The player model.
 * @param rig The points of the player.
 * @returns The points, with the turned elbows, or `rig` for a hold with no rule.
 */
function roundElbows(model: PlayerModel, rig: RigPoints): RigPoints {
  const { hold } = rig;
  if (hold.roundArms === null) {
    return rig;
  }
  const turnL = elbowOutTurn(model, rig.armL, hold.roundArms);
  const turnR = elbowOutTurn(model, rig.armR, hold.roundArms);
  const left = (pole: Vec3): Vec3 => turnPoleOut(pole, turnL, 'L');
  const right = (pole: Vec3): Vec3 => turnPoleOut(pole, turnR, 'R');
  return {
    ...rig,
    hold: {
      ...hold,
      poleL: left(hold.poleL),
      liftPoleL: hold.liftPoleL && left(hold.liftPoleL),
      poleR: right(hold.poleR),
      poleTipR: right(hold.poleTipR),
      polePizzicato: right(hold.polePizzicato),
    },
    restPoleL: left(rig.restPoleL),
    restPoleR: right(rig.restPoleR),
  };
}

/**
 * Lifts the shoulders of a round body by the rule of the round free arms
 * ({@link BowedHold.roundArms}, design 5.3), in each pose. The paws keep their places, so the
 * joints go up, and the upper arms turn less against the shoulders.
 *
 * @param model The player model.
 * @param rig The points of the player.
 * @returns The points, with the lifts, or `rig` for a hold with no rule.
 */
function liftShoulders(model: PlayerModel, rig: RigPoints): RigPoints {
  const fit = rig.hold.roundArms;
  if (fit === null) {
    return rig;
  }
  return {
    ...rig,
    shoulderLift: [shoulderLift(model, rig.armL, fit), shoulderLift(model, rig.armR, fit)],
  };
}

/**
 * Gives the grip of a bow at rest at the end of the right forearm: from the elbow of the bind
 * pose, along a direction, by the length of the forearm and of the paw to the middle of the palm.
 * The upper arm then hangs as in the bind pose, so its twist and its folds stay near the bind on
 * each body, and the rest elbow stays near the play elbow (design 5.2, 5.3).
 *
 * @param model The player model.
 * @param direction The direction of the forearm, in the model axes.
 * @returns The grip, in the model axes.
 */
function forearmGrip(model: PlayerModel, direction: Vec3): Vec3 {
  const at = (bone: 'forearmR' | 'handR'): Vector3 =>
    new Vector3(...(model.skeleton.positions[boneIndex(bone)] ?? [0, 0, 0]));
  const elbow = at('forearmR');
  const wrist = at('handR');
  const length = elbow.distanceTo(wrist) + wrist.distanceTo(new Vector3(...model.body.palmR));
  return toVec3(elbow.addScaledVector(new Vector3(...direction).normalize(), length));
}

/**
 * Gives the rest pose of a violin or a viola on the lap from the hanging arms of the body (design
 * 5.2, `BowedHold.restArms`): each arm hangs out to the side until it clears the body, with its own
 * forward swing and elbow bend (`hangingArm()`). The instrument moves from its place on the thigh
 * so that the left paw holds its neck in the rest grip at the hanging wrist, and the right paw
 * holds the bow in its rest turn at the hanging wrist. A rest grip nearer to the nut by the rule of
 * the wrist clearance (`BowedHold.wristFit`) keeps the place of the instrument of the rest place
 * before the rule (`RigPoints.restCarryPlace`), and the left paw moves up the neck from the
 * hanging wrist. With no left angles, the instrument stays at its place on the thigh, and the left
 * elbow keeps `restPoleL`.
 *
 * @param model The player model.
 * @param rig The points of the player, with the rest place on the thigh.
 * @param arms The angles of each arm.
 * @returns The points, with the rest places of the instrument and the bow and the rest elbows.
 */
function armRest(
  model: PlayerModel,
  rig: RigPoints,
  arms: NonNullable<BowedHold['restArms']>,
): RigPoints {
  const hangR = hangingArm(model, rig.armR, arms.R);
  const wristR = new Vector3(...rig.armR.bind.shoulder).add(new Vector3(...hangR.wrist));
  const bowHand = new Quaternion(...rig.restBow.rotation);
  const left = arms.L ? leftHangRest(model, rig, arms.L) : null;
  return {
    ...rig,
    restPivot: left?.restPivot ?? rig.restPivot,
    restPoleL: left?.restPoleL ?? rig.restPoleL,
    restPoleR: hangR.pole,
    restBow: {
      ...rig.restBow,
      grip: toVec3(new Vector3(...rig.grip).applyQuaternion(bowHand).add(wristR)),
    },
  };
}

/**
 * Gives the rest place of an instrument at the hanging left wrist (`armRest()`): the instrument
 * moves from its place on the thigh so that the left paw holds its neck in the rest grip at the
 * wrist.
 *
 * @param model The player model.
 * @param rig The points of the player, with the rest place on the thigh.
 * @param angles The angles of the left arm.
 * @returns The rest pivot of the instrument and the rest pole of the left elbow.
 */
function leftHangRest(
  model: PlayerModel,
  rig: RigPoints,
  angles: HangAngles,
): Pick<RigPoints, 'restPivot' | 'restPoleL'> {
  const hangL = hangingArm(model, rig.armL, angles);
  const { place, strings } = createBowPlaces();
  instrumentAt(rig, bindFrames(rig), 0, place);
  stringsAt(rig, place, strings);
  const hand = restHandAt(
    rig,
    place,
    strings,
    { wrist: new Vector3(), rotation: new Quaternion() },
    rig.restCarryPlace,
  );
  const wristL = new Vector3(...rig.armL.bind.shoulder).add(new Vector3(...hangL.wrist));
  return {
    restPivot: toVec3(new Vector3(...rig.restPivot).add(wristL.sub(hand.wrist))),
    restPoleL: hangL.pole,
  };
}

/**
 * Gives the frames of the torso in the bind pose.
 *
 * @param rig The points of the player.
 * @returns The frames of the root and of the chest, with no turn.
 */
function bindFrames(rig: RigPoints): TorsoFrames {
  return {
    root: { rotation: new Quaternion(), position: new Vector3() },
    chest: { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) },
  };
}

/**
 * Gives the rest pose of a soloist who stands (design 5.2): the arms hang a little out to the
 * sides, the left hand holds the instrument at the rest place of the fingers, and the right hand
 * holds the bow at the hanging wrist, as in the bind pose or with the turn of
 * {@link BowedHold.standBow}. The place of the instrument comes from the grip of
 * `RigPoints.restCarryPlace`, as in `armRest()`.
 *
 * @param model The player model.
 * @param rig The points of the player, with the instrument turned for the rest pose.
 * @param standBow The turn of the bow of {@link BowedHold.standBow} in the model axes, or `null`
 *   for the turn of the hanging hand.
 * @param via The bow in the middle of the lift and of the lowering, in the model axes, or `null`
 *   for a direct mix of the hanging bow and the playing bow.
 * @returns The points, with the rest place of the instrument and the bow.
 */
function standingRest(
  model: PlayerModel,
  rig: RigPoints,
  standBow: Quat | null,
  via: BowedRig['restBow']['via'],
): RigPoints {
  const hangL = hangingArm(model, rig.armL);
  const hangR = hangingArm(model, rig.armR);

  // The left hand holds the instrument at the hanging wrist.
  const frames = bindFrames(rig);
  const { place, strings } = createBowPlaces();
  instrumentAt(rig, frames, 0, place);
  stringsAt(rig, place, strings);
  const hand = { wrist: new Vector3(), rotation: new Quaternion() };
  if (rig.hold.restPawTurnL !== null) {
    restHandAt(rig, place, strings, hand, rig.restCarryPlace);
  } else {
    const grip = { curl: stopCurl(rig.hold, 0, 0), tilt: 0, turn: rig.hold.turnL, gap: rig.gapL };
    stopHandAt(rig, place, strings, rig.restCarryPlace, grip, MIDDLE_FINGER, hand);
  }
  const wristL = new Vector3(...rig.armL.bind.shoulder).add(new Vector3(...hangL.wrist));

  // The right hand holds the bow at the hanging wrist, as in the bind pose or with its own turn.
  const bowHand = standBow ? new Quaternion(...standBow) : new Quaternion(...hangR.hand);
  const wristR = new Vector3(...rig.armR.bind.shoulder).add(new Vector3(...hangR.wrist));

  return {
    ...rig,
    restPivot: toVec3(new Vector3(...rig.restPivot).add(wristL.sub(hand.wrist))),
    restPoleR: hangR.pole,
    restPoleL: hangL.pole,
    restBow: {
      grip: toVec3(new Vector3(...rig.grip).applyQuaternion(bowHand).add(wristR)),
      rotation: toQuat(bowHand),
      via,
    },
  };
}
