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
   * {@link BowedHold.fingers}, in the playing pose and the rest pose.
   */
  readonly tiltL: number;
  /**
   * The dip of the left finger block below the plane of the strings, in radians (`stopCurl()`,
   * design 5.3). 0 lays the pads flat on the strings, and a larger dip presses the tips down.
   */
  readonly dipL: number;
  /**
   * The dip of the left finger block in the high positions, in radians, or `null` to keep
   * {@link BowedHold.dipL}. A smaller dip in the high positions keeps the forearm out of the upper
   * bout.
   */
  readonly highDipL: number | null;
  /**
   * The turn of the left paw in the plane of its palm while the player plays, in radians, in place
   * of the turn of the retarget toward the forearm (design 4.4). 0 keeps the knuckles along the
   * neck, and a positive turn points the paw toward the scroll.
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
   * The further tilt of the left hand over the neck from the second position to the fifth position
   * (`docs/reference/string-technique.md`, section 1.5).
   */
  readonly highTilt: number;
  /** The direction to which the right elbow points while the bow plays at the frog. */
  readonly poleR: Vec3;
  /** The direction to which the right elbow points while the bow plays at the tip. */
  readonly poleTipR: Vec3;
  readonly polePizzicato: Vec3;
  /**
   * The angle of the elbow around the stick, from the back of the hand of the bind pose, at which
   * the roll changes from one end of its range to the other end, in radians (`rollToward()`). Near
   * it, a small move of the elbow turns the hand by about 200°, so no elbow of the hold comes near
   * it.
   */
  readonly farSideR: number;
  /**
   * The bend of the right paw off the line of its forearm while it holds the bow, in the plane of
   * its palm, in radians (design 4.4). 0 turns the paw onto the line of the forearm.
   */
  readonly pawBendR: number;
  /**
   * The turn of the right hand in the plane of its palm around the grip on the stick, or `null`
   * for no turn (`turnOnStick()`, design 5.3). The hand turns by at most `most` radians to each
   * side so that the forearm keeps the angle `forearm` in that plane, in radians.
   */
  readonly stickTurnR: { readonly forearm: number; readonly most: number } | null;
  /**
   * The largest distance from each shoulder joint to its wrist in the middle of the lift and of
   * the lowering, as a share of the length of the arm (`keepMoveBend()`, design 5.2), or `null`
   * for no limit.
   */
  readonly moveReach: number | null;
  /** The curl of the right fingers around the bow stick, in radians (design 4.6). */
  readonly curlR: number;
  /**
   * The move of the instrument while the player plays, in head heights, in the axes of the parent
   * of the `instrument` bone.
   */
  readonly playShift: Vec3;
  /**
   * The turn of the instrument around its bone while the player plays, in the axes of the parent
   * of the `instrument` bone (design 7.1).
   */
  readonly playTurn: Quat;

  /** The direction to which the right elbow points in the rest pose, in the axes of the root. */
  readonly restPoleR: Vec3;
  /** The direction to which the left elbow points in the rest pose, in the axes of the chest. */
  readonly restPoleL: Vec3;
  /**
   * The out swing of the arms of the body that the hold fits (`armOut()`), in radians, for the
   * rule of the round free arms (design 5.3). `null` keeps the elbows of the hold on each body.
   */
  readonly roundArms: number | null;
  /** The bow tip points to this side in pizzicato, as the plucking hand holds it. */
  readonly pizzicatoTip: Vec3;
  /**
   * The angle between two neighbor string planes, in radians
   * (`docs/reference/string-technique.md`, section 2.2). A positive turn moves the bow to the low
   * strings (`top × axis`).
   */
  readonly stringTurn: number;
  /**
   * The turn of the bow around its hair toward the fingerboard, in radians
   * (`docs/reference/string-technique.md`, section 2.1).
   */
  readonly bowTilt: number;
  /**
   * The place of the bow on the strings, as a share of the string length from the bridge, in piano
   * and in forte (`docs/reference/string-technique.md`, section 2.4).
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
   * The forward turn of the left shoulder bone around y: in the play and the rest for a floor
   * instrument, and in the play only for a violin or a viola (`shoulderTurnL()`).
   */
  readonly reachL: number;
  /** The free part of the bow hair at each end, in meters. */
  readonly freeHair: number;
  /**
   * The hair at the frog that the bow plays no part of, in meters, when it is longer than
   * {@link BowedHold.freeHair}. 0 keeps the free hair.
   */
  readonly frogHair: number;
  /** The forward lean of the spine. It brings the shoulders nearer to a floor instrument. */
  readonly lean: number;
  /**
   * The turn of the head down while the player plays, in radians
   * (`docs/reference/string-technique.md`, section 1.10). A turn below 0 lifts the head.
   */
  readonly headDrop: number;
  /**
   * The lift of the head in the rest pose, in radians (design 5.2), for a head whose brow hides
   * the eyes from the stage camera.
   */
  readonly restHeadLift?: number;
  /**
   * The turn of the head to the left around the neck while the player plays, in radians
   * (`docs/reference/string-technique.md`, section 1.10).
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
   * The move of the plucking palm from the strings toward the frog side, in head heights
   * (`docs/reference/string-technique.md`, section 2.8).
   */
  readonly pluckSide: number;
  /**
   * The start of the part of the fingerboard that the left hand stops, from 0 at the nut, so that
   * a wide paw stays off the pegs.
   */
  readonly stopStart: number;
  /**
   * The end of the part of the fingerboard that the left hand stops, from 0 at the nut to 1 at
   * the end, so that a thick arm stays out of the upper bout.
   */
  readonly stopEnd: number;
  /** `null` keeps the instrument in its playing place, as on the floor. */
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
   * heights, in the axes of the root (design 5.2).
   */
  readonly liftReach: Vec3;
  /**
   * The curl of the left fingers around the neck in the rest grip of a violin or a viola, in
   * radians (design 5.2).
   */
  readonly restCurlL: number;
  /**
   * The turn of the left paw of a violin or a viola in the plane of its palm at rest, in radians,
   * in place of the turn of the retarget (design 4.4, 5.2). `null` mixes the rest place and the
   * playing place of the instrument directly instead of carrying it in the paw (`carryLift()`).
   */
  readonly restPawTurnL: number | null;
  /**
   * The turn of the rest grip of the left paw around the normal of the top plate, from the playing
   * grip at the rest place, in radians (`restHandAt()`, design 5.2).
   */
  readonly restYawL: number;
  /**
   * The roll of the rest grip of the left paw around the neck, from the playing grip at the rest
   * place, in radians (`restHandAt()`, design 5.2). A positive roll moves the paw to the high
   * strings.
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
   * The girth of the left paw of the body that the hold fits (`pawGirth()`), in meters (design
   * 5.3). A thicker paw adds the difference to {@link BowedHold.gapL}. `null` disables the rule.
   */
  readonly girthFit: number | null;
  /**
   * Moves the rest grip nearer to the nut for a thicker left wrist (design 5.3), or `null` for no
   * rule.
   */
  readonly wristFit: WristFit | null;
  /**
   * The direction to which the left elbow points in the middle of the lift and of the lowering, in
   * the axes of the chest (design 5.2). `null` mixes the rest pole and the playing pole directly.
   */
  readonly liftPoleL: Vec3 | null;
  /**
   * The turn of the violin or the viola in the middle of the lift and of the lowering, in the
   * model axes (`carryLift()`, design 5.2). `null` lets the instrument hang from the paw.
   */
  readonly carryVia: { readonly axis: Vec3; readonly top: Vec3 } | null;
  readonly restBow: {
    /** The place of the grip on the right thigh. */
    readonly lap: LapPlace;
    /**
     * The direction of the right forearm at rest from the bind elbow, in the model axes. When
     * given, this replaces {@link BowedHold.restBow.lap} (`forearmGrip()`).
     */
    readonly forearm?: Vec3;
    /** The direction from the frog to the tip. */
    readonly tip: Vec3;
    /** The side of the hair, from the stick. */
    readonly hair: Vec3;
    /**
     * The bow in the middle of the lift and of the lowering (design 5.2). `null` mixes the rest
     * bow and the playing bow directly.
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
    /** `null` mixes the hanging bow and the playing bow directly. */
    readonly via: BowVia | null;
  } | null;
  /**
   * The place of a cello or a contrabass from the body (`fitCelloPlace()`, design 5.3), in place
   * of {@link BowedHold.playShift} and {@link BowedHold.playTurn}. `null` keeps the fixed place.
   */
  readonly fit: CelloFit | null;
  /**
   * The place of a violin or a viola under the jaw from the body (`fitViolinPlace()`, design 5.3),
   * in place of {@link BowedHold.playShift}. `null` keeps the fixed place.
   */
  readonly chinFit: ChinFit | null;
  /**
   * The hanging rest arms of a violin or a viola on the lap (`hangingArm()`, design 5.2). `null`
   * keeps `rest.lap` and `restBow.lap`. `L: null` keeps the instrument on `rest.lap` with
   * `restPoleL` while the bow paw hangs.
   */
  readonly restArms: { readonly L: HangAngles | null; readonly R: HangAngles } | null;
}

/**
 * The rule of the wrist clearance from the girth ({@link BowedHold.wristFit}, design 5.3). The
 * girth counts as a share of the length of the fingerboard, so that a smaller instrument of the
 * size rule (design 4.6) counts as a thicker wrist.
 */
interface WristFit {
  /** The girth of the left wrist of the body that the hold fits, as a share of the fingerboard. */
  readonly girth: number;
  /** The share over {@link WristFit.girth} at which the rest grip reaches `restPlace`. */
  readonly full: number;
  /**
   * The rest place on the fingerboard (0 at the nut, 1 at the end) at {@link WristFit.full} over
   * {@link WristFit.girth}.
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

/** In meters. */
const FREE_HAIR = 0.03;

const BOWED_BASE = {
  dipL: 0,
  highDipL: null,
  highTilt: 0,
  farSideR: Math.PI,
  pawBendR: 0,
  stickTurnR: null,
  moveReach: null,
  curlR: BOWED_HANDS.curlR,
  playTurn: IDENTITY,
  roundArms: null,
  slant: -20 * MathUtils.DEG2RAD,
  reach: 30 * MathUtils.DEG2RAD,
  reachL: 0,
  freeHair: FREE_HAIR,
  frogHair: 0,
  headDrop: 0,
  headTurn: 0,
  restPlace: 0.4,
  pluckSide: 0,
  stopStart: 0,
  stopEnd: 1,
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
  standBow: null,
  fit: null,
  chinFit: null,
  restArms: null,
} as const satisfies Partial<BowedHold>;

/**
 * The shared chin hold of the violin and the viola. With the left elbow out and down, the upper
 * arm stands 45° out from the side. Straight down puts the elbow into the haunch. The instrument
 * moves forward and down so that the frog on the lowest string keeps the hand off the chin and the
 * fox muzzle. With a move of 0.08 H to the left, the bow arm goes 0.065 H into the chest.
 *
 * The string planes are 17° apart (`docs/reference/string-technique.md`, section 2.2; the viola
 * takes the angle of the violin), the stick leans 30° (section 2.1), and the bow plays at 1/8 in
 * piano and 1/18 in forte, as two violinists of Askenfelt (section 2.4).
 *
 * At rest, a right elbow nearer to the side puts the arm into the haunch and the thigh. With no
 * `turnL`, the left wrist of the rabbit bent about 55° to the side (about 20° with 25°, and 28°
 * with a `tiltL` of 30°).
 */
const CHIN_HOLD = {
  ...BOWED_BASE,
  tip: [0, 1, 0],
  fingers: [0, 1, 0],
  tiltL: 15 * MathUtils.DEG2RAD,
  turnL: 25 * MathUtils.DEG2RAD,
  poleL: [-0.5, -1, -1],
  elbowToward: [1, 0, 0],
  elbowPerString: 5 * MathUtils.DEG2RAD,
  highElbow: 4 * MathUtils.DEG2RAD,
  poleR: [1, -1, -1],
  poleTipR: [0.5, 1, -1],
  polePizzicato: [1, -0.5, -1],
  playShift: [0, -0.05, -0.15],
  restPoleR: [1, -0.9, -0.5],
  restPoleL: [0, -1, 0.5],
  pizzicatoTip: [0.3, 1, 0.4],
  stringTurn: 17 * MathUtils.DEG2RAD,
  bowTilt: 30 * MathUtils.DEG2RAD,
  soundingPoint: [1 / 8, 1 / 18],
  lean: 0,
  pluckPlace: 0.9,
  rest: {
    axis: [-0.17, 0.95, -0.26],
    top: [0, 0, -1],
    lap: { along: 0.85, offset: [0, 0.06, 0] },
  },
  restBow: {
    lap: { along: 1, offset: [0.18, 0.08, 0] },
    tip: [-1, 0, -0.3],
    hair: [0, -1, 0.2],
    via: null,
  },
} as const satisfies BowedHold;

/**
 * The shared floor hold of the cello and the contrabass. With the right elbow back, `(0.5, 0, 1)`,
 * and the bow tip up and to the right in pizzicato, the bow arm goes up to 0.44 H into the torso.
 *
 * The string planes of the cello take the 17° of the violin (`docs/reference/string-technique.md`,
 * section 2.2; the contrabass takes 25°), the stick leans 20° on the cello and 10° on the
 * contrabass (section 2.1), and the sounding points follow six cellists (section 2.4). With a
 * `tiltL` of 45°, the left wrist of the dog bent 72° toward the palm (less than 10° with 5°).
 */
const FLOOR_HOLD = {
  ...BOWED_BASE,
  tip: [-1, 0, 0],
  fingers: [1, 0, 0],
  tiltL: 5 * MathUtils.DEG2RAD,
  turnL: 0,
  poleL: [-0.6, -1, -0.2],
  elbowToward: [0, 1, 0],
  elbowPerString: 10 * MathUtils.DEG2RAD,
  highElbow: 6 * MathUtils.DEG2RAD,
  poleR: [1, 1.4, -0.3],
  poleTipR: [1, 1.4, -0.3],
  polePizzicato: [1, 0, 0],
  playShift: [0, 0, -0.05],
  restPoleR: [1, -0.6, -0.5],
  restPoleL: [0.3, -1, 0],
  pizzicatoTip: [-1, 1, 0],
  stringTurn: 17 * MathUtils.DEG2RAD,
  bowTilt: 20 * MathUtils.DEG2RAD,
  soundingPoint: [1 / 9, 1 / 15],
  lean: 10 * MathUtils.DEG2RAD,
  pluckPlace: 0.3,
  rest: null,
  restBow: {
    lap: { along: 1, offset: [0.2, 0.08, 0] },
    tip: [-0.1, -0.1, -1],
    hair: [0, -1, 0.3],
    via: null,
  },
} as const satisfies BowedHold;

/**
 * Makes the play turn of a violin on the shoulder, in degrees, in the axes of the chest. The chin
 * hold points 70° to the left of the front with the top plate 50° from up, so a negative `yawDeg`
 * moves the scroll toward the 45° of a real player (`docs/reference/string-technique.md`, section
 * 1.10), `tiltDeg` tilts the scroll up, and `levelDeg` turns the top plate toward up.
 */
function violinTurn(yawDeg: number, tiltDeg: number, levelDeg = 0): Quat {
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yawDeg * MathUtils.DEG2RAD);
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

/** The violin upright on the left thigh in the rest pose, as a seated violinist rests it. */
const LAP_VIOLIN = { axis: [0, 1, -0.15], top: CHIN_HOLD.rest.top } as const;

/**
 * The upright bow at the right side in the rest pose. With a direct mix in the lift and the
 * lowering, the tip turns through the head, and the bow goes up to 14.8 cm into the red fox.
 */
const UPRIGHT_BOW = {
  tip: [0.1, 1, 0],
  hair: [0, 0, -1],
  via: { tip: [-0.3, 0.3, -1], hair: [0, -1, 0], reach: [0, 0, -0.4] },
} as const satisfies { readonly tip: Vec3; readonly hair: Vec3; readonly via: BowVia };

/**
 * The hanging bow of a standing soloist (design 5.2). With the bow of the bind pose, the long
 * forearms hold it in front of the face. With a direct mix in the moves, the bow goes 3.3 cm to
 * 4.1 cm into the arms.
 */
const HANGING_BOW = {
  tip: [0.15, -1, -0.3],
  hair: [0, 0, 1],
  via: { ...UPRIGHT_BOW.via, reach: [0.3, 0, -0.6] },
} as const satisfies NonNullable<BowedHold['standBow']>;

/**
 * The violin hold on the left shoulder, the base of {@link RABBIT_HOLD}, {@link FOX_HOLD}, and
 * {@link WOLF_VIOLIN_HOLD} (design 4.6, 5.3; violinonline.com, "How to hold the violin"; Simon
 * Fischer, "Basics: Holding the violin"; `docs/reference/string-technique.md`, section 1.10).
 *
 * At 45° left, the bow paw at the frog goes 1.9 cm into the jaw (1.2 cm at 50°). With a `headDrop`
 * of 17°, the jaw goes 2.2 cm into the rim of the chin rest (1.5 cm with 10°). With `poleR`
 * `(1.5, -1.5, -1)`, the broad upper arm faces the front as a flat plank, and with
 * `(1.8, -0.7, -1)`, 9 faces fold (limit 8) against 7 here. With `frogHair` 0.09 m, the right
 * forearm goes 1.7 cm into the body. With the chin-hold `pluckPlace`, it goes 3.5 cm. Pointing
 * `poleTipR` up folds the skin of the upper arm of the rabbit, and pointing `poleL` further in
 * twists the left paw 174° (limit 170). With `stringTurn` 17°, 11.1% of play samples fold (2.5%
 * at 10°) and the bow paw goes into the violin on the E string.
 *
 * At rest, `rest.lap` 0.05 H down sinks the lower end into the knee, and 0.85 along the thigh puts
 * the violin 4.8 cm into the belly. `restPlace` 0.1 puts the paw over the scroll. In the moves,
 * omitting the forward `liftReach` puts the bow 3.6 cm into the body, omitting `restYawL` flattens
 * the wrist skin, and `liftPoleL` `(0, -1, -0.5)` puts the left upper arm 2.5 cm into the body.
 * With `UPRIGHT_BOW.via`, the right paw turns 5,188°/s in a lowering, and omitting the upward
 * reach opens the right elbow to 163°. Grips nearer to the right thigh at rest put the forearm
 * into the belly or fold 13 to 22 faces of the right arm.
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
 * The violin hold of the red fox (design 4.4, 4.6, 5.3; `docs/reference/string-technique.md`,
 * sections 1.9 and 1.10). The Tripo fox has short arms (0.348 m) and a long snout that lies over
 * the violin and the bow paw at the frog.
 *
 * With a square head and `frogHair` 0.12 m, the bow paw went 5.0 cm into the head and the violin
 * 3.9 cm into the jaw. With the 50° top-plate tilt of `CHIN_HOLD`, the bow at the frog stood
 * across the eye. With the bow `slant` and `reach` of the rabbit (5°, 30°), the right shoulder
 * skin folds in 18% of play samples. With `stringTurn` 17° and `bowTilt` 30°, 21.7% fold (6.1%
 * here). With `poleR` `(3, -0.3, -0.6)` and `poleTipR` `(1, -0.15, -1)`, the right forearm twisted
 * 59° and 69°. With `poleL` further under the violin, the left paw turns 9° to 15° further from
 * its accepted grip, and with `elbowPerString` 5°, the left forearm goes 2.4 cm into the violin in
 * the moves. In pizzicato, plucking over the end of the fingerboard puts the right upper arm
 * 7.6 cm into the body and the forearm 3.5 cm into the neck. The rabbit `pizzicatoTip` passes
 * across the face.
 *
 * At rest, `rest.lap` keeps the grip inside the reach of the short left arm. Further forward locks
 * the arm straight. Closer to the hip hangs the violin off the thigh. `restPlace` 0.2 puts the paw
 * over the scroll. With `restYawL` -45°, the back of the paw faced up over the neck. The short
 * right arm does not reach the right thigh, and a grip 0.15 H out puts the forearm 1.7 cm into the
 * belly. In the moves, omitting upward `liftReach` puts the lower bout in front of the crotch,
 * omitting `moveReach` locks the bow arm straight, and a level `restBow.via` tip puts the bow
 * 1.4 cm into the violin in a lowering.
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
 * The recast test hold `violinist@wolf` (design 4.4). No wolf plays the violin in the app. With
 * the 0.11 m `frogHair` of the rabbit, the bow paw goes 3.8 cm into the body at the frog.
 */
const WOLF_VIOLIN_HOLD = {
  ...SHOULDER_HOLD,
  frogHair: 0.18,
} as const satisfies BowedHold;

/**
 * The larger `armOut()` of the two arms of each accepted player, in degrees (design 5.3): the
 * rabbit for the violin, and the dog for the cello.
 */
const ROUND_ARMS_FIT = { violin: 30, cello: 42 } as const;

/** The `pawGirth()` of the left paw of the dog, in meters (design 5.3). */
const GIRTH_FIT = { cello: 0.052 } as const;

/**
 * The `wristGirth()` of the left forearm of the rabbit, as a share of its fingerboard (design
 * 5.3).
 */
const WRIST_FIT = { girth: 0.28, full: 0.04, restPlace: 0.25 } as const satisfies WristFit;

/**
 * The shared seated violin hold (design 4.6, 5.3), based on {@link SHOULDER_HOLD}. With
 * {@link CHIN_HOLD}, recast arms went 2.2 cm to 28 cm into the body in the rest and the moves.
 *
 * In `chinFit`, a press of 0.02 H put the jaw of the deer and the cat 1.0 cm deeper into the
 * violin, and `back` 0.22 H put the violin of the beaver 5.8 cm into the body. In `restArms`, a
 * left bend of 100° put the violin of the beaver 4.0 cm into the belly, and a right forward swing
 * of 20° put the right upper arm of the recast red fox 2.0 cm into the body. With `liftReach` z
 * -0.15, the violin of the mouse and the panda went 2.2 cm and 3.3 cm into the body in a lowering;
 * with `frogHair` 0.11 m, the bow paw of the deer and the dog went 1.9 cm and 2.2 cm into the body.
 *
 * `girthFit` stays `null`: a rest gap from the girth of the wrist pushed the violin into the belly
 * of the elephant (6.1 cm) and the bear (5.3 cm). Instead, `wristFit` slides the rest grip toward
 * 0.25 while keeping the carry path at 0.4 (`RigPoints.restCarryPlace`): at 0.4, thick wrists went
 * 1.8 cm to 1.9 cm into the upper bout, and at 0.15, the panda paw closed over the pegbox.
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
 * The bow of the cellist at rest (design 5.2). With the via of {@link UPRIGHT_BOW}, the tip
 * turned to the front and down in front of the cello before it came to the strings.
 */
const LAP_CELLO_BOW = {
  lap: { along: 0.9, offset: [0.25, 0.5, 0] },
  tip: [0.6, 1, -0.6],
  hair: UPRIGHT_BOW.hair,
  via: { ...UPRIGHT_BOW.via, tip: [-0.6, 0.8, -0.3], reach: [0.3, 0, -0.4] },
} as const satisfies BowedHold['restBow'];

/**
 * The shared seated cello hold (design 4.6, 5.3; `docs/reference/string-technique.md`, sections
 * 1.5, 2.7, and 2.8). With the high right elbow of {@link FLOOR_HOLD}, the bow paw of 12 recast
 * bodies turned 134° to 172° or flipped through 180°.
 *
 * With no `highTilt`, the left forearm of the recast deer goes 1.9 cm into the upper bout in a
 * high position. `frogHair` and `stringTurn` keep the paw out of the right rim of the cello at the
 * frog and on the C string. In pizzicato, plucking over the fingerboard (`-0.3`) puts the right
 * upper arm of the dog 5.2 cm into the body and folds the right shoulder in 87% of samples.
 *
 * At rest, `restBow.forearm` prevents recast bow paws from twisting 136° to 179° and flipping in
 * the lift as the lap grip of the dog did. At `restPlace` 0.6, recast forearms and paws went
 * 3.5 cm to 3.9 cm into the upper bout. Without `girthFit`, the thick paw of the recast panda went
 * 1.9 cm into the neck in 83% of play samples.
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

export const BOWED_HOLDS = {
  violin: VIOLIN_HOLD,
  // The left arm reaches the nut of the viola only with a smaller forward move.
  viola: { ...CHIN_HOLD, playShift: [0, -0.05, -0.04] },
  cello: CELLO_HOLD,
  // The base of HIPPO_HOLD. The real string planes are 25° apart, and the stick leans 10°.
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
 * The viola hold of the cat (design 4.4, 4.6, 5.3; `docs/reference/string-technique.md`, sections
 * 1.9, 1.10, and 2.9).
 *
 * With the fixed viola place, the viola hung 3.2 cm to 3.5 cm off the chest. With `press` 0.02 H,
 * it went 1.8 cm into the left shoulder. With `back` 0.25 H, the brow hid the eyes from the stage
 * camera, so `restHeadLift` keeps the eyes visible at rest. With a 60° top-plate tilt, the bow at
 * the frog stood across the eye. With `reachL` 35°, the back of the left arm root sank into pits
 * of 14.5 cm³. With `slant` -20°, the right paw swung 76° on the wrist in the lift (limit 70).
 *
 * With `poleL` `(-0.5, -1, -0.5)`, the left arm root went 2.8 cm into the chest. With `poleR`
 * `(2, -0.45, -0.7)`, the arms folded as a Z, and with `(1, -1, 0.3)` the right upper arm went
 * 8.1 cm into the chest. Without `stickTurnR`, the right paw bent 106° on the wrist (34° with it).
 * Without `frogHair`, the bow claws went 2.0 cm into the viola at the frog. With `stringTurn` 11°,
 * the bow arm stops 2 cm short of the hair end. With `elbowPerString` 5°, the left upper arm goes
 * 1.5 cm into the chest. Without `highTilt`, the left forearm goes 2.7 cm into the upper bout in
 * fifth position. At 45° the wrist bends 75° (a broken wrist), so the remaining depth at 20° is
 * accepted. In pizzicato, plucking over the strings puts the right upper arm 2.1 cm into the
 * chest.
 *
 * At rest, the round belly covers the thighs and the thighs are thinner than the lower bout, so
 * the viola rests at the outer front of the left knee. On the thigh at 0.7, the elbow folded to
 * 41°. With `rest.top` to the left, the viola turns the long way in the lift. With `restCurlL`
 * 115°, the palm crease folded 37 faces, and with 80°, the paw went 1.6 cm into the viola in a
 * lowering. With `restYawL` 0 and the 5-step `pawTurn` of the cat rig, the forearm twist passes
 * through 0 instead of turning over at 180°. The root of the left upper arm goes 2.2 cm to 2.4 cm
 * into the deep chest at rest and in the lift, hidden by the skin of the arm root. For the bow arm,
 * the round belly keeps the upper arm near 30° from the vertical. Closer in puts it 4.1 cm into the
 * belly. A grip at 0.7 straightens the elbow to 180°.
 *
 * In the moves, `liftReach` 0.1 H up only puts the viola 7.5 cm into the belly, and omitting
 * `moveReach` straightens the left arm. With the tip of the bow via forward and up, the bow stood
 * 0.9 cm from the left eye, and with `reach` 0.3 H up, the stick went into the viola in a lowering.
 */
const CAT_HOLD = {
  ...BOWED_HOLDS.viola,
  stringTurn: 7 * MathUtils.DEG2RAD,
  chinFit: { side: 0.6, up: 0.15, back: 0.28, press: 0.04 },
  playTurn: violinTurn(-25, 5, 25),
  reachL: 25 * MathUtils.DEG2RAD,
  restHeadLift: 12 * MathUtils.DEG2RAD,
  slant: -12 * MathUtils.DEG2RAD,
  tiltL: 10 * MathUtils.DEG2RAD,
  poleL: [-1.3, -1, -0.4],
  elbowPerString: 2 * MathUtils.DEG2RAD,
  highTilt: 20 * MathUtils.DEG2RAD,
  poleR: [1.5, -0.8, -0.7],
  poleTipR: [1.5, -0.8, -0.8],
  frogHair: 0.12,
  stickTurnR: { forearm: 0.6, most: 75 * MathUtils.DEG2RAD },
  polePizzicato: [1.2, -0.5, -1],
  pluckSide: 0.294654,
  reach: 36 * MathUtils.DEG2RAD,
  restPoleR: [0.5, -1, -0.2],
  restPoleL: [-0.9, -1, 0.2],
  restPlace: 0.44,
  rest: {
    axis: [0, 1, 0.1],
    top: [0.3, 0, -1],
    lap: { along: 1, offset: [-0.25, -0.18, -0.05] },
  },
  liftReach: [0.05, 0.2, -0.3],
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
 * The cello hold of the dog (design 4.6, 5.3; `docs/reference/string-technique.md`, sections 1.8,
 * 2.2, and 2.7).
 *
 * Without `fit.across`, the upper bout stood 12.3 cm deep in the chest. With `CELLO_PLACE` back
 * lean 25.7° or trunk `lean` 3°, the short right arm (0.30 m) missed the bow targets by 2.0 cm to
 * 3.2 cm. With `fit.left` 14°, the nut stood in front of the muzzle. With `CELLO_HOLD` `poleR`,
 * the right upper arm goes 2.1 cm into the chest. With `reach` 20°, the paw missed the strings,
 * and with 40°, the right shoulder folds in 27% of the play. With `CELLO_HOLD` pizzicato, the
 * right upper arm goes 3.0 cm into the chest.
 *
 * With `slant` -20°, the right arm folds 22 faces in the play (11 with -5°). With `highElbow` 6°,
 * the left forearm goes 1.7 cm into the cello in a high position. With `CELLO_HOLD` `restPoleL`,
 * the left upper arm goes 3.2 cm into the chest. At `restPlace` 0.3, the paw went 2.1 cm into the
 * upper bout in a lowering. From the nut (`stopStart` 0), two pegs went through the back of the
 * paw. At rest, `restBow.forearm` twisted the right paw 94° to 105° (81° with this lap grip).
 * Without `stickTurnR`, the bow paw flipped by about 180° in 1.4% of play samples, and with
 * `forearm` 26°, the right arm folded 10 faces (limit 8) against 4 here. With `curlR` 75° or more,
 * the right knuckles fold over in each play sample.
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
 * The standing contrabass hold of the hippo (design 4.6, 5.3; `docs/reference/string-technique.md`,
 * sections 1.9, 2.1, and 2.8; `assets/models/hippo/README.md`).
 *
 * Without a gap from the round belly, the bass went 15 cm into the belly. Further left (`side`
 * -0.55), the back missed the belly and the bow went into it. With `gap` 0.22 H, the lower bout
 * pressed 2.8 cm into the left thigh. With `back` 22°, the left paw swung 71° on the wrist (limit
 * 70). With `lean` 9°, the left forearm went 3.2 cm into the bass. With the cello sounding point,
 * the bow forearm flipped by about 150° on the lowest string.
 *
 * `reach` 56°, `fit.turn` 16°, `stringTurn` 4°, and a fixed `soundingPoint` let the short arm
 * reach 0.15 m of hair over the round belly. With 48°, 8°, and 6°, it reached only 0.01 m. At
 * `reach` 60°, 47 faces fold against 41 at 56°. With `poleR` down and back, the forearm lay on
 * the belly at the tip. `stopStart` keeps the wide paw off the machine heads. `pawBendR` follows
 * the French bow hold (section 2.1).
 *
 * At rest, `restPlace` 0.4 puts the left claws 2.8 cm into the bass (4.7 cm at 0.6), and
 * `restBow.lap` 0.65 H out puts the right elbow 6.4 cm into the belly. In pizzicato, a tip
 * straight down puts the bow 17.6 cm into the belly, a tip up twists the right forearm 96°, and
 * `(0.5, -1, -0.6)` sweeps the stick through the mouth in a change to pizzicato.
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
 * The violin hold of the rabbit (design 4.4, 5.3; `docs/reference/string-technique.md`, sections
 * 1.5, 1.9, 1.10, and 2.9; `assets/models/rabbit/README.md`).
 *
 * With the 50° top-plate tilt of `CHIN_HOLD`, the bow at the frog stood up beside the face. The
 * rabbit head is wide and low over the shoulders: with the place and 10° `headDrop` of
 * {@link SHOULDER_HOLD}, the jaw went 2.1 cm into the violin and the bow paw 2.0 cm into the
 * cheek. With `poleL` `(-0.3, -1, -0.5)`, the left upper arm went 4.5 cm into the belly. With
 * `gapL` 0.05 H, the large left paw went 1.8 cm into the violin in a lowering. Without `highTilt`,
 * the paw went 1.8 cm into the upper bout in high positions, while 10° or more put the carried
 * violin 2.2 cm to 2.3 cm into the head at the end of a lift. `stickTurnR` keeps the stick under
 * the curled digits (with `PAW_TURN` alone, they moved up to 3 cm off the stick). With `frogHair`
 * 0.11 m, the bow fingers went 1.9 cm into the top plate. With `slant` -15°, the stick went 2.0 cm
 * into the left cheek.
 *
 * At rest, `restArms.L` stays `null` because the hanging left wrist hung the violin 4 cm off the
 * thigh. At 0.5 along the thigh, the lower bout went 1.6 cm into the belly. At `restPlace` 0.45,
 * the large paw went 1.7 cm into the upper bout in the lift. With the -8 ring steps of `pawTurn` of
 * the rabbit rig, the lift turns the left paw through 0. With `restGapL` -0.08 H, the paw went 1.6
 * cm into the violin in the lift, and with `restCurlL` 85° or more, the paw faces fold at rest. For
 * the bow, a tip of `(0.2, 1, 0.1)` stood in front of the right cheek, a tip down twists the right
 * forearm up to 175°, and `hair` `(1, 0, 1)` flipped the paw early in each lift.
 *
 * In the moves, `liftPoleL` keeps the detour off the short arc to 29° (43° with
 * {@link SHOULDER_HOLD}), and `liftReach` 0.3 H up puts the violin 2.1 cm into the head. In
 * `restBow.via`, a reach of 0.4 H out and forward locks the bow arm straight, 0.1 H forward puts
 * the stick into the violin, and a tip to the right puts the bow in front of the eyes or turns the
 * paw at 17,169°/s.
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
    via: { tip: [-0.8, 0, -0.6], hair: [0, -0.5, 1], reach: [0.2, 0.2, -0.2] },
  },
} as const satisfies BowedHold;

/**
 * The species holds that replace {@link BOWED_HOLDS}. The tools change them in memory with
 * `--set '<instrument>@<species>.<path>=<value>'` (`tools/rig/src/hold-sets.ts`).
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

export function holdOf(species: SpeciesId, instrument: BowedInstrument): BowedHold {
  return SPECIES_HOLDS[species]?.[instrument] ?? BOWED_HOLDS[instrument];
}

/**
 * The standing soloist rest pose of the violin and the viola (design 5.2). With the scroll up,
 * the body hangs below the hand and goes 0.05 m (violin) to 0.12 m (viola) into the floor.
 */
const STANDING_REST = { axis: [0, 0.15, -1], top: [-1, 0, 0] } as const satisfies {
  readonly axis: Vec3;
  readonly top: Vec3;
};

/** In meters. */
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

/** The points of a bowed string player in the bind pose, in the model axes. */
export interface BowedRig {
  readonly hold: BowedHold;
  /** The bind position of the `instrument` bone, and the index and bind position of its parent. */
  readonly pivot: Vec3;
  readonly parent: number;
  readonly parentBind: Vec3;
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
   * The lift of a violin or a viola keeps the twist of the left paw between -π and π from this
   * bind.
   */
  readonly pawBindL: PawBind;
  /** The rotation of the `instrument` bone in the rest pose, relative to its parent. */
  readonly restRotation: Quat;
  /** Relative to its parent, or `null` for no via and for a soloist who stands. */
  readonly carryVia: Quat | null;
  /** In meters (`BowedHold.playShift`). */
  readonly playShift: Vec3;
  /** In meters (`BowedHold.pluckSide`). */
  readonly pluckSide: number;
  /** In meters (`BowedHold.restGapL`). */
  readonly restGapL: number;
  /** In meters: {@link BowedHold.gapL} with {@link BowedHold.girthFit}. */
  readonly gapL: number;
  /** In the model axes. */
  readonly restPivot: Vec3;
  /**
   * The rest place of the hold before `BowedHold.wristFit` (design 5.3), from 0 at the nut to 1 at
   * the end. The instrument keeps its rest place and its path while the paw slides to
   * `BowedHold.restPlace`.
   */
  readonly restCarryPlace: number;
  /** In meters, in the axes of the root (`BowedHold.liftReach`). */
  readonly liftReach: Vec3;
  /** The direction to which the right elbow points in the rest pose, in the axes of the root. */
  readonly restPoleR: Vec3;
  /** The direction to which the left elbow points in the rest pose, in the axes of the chest. */
  readonly restPoleL: Vec3;
  /** In radians, by the rule of the round free arms (design 5.3). */
  readonly shoulderLift: readonly [left: number, right: number];
  /** In the model axes. */
  readonly restBow: {
    readonly grip: Vec3;
    /** From the bind pose. */
    readonly rotation: Quat;
    /**
     * `reach` is in meters, in the model axes. `null` mixes the rest bow and the playing bow
     * directly.
     */
    readonly via: { readonly rotation: Quat; readonly reach: Vec3 } | null;
  };
  /** The part of the bow hair that the bow arm reaches on all strings (design 5.3). */
  readonly bowRange: BowRange;
  /**
   * False when the bow arm reaches no place of the hair on all strings. Then
   * {@link BowedRig.bowRange} is the 0.04 m around the nearest place.
   */
  readonly bowReached: boolean;
  /** The reached part of the fingerboard, from 0 at the nut to 1 at the end (design 5.3). */
  readonly stopRange: readonly [low: number, high: number];
}

export type RigPoints = Omit<BowedRig, 'bowRange' | 'bowReached' | 'stopRange'>;

function targetOf(model: PlayerModel, kind: PlayTargetKind): PlayTarget {
  const target = model.instrument.targets.find((t) => t.kind === kind);
  if (!target) {
    throw new Error(`The ${model.instrument.id} has no target "${kind}".`);
  }
  return target;
}

function toSide(v: Vector3, prefer: Vec3): Vec3 {
  const unit = v.clone().normalize();
  return toVec3(unit.dot(new Vector3(...prefer)) < 0 ? unit.negate() : unit);
}

/** The frames of the torso in the playing pose with no idle motion. */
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

interface BowReach {
  /** In meters from the frog end. */
  readonly range: BowRange;
  /** False when the arm reaches no place, and the range is the part around the nearest place. */
  readonly reached: boolean;
}

/**
 * Finds the longest part of the bow hair reached on all strings, or the 0.04 m around the nearest
 * place with `reached` false. A hold with `stickTurnR` uses `steadyHand()` at both sounding
 * points: with one roll at the model contact point, the search gave the dog 0.10 m of hair and
 * the hippo no place, while the pose arms reach 0.17 m and 0.01 m.
 */
function bowRangeOf(rig: RigPoints): BowReach {
  const frames = playingFrames(rig);
  const { place, strings, bow: placed, hand } = createBowPlaces();
  const tilted = { grip: new Vector3(), rotation: new Quaternion() };
  instrumentAt(rig, frames, 1, place);
  const keep = rig.hold.stickTurnR;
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

const STOP_STEP = 0.01;

/**
 * Finds the longest reached part of the fingerboard, from 0 at the nut to 1 at the end, or the
 * nearest place if the arm reaches no place.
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
 * Gives the place of the `instrument` bone in the rest pose, in the model axes (design 5.2). For
 * an instrument at the side, this returns the bind place, and `standingRest()` moves it later.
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

/** Gives the further gap of a thicker left paw off the neck, in meters (design 5.3). */
function girthGap(model: PlayerModel, hold: BowedHold): number {
  const fit = hold.girthFit;
  if (fit === null) {
    return 0;
  }
  return Math.max(0, pawGirth(model, 'L') - fit);
}

/** Moves the rest grip of a thicker left wrist toward the nut (design 5.3). */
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

/** Turns the elbows of a round body out by the rule of the round free arms (design 5.3). */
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

/** Lifts the shoulders of a round body by the rule of the round free arms (design 5.3). */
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
 * Places the grip of a bow at rest at the end of the right forearm from the bind elbow, in the
 * model axes, so that the upper arm hangs as in the bind pose on each body (design 5.2, 5.3).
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
 * 5.2). With `arms.L` as `null`, the instrument stays on the thigh with `restPoleL`.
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

function bindFrames(rig: RigPoints): TorsoFrames {
  return {
    root: { rotation: new Quaternion(), position: new Vector3() },
    chest: { rotation: new Quaternion(), position: new Vector3(...rig.chestBind) },
  };
}

/**
 * Gives the rest pose of a soloist who stands (design 5.2). `standBow` is the turn of the bow in
 * the model axes, or `null` for the turn of the hanging hand.
 */
function standingRest(
  model: PlayerModel,
  rig: RigPoints,
  standBow: Quat | null,
  via: BowedRig['restBow']['via'],
): RigPoints {
  const hangL = hangingArm(model, rig.armL);
  const hangR = hangingArm(model, rig.armR);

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
