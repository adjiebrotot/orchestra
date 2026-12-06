import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import { placePoint } from '../models/instruments/hold.ts';
import {
  BASS_DRUM,
  SNARE_DRUM,
  TABLE_PLACES,
  TIMPANI,
  TRIANGLE,
  TRIANGLE_CLIP,
  TRIANGLE_GRIP_LINE,
  XYLOPHONE,
  kettleHeadRadius,
  xylophoneBarPosition,
} from '../models/instruments/percussion.ts';
import type { TablePlace } from '../models/instruments/percussion.ts';
import type { PlayTarget } from '../models/instruments/types.ts';
import { pawBindOf } from '../models/body-rig.ts';
import type { PawBind } from '../models/body-rig.ts';
import { IDENTITY, toQuat, toVec3 } from '../models/tuples.ts';
import type { Quat, Vec3 } from '../models/tuples.ts';
import { X_AXIS, Y_AXIS, Z_AXIS } from './axes.ts';
import type { InstrumentOf } from './family.ts';
import { FREE_HANG, hangingArm } from './hang.ts';
import type { HangingArm } from './hang.ts';
import { trunkFront } from './cello-place.ts';
import { armRig, solveTwoBone } from './ik.ts';
import type { ArmRig } from './ik.ts';
import { TAMBOURINE_KEY } from './percussion-switch.ts';
import { plantedLegs } from './side-move.ts';
import type { PlantedLegs, SideMove } from './side-move.ts';
import type { StrikeSizes, StrikeTarget } from './strikes.ts';

/** The timpani, the drums, the cymbals, the small percussion, and the xylophone (design 4.6). */
export type PercussionInstrument = InstrumentOf<'percussion'>;

/**
 * How a percussion player shares its strikes between its hands (design 5.3).
 *
 * - `alternate`: two mallets or sticks (`alternateHands()`).
 * - `sides`: each hand strikes only the targets on its side, because a player with short arms and
 *   a long nose cannot reach across (`sideHands()`).
 * - `right`: the right hand strikes each note.
 * - `pair`: the two cymbals strike each other.
 */
export type HandsRule = 'alternate' | 'sides' | 'right' | 'pair';

/**
 * The turn of a mallet around its own axis in the paw, which sets the paw on the forearm (design
 * 5.3).
 *
 * - `up`: the top of the grip points up, as in the bind pose.
 * - `shoulder`: the top of the grip points toward the shoulder joint of its side, because a mallet
 *   that slants down in front of a short arm with the top up turns the paw almost upside down.
 */
export type MalletTop = 'up' | 'shoulder';

/** The mallet of a percussion hold across the forearm between strikes (design 5.3). */
export interface MalletAcross {
  /**
   * The angle from the direction of no twist of the paw on the forearm ({@link acrossAxes}) toward
   * the out side of the hand, in radians.
   */
  readonly rest: number;
  /**
   * The turn of the mallet up from `rest` at the rest height, in radians, with no twist of the paw.
   */
  readonly lift: number;
  /**
   * The turn of the mallet up from its strike direction at the rest height, in radians, or `null`.
   * With a value, `rest` and `lift` set only the paw at a strike; with `null`, the paw turns to
   * `rest` across the forearm.
   */
  readonly pitch: number | null;
  /**
   * The largest share of `pitch` in the lift before a strike, as a multiple of `StrikeSizes.rest`
   * (`docs/reference/percussion-technique.md` 4). With no `pitch`, a share above 1 turns the
   * mallet past `rest`.
   */
  readonly peak: number;
}

/**
 * The set position of the sticks or the mallets at rest (design 5.2,
 * `docs/reference/percussion-technique.md` 6).
 */
export interface MalletSet {
  /** The move of each wrist up from its place on the hanging arm, in head heights `H`. */
  readonly raise: number;
  /**
   * The turn of each stick around the forearm up from the level direction across the body, in
   * radians. The two sticks take two turns so they cross at two heights.
   */
  readonly rise: readonly [left: number, right: number];
}

/**
 * The damp of the sound after a note (design 5.3, `docs/reference/percussion-technique.md` 5, 7).
 * A note is damped at its end when the silence to the next note is at least `restSec`.
 */
export type DampRule = ChestDamp | PalmDamp | EdgeDamp | FingersDamp;

/** The damp of the hand cymbals against the chest. */
interface ChestDamp {
  readonly kind: 'chest';
  readonly restSec: number;
  /** The longest contact, in seconds. */
  readonly hold: number;
  /** The drop of the crash point at the damp, in head heights. */
  readonly drop: number;
  /** The room between the near rim of the cymbals and the front of the trunk, in head heights. */
  readonly room: number;
}

/** The damp of the suspended cymbal: the paw that did not strike grips the near rim. */
interface EdgeDamp {
  readonly kind: 'edge';
  readonly restSec: number;
  /** The longest contact, in seconds. */
  readonly hold: number;
  /** The distance of the rim from the middle of the cymbal, in meters. */
  readonly rim: number;
  /**
   * The grip of the mallet from the rim point, in head heights `H`: out on the line from the
   * middle of the cymbal to the shoulder joint, and up.
   */
  readonly grip: readonly [out: number, up: number];
  /**
   * The turn of the rim point from the line to the shoulder joint toward the out side of the hand,
   * in radians.
   */
  readonly around: number;
  /** The share of `MalletAcross.pitch` at the damp. */
  readonly share: number;
  /** The forward lean of the spine at the damp, in radians, on top of `PercussionHold.lean`. */
  readonly lean: number;
  /** The highest speed of the grip in the move to the rim and back, in meters each second. */
  readonly speed: number;
}

/**
 * The damp of the timpani: the striking paw lays its fingers on the head
 * (`docs/reference/percussion-technique.md` 4). The muffle and the lean do not follow the lift, so
 * a pause in a muffle keeps the paw on the head.
 */
interface FingersDamp {
  readonly kind: 'fingers';
  readonly restSec: number;
  /** The longest contact, in seconds. */
  readonly hold: number;
  /**
   * The distance on the floor plane from each shoulder joint to the grip at the damp, in head
   * heights `H`.
   */
  readonly reach: readonly [left: number, right: number];
  /** The least distance of the grip in from the near rim of the head, in meters. */
  readonly rim: number;
  /** The height of the grip over the head, in head heights `H`. */
  readonly up: number;
  /**
   * The depth of the lowest point of the rigid paw under the head, in head heights `H`. The skin
   * lies up to about 2.5 cm under that point, so a negative depth lays the paw lightly on the head.
   */
  readonly press: number;
  /** The share of `MalletAcross.pitch` at the damp. */
  readonly share: number;
  /** The forward lean of the spine at the damp, in radians. */
  readonly lean: number;
  /** The turn of the upper body toward the kettle at the damp, in radians. */
  readonly turn: number;
  /** The highest speed of the grip in the move to the muffle and back, in meters each second. */
  readonly speed: number;
  /** The lift of the paw in the middle of its move to pass over the hoop, in head heights `H`. */
  readonly arc: number;
}

/** The damp of the free paw on the far head of the bass drum. */
interface PalmDamp {
  readonly kind: 'palm';
  readonly restSec: number;
  /** The longest contact, in seconds. */
  readonly hold: number;
  /**
   * The wrist from the middle of the far head, in head heights `H`, in the axes of the head: out
   * along its normal, up, and toward the player.
   */
  readonly wrist: Vec3;
  /**
   * The angle of the fingers down from the line along the head away from the player, in radians.
   */
  readonly fingers: number;
  /** The turn of the paw around the vertical from flat on the head, in radians. */
  readonly yaw: number;
  /** The turn of the upper body to the right at the damp, in radians. */
  readonly turn: number;
}

/**
 * The hold of each percussion instrument (design 5.3). The directions are in the model axes of the
 * bind pose: the player faces -z, and its left is -x.
 */
interface PercussionHold {
  readonly hands: HandsRule;
  readonly sizes: StrikeSizes;
  /** The move of the target of each hand from the middle of a head, in meters. */
  readonly offsetL: Vec3;
  readonly offsetR: Vec3;
  /**
   * The rise of each strike point out of the struck surface, in meters, so the mallet head does
   * not go into it. Only strikes take it.
   */
  readonly ballLift: number;
  /** The directions to which the elbows point. */
  readonly poleL: Vec3;
  readonly poleR: Vec3;
  /**
   * The distance of the playing spot of each kettle from its near rim, in meters on the floor
   * plane (`docs/reference/percussion-technique.md` 4). 0 keeps the middle of the head.
   */
  readonly rim: number;
  /**
   * The place from which a mallet points to its target, from the shoulder joint, in head heights
   * `H`. The x points to the out side of each hand (-x for the left hand).
   */
  readonly home: Vec3;
  /**
   * The largest height of the grip of a mallet over its target at a strike, in head heights `H`,
   * or `null` (`docs/reference/percussion-technique.md` 9).
   */
  readonly gripRise: number | null;
  readonly top: MalletTop;
  /**
   * The mallet across the forearm between strikes, or `null` to lift along the target normal. It
   * takes the place of `top`.
   */
  readonly across: MalletAcross | null;
  /**
   * The share of `MalletAcross.pitch` that the right mallet takes, so the two heads keep two
   * heights.
   */
  readonly pitchR: number;
  /**
   * True: the mallets stay over the instrument and the spine keeps {@link lean} at rest (design
   * 5.2).
   */
  readonly ready: boolean;
  /** The share of `MalletAcross.pitch` that a ready hold keeps in the rest pose. */
  readonly restPitch: number;
  /** The set position at rest, or `null` for the hanging bind pose. */
  readonly set: MalletSet | null;
  /**
   * True: each timpani note plays on the two front kettles ({@link frontKettles}) by the middle of
   * the key range, because short arms cannot reach the outer kettles. Only a timpani hold sets it.
   */
  readonly pair: boolean;
  /**
   * The least distance along x from a strike to the last target of the other hand, in meters
   * (`alternateHands()`).
   */
  readonly gap: number;
  /**
   * The farthest distance along x by which a fast strike can pass the other hand, in meters
   * (`alternateHands()`).
   */
  readonly pass: number;
  /**
   * The farthest distance on the floor plane from a shoulder joint to its target, in head heights
   * `H` (`alternateHands()`).
   */
  readonly reach: number;
  /** The forward lean of the spine while playing, in radians. */
  readonly lean: number;
  /** The share of {@link lean} that the neck and the head turn back up. */
  readonly headUp: number;
  /** The curl of the fingers of each paw around its piece, in radians. */
  readonly curl: readonly [left: number, right: number];
  /**
   * True: each mallet paw rolls around the shaft for no side bend at the strike (`gripRoll()`).
   * False: the forearm lies in the plane of the palm.
   */
  readonly strikeRoll: boolean;
  /**
   * True: each holding paw skips the retarget turn (`PAW_TURN`), so the claws stay on the piece.
   */
  readonly keepPaw: boolean;
  readonly side: SideMove | null;
  readonly fit: DrumFit | null;
  readonly damp: DampRule | null;
}

/**
 * The place of a drum on a stand from the body (design 5.3,
 * `docs/reference/percussion-technique.md` 6). The drum only goes up and forward from its bind
 * place; these values keep the accepted badger in place.
 */
interface DrumFit {
  /** The least drop of the head below the elbows of the hanging upper arms, in head heights. */
  readonly drop: number;
  /**
   * The least room between the front of the trunk and the near rim, in head heights, and the move
   * forward for the full raise.
   */
  readonly gap: number;
}

/**
 * The free left paw of the bass drum player while playing, resting on the near top of the far hoop
 * (design 5.3). The claws go at most 1.3 cm into the hoop (limit 1.5 cm), and the paw bends 18° at
 * p95 (`pnpm hold-fit bass-drummer`).
 */
const HOOP_PAW = {
  wrist: [0.25, 0.55, 0.83],
  fingers: 0.5,
  yaw: 0.65,
} as const satisfies Pick<PalmDamp, 'wrist' | 'fingers' | 'yaw'>;

/** The elbows of a percussion player point down and out (design 5.3). */
const POLE_L: Vec3 = [-1, -1, 0.3];
const POLE_R: Vec3 = [1, -1, 0.3];

const MALLET_HOME: Vec3 = [0, -0.2, -0.75];

/**
 * The curl of the badger fingers around a shaft (`PAW_SPOT`). At 60°, the claws stay open beside
 * the shaft, and above 90°, more faces at the knuckles turn over.
 */
export const GRIP_CURL = 90 * MathUtils.DEG2RAD;

const PERCUSSION_BASE = {
  offsetL: [0, 0, 0],
  offsetR: [0, 0, 0],
  ballLift: 0,
  rim: 0,
  home: MALLET_HOME,
  gripRise: null,
  top: 'up',
  across: null,
  pitchR: 1,
  ready: false,
  restPitch: 1,
  set: null,
  pair: false,
  gap: 0,
  pass: 0,
  reach: Infinity,
  lean: 0,
  headUp: 0,
  side: null,
  fit: null,
  damp: null,
  curl: [GRIP_CURL, GRIP_CURL],
  strikeRoll: true,
  keepPaw: false,
} as const satisfies Partial<PercussionHold>;

export const PERCUSSION_HOLDS = {
  // The elephant has short arms behind a deep belly and a trunk between the two front kettles, so
  // the outer kettles are beyond its reach (`pair`), and hanging paws reach into the kettles
  // (`ready`). The homes at 0.66 H out give a V of about 60° (with 0.7 H, a right strike missed by
  // 7 mm); lower than -0.25 H puts the stump paws into the kettles. `across.pitch` of 0.3 lifts
  // the ball about one inch over the head: with 0.1, the balls lay on the heads; with lift 0.2 and
  // peak 8, the lift was only a few cm; turning across the forearm lays the right mallet across
  // the belly. The poles point down and a little out so the upper arms roll less and go less into
  // the belly.
  timpani: {
    ...PERCUSSION_BASE,
    hands: 'sides',
    sizes: { lift: 0.3, rest: 0.09 },
    // The left mallet strikes 8 cm toward the middle so it points in as far as the right mallet:
    // with no offset, 17° left and 22° right.
    offsetL: [0.08, 0, 0],
    offsetR: [-0.05, 0, 0],
    // With no lift, half of the felt ball went into the head.
    ballLift: TIMPANI.ball,
    poleL: [-0.8, -1, 0.2],
    poleR: [0.8, -1, 0.2],
    rim: 0.25,
    home: [0.66, -0.25, -0.2],
    top: 'shoulder',
    across: { rest: -1.2, lift: 0.65, pitch: 0.3, peak: 4 },
    ready: true,
    // No source gives the rest of a timpanist. With 0.5, each ball touches its head (0.1 cm, limit
    // 1.5 cm); with 0, the balls went 2.4 cm into the heads.
    restPitch: 0.5,
    pair: true,
    // The left kettle is nearer than the right one, so each side has its own `reach`. A `turn` of
    // 17° twisted the chest 13° in 0.06 s. With a `press` of 2.5 cm and no `arc`, the left skin
    // went 3.3 cm to 3.5 cm into the kettle on the way and 3.0 cm at the muffle (body-clip limit
    // 2.7). `speed` caps the move (in 0.06 s it moved 6.7 m/s). With a lean of 15°, a reach of
    // 0.46 m, and a press of 1.7 cm, the stump went 5.7 cm, the forearm 6.4 cm, and the trunk
    // 2.2 cm into the kettles.
    damp: {
      kind: 'fingers',
      restSec: 0.5,
      hold: 0.3,
      reach: [0.876789, 0.859928],
      rim: 0.05,
      up: 0,
      press: -0.050589,
      share: 1.67,
      lean: 0.05,
      turn: 0,
      speed: 1.2,
      arc: 0.04,
    },
    // The stump has one bone for its end and no fingers. With 45°, 16 faces of the nail ring
    // folded; with 60°, the sole stood out as a wedge; with 100°, 44 and 43 faces folded.
    curl: [30 * MathUtils.DEG2RAD, 30 * MathUtils.DEG2RAD],
    // The shaft runs along the stump, so a roll around it twists the paws 59° to 76° and puts the
    // nails 2.8 cm into the heads; with no roll, they twist 8° to 9° (`pnpm hold-fit timpanist`).
    strikeRoll: false,
  },
  // The beater runs nearly parallel to the head (`docs/reference/percussion-technique.md` 5), and
  // the free left paw rests on the far hoop (`HOOP_PAW`). With the right elbow out, the forearm
  // came within 26° of the shaft; with the elbow a little in, it went 3.4 cm into the belly. With
  // the strike spot 12 cm from the middle, the upper arm slanted 33° back; with 6 cm, the arm
  // stretched to 0.88 (0.84 here). At the damp, a `turn` of 20° put the left forearm 2.2 cm into
  // the belly, and no turn put the left upper arm 4.8 cm into the body; a `yaw` of 37° bends the
  // paw 2° at p95 (47° flat).
  'bass-drum': {
    ...PERCUSSION_BASE,
    hands: 'right',
    sizes: { lift: 0.13, rest: 0.05 },
    // The beater head sits one radius off the drum head so it touches the head at the note start.
    offsetR: [0.0215, 0, 0.08],
    poleL: POLE_L,
    poleR: [0, -0.5, 0.4],
    home: [0.425, -0.455, -0.128],
    ready: true,
    lean: 0.22,
    // The head turns back up so the head skin stays at least 6.7 cm from the drum; with no head
    // lift, the snout came within 1.0 cm of the top hoop.
    headUp: 1,
    damp: {
      kind: 'palm',
      restSec: 0.5,
      hold: 0.5,
      wrist: [0.287283, 0, 1.026011],
      fingers: 0.5,
      yaw: 0.65,
      turn: 0.45,
    },
    keepPaw: true,
  },
  // The player uses the matched grip (`docs/reference/percussion-technique.md` 6). With the homes
  // 0.5 H out and no `lean`, the sticks missed by up to 1.4 cm. With the rest direction across the
  // forearm instead of `across.pitch`, the tips swung out over the rim. At the bind place with no
  // `fit`, the forearms or the paws of the recast elephant, bear, hippo, and panda went 6.4 cm to
  // 7.8 cm into the belly; with a `gap` of 0.3 H, the hippo and the panda missed by 4.7 cm to
  // 5.8 cm more, and with the full raise for each body, the sticks of the wolf and the deer went
  // into the drum.
  'snare-drum': {
    ...PERCUSSION_BASE,
    hands: 'alternate',
    sizes: { lift: 0.11, rest: 0.03 },
    // With no lift, the tip ball went 8 mm into the head.
    offsetL: [-0.04, SNARE_DRUM.tip, 0],
    offsetR: [0.04, SNARE_DRUM.tip, 0],
    // The elbows keep the upper arms near the body (median 19° and 20° out, percussion 6; 33° and
    // 34° at [±1, -1, 0.3]). The upper arms go 1.7 cm into the arm roots (limit 2.5 cm).
    poleL: [-0.3, -1, 0.5],
    poleR: [0.3, -1, 0.5],
    home: [0.4, -0.3, -0.5],
    across: { rest: -0.6, lift: 0.3, pitch: 0.15, peak: 5 },
    set: { raise: 0.04104, rise: [0.1, 0.22] },
    lean: 0.05,
    fit: { drop: 0.07, gap: 0.15 },
    // With the retarget turn of 24° to 35°, the claw tips stood 3.3 cm off the sticks and grasped
    // in 5% of the samples (`pnpm wind-grip snare-drummer`).
    keepPaw: true,
  },
  // The lift is the half of the gap between the inner faces of the two cymbals. The elbows point
  // down and a little out, so that fewer faces of the left shoulder of the badger mesh fold in the
  // lift.
  cymbals: {
    ...PERCUSSION_BASE,
    hands: 'pair',
    sizes: { lift: 0.15, rest: 0.06 },
    poleL: [-0.5, -1, 0.3],
    poleR: [0.5, -1, 0.3],
    damp: { kind: 'chest', restSec: 0.5, hold: 0.8, drop: 0.3, room: 0.04104 },
  },
  // With `across.peak` at 1.5, the beater went 1.9 cm into the belly, and at 3, 5.5 cm. With
  // `sizes.lift` at 0.05, the beater waited at its peak and turned 46° in one frame in the last
  // 0.05 s. `ready` keeps the triangle up at rest, because the turn from a hanging arm swings the
  // left paw far and the trap table stands about 3 cm below the triangle.
  'small-percussion': {
    ...PERCUSSION_BASE,
    hands: 'right',
    sizes: { lift: 0.0225, rest: 0.02, roll: 0.01 },
    poleL: [-0.5, -1, 0.2],
    poleR: POLE_R,
    across: { rest: -0.6, lift: 0.3, pitch: null, peak: 1.35 },
    ready: true,
    // With no lean, the beater missed the lower triangle by up to 2.1 cm.
    lean: 0.1,
    // The clip sits in the palm (`TRIANGLE_PINCH`): with a curl of 118° in the claws, the knuckle
    // rows folded into one flap.
    curl: [GRIP_CURL, 75 * MathUtils.DEG2RAD],
    // A beater near the line of the forearm turns the paw fast with a roll that removes the side
    // bend.
    strikeRoll: false,
  },
  // The player uses the matched grip (`docs/reference/percussion-technique.md` 9), and the wrist
  // holds each head about 4 cm over its bar.
  xylophone: {
    ...PERCUSSION_BASE,
    hands: 'alternate',
    sizes: { lift: 0.09, rest: 0.03 },
    // The offsets keep the heads apart on near bars: 3 cm bends the left wrist 53° at the lowest
    // bars, and 2 cm bends it 49°.
    offsetL: [0, 0, 0.02],
    offsetR: [0, 0, -0.02],
    // With no lift, half of the head went into the bar.
    ballLift: XYLOPHONE.head,
    // With the right elbow at [2, -1, 0.3], the right upper arm stood up to 70° out (58° here); at
    // [1, -1, 0.3], paw swing p95 was 59° (54° here, limit 70°); at [0.7, -1, 0.5], the right
    // mallet missed a bar by 5.4 mm.
    poleL: [-0.5, -1, 0.6],
    poleR: [0.75, -1, 0.5],
    // At 0.35 H out, the forearms go 1.2 cm and 1.3 cm into the belly (limit 1.5 cm). With 0.15 H,
    // the forearms went 2.6 cm into the belly, and with 0.3 H, 1.7 cm.
    home: [0.35, -0.2, -0.75],
    // The limit keeps the forearms near level at the end bars (percussion 9): with no limit, the
    // forearms pointed 22° to 34° up. With 0.25 H, the targets miss by at most 3.5 mm (6.8 mm at
    // 0.2 H). Moving the homes to 0.45 H spread the arms out 10 cm past the bars.
    gripRise: 0.25,
    across: { rest: -0.6, lift: 0.3, pitch: 0.15, peak: 6 },
    // Both heads keep one height between strikes, because the paws do not pass each other.
    pitchR: 1,
    // No source gives the rest of a xylophonist, so it uses the drumline set position (percussion
    // 6). The left mallet turns 21° up and the right 3° up so the shafts lie side by side in the
    // front view: with 6° and 13° up, or 7° up and 7° down, the shafts crossed in an X.
    set: { raise: 0.04104, rise: [0.36, 0.06] },
    // With 1 cm, the mallets touch where a run passes from one paw to the other.
    gap: 0.02,
    // A pass of one bar put one shaft on the head of the other mallet for 2.8 s of the test score.
    pass: 0,
    // With 2.175 H, the right mallet of the Tripo badger missed the highest bars by up to 12.5 cm.
    reach: 1.7,
    // With 14°, the mallets missed the far bars by up to 10 mm, and with 11°, by up to 2.6 cm.
    lean: 0.3,
    // Moving the hips tilts the short legs and sinks the foot skin into the floor, so the spine
    // takes the whole move. At 14°, the left paw bends 70° on the forearm, the limit of the arm
    // gate.
    side: { span: 0.25, hips: 0, spine: 12 * MathUtils.DEG2RAD, moveSec: 0.6 },
    // A roll that removes the side bend at each strike turns the paws fast between the bars.
    strikeRoll: false,
    // With the retarget turn, the paw turned up to 70° from the hand and grasped in no sample
    // (`pnpm wind-grip xylophonist`).
    keepPaw: true,
  },
} as const satisfies Readonly<Record<PercussionInstrument, PercussionHold>>;

/**
 * The hold of a suspended cymbal (`SpeciesParams.cymbalForm`), in place of
 * `PERCUSSION_HOLDS.cymbals` (design 5.3, `docs/reference/percussion-technique.md` 7). The offsets
 * sit 1.3 cm in from the rim of a scale 1 cymbal. With the homes 0.45 H out, the upper arms stood
 * 37° to 42° out as wings (23° median here); with snare poles `[±0.3, -1, 0.5]`, the upper arms
 * went 3.1 cm into the body at rest (2.4 cm here, limit 2.5 cm). With the rest direction across
 * the forearm, the heads swung past the rim. For `set.rise`, 0° and 9° up crossed the shafts in an
 * X, and 7° down on the right turned the right paw 37° from its grip (limit 30°). For `damp`, no
 * extra `lean` stretched the arm 0.12 of the upper arm; `around` at 0 twisted the arm 64° in a
 * lift; a `grip` 3 cm out and 5 cm down hung the paw below the rim; 8 shares pointed the mallet
 * 55° up toward the chin; and without `speed`, the mallet head moved 7 cm in one frame.
 */
export const SUSPENDED_CYMBAL_HOLD: PercussionHold = {
  ...PERCUSSION_BASE,
  hands: 'alternate',
  sizes: { lift: 0.1, rest: 0.03 },
  offsetL: [-0.187, 0, 0],
  offsetR: [0.187, 0, 0],
  poleL: [-0.4, -1, 0.45],
  poleR: [0.4, -1, 0.45],
  home: [0.15, -0.3, -0.5],
  across: { rest: -0.6, lift: 0.3, pitch: 0.15, peak: 5 },
  set: { raise: 0.246243, rise: [0.35, 0] },
  lean: 0.05,
  damp: {
    kind: 'edge',
    restSec: 0.5,
    hold: 0.5,
    rim: 0.2,
    grip: [0.06, -0.03],
    around: -0.35,
    share: 5,
    lean: 0.16,
    speed: 1.2,
  },
  // With the retarget turn, the paws grasped in 58% to 63% of the play samples.
  keepPaw: true,
};

/**
 * The motion of the hand cymbals (design 5.3, `docs/reference/percussion-technique.md` 7). The
 * lengths are in head heights `H`.
 */
export const CRASH_MOTION = {
  /**
   * The tilt of both plates from vertical around the forward axis, in radians. With 30°, the
   * raised right plate went 3.4 cm into the right shoulder of the wolf (1.7 cm with no tilt).
   */
  tilt: 15 * MathUtils.DEG2RAD,
  /**
   * The turn of the right top rim toward the left plate so the top rims meet first, in radians
   * (`docs/reference/percussion-technique.md` 7).
   */
  flam: 15 * MathUtils.DEG2RAD,
  /** The full slide of the right plate along its face, from the top of the lift to the rebound. */
  slide: 0.1,
  /** The share of `slide` that the left plate makes the other way. */
  leftShare: 0.5,
  /** The rise of the crash point from the softest to the loudest crash (`gestureSize()`). */
  raise: 0.15,
  /** The turn of each inner face out to the front after a crash, in radians. */
  ringTurn: 45 * MathUtils.DEG2RAD,
  /** The turn of each inner face up after a crash, in radians. */
  ringUp: 20 * MathUtils.DEG2RAD,
  /** The move of each plate away from the other plate after a crash, more than the rest height. */
  ringOpen: 0.06,
  ringLift: 0.08,
  /** The turn out takes this time after the crash, in seconds. */
  ringInSec: 0.35,
  /** The plates turn back in this time, in seconds. */
  ringOutSec: 0.3,
  /** The share of the follow move after the softest crash. It grows to 1 at the loudest crash. */
  ringSoft: 0.25,
} as const;

/** The places of the hands of a percussion player, in head heights `H` (design 5.3). */
export const PERCUSSION_PLACES = {
  malletHome: MALLET_HOME,
  /** The meeting point of a soft crash, from the middle of the two shoulder joints. */
  crash: [0, -0.09, -1.1],
  /**
   * The grip of the triangle clip from the left shoulder joint. A clip 0.4 H higher put the left
   * claws 5.8 cm into the badger snout; at `[0.1, 0.15, -0.65]`, the right forearm went 5.3 cm
   * into the belly (2.8 cm into the right shoulder here, `pnpm hold-fit percussionist`).
   */
  triangleClip: [0.3, 0.12, -0.75],
  /**
   * The world rotation of the triangle from the bind paw (`holdTurn(-90, 40)` of `pose/winds.ts`):
   * the triangle hangs in the plane x-y, turned 40° around the vertical so the struck side faces
   * the right hand.
   */
  triangleTurn: [-0.664463, 0.241845, 0.241845, 0.664463],
} as const;

/**
 * The roll of the triangle inside the closed lower corner (design 5.3,
 * `docs/reference/percussion-technique.md` 8).
 */
export const TRIANGLE_ROLL = {
  /** The keys of the targets on the bottom side and on the right side. */
  keys: [2, 3],
  /** The distance of each target from the corner, along its side, in meters. */
  fromCorner: 0.035,
  touch: TRIANGLE.rod + TRIANGLE.beater,
  /** The part of the lift toward the player, against the part toward the inside of the corner. */
  front: 1,
  /** A note within this time of the note before it is a part of a roll, in seconds. */
  rollSec: 0.125,
} as const;

/**
 * Gives the bottom and the right roll targets in the axes of the piece: the key, the point on the
 * inner face, and the unit normal into the corner.
 */
function triangleCorner(): readonly (readonly [number, Vec3, Vec3])[] {
  const { side } = TRIANGLE;
  const sin60 = Math.sin(60 * MathUtils.DEG2RAD);
  const top = new Vector3(0, TRIANGLE_CLIP.top, 0);
  const low = top.y - side * sin60;
  const corner = new Vector3(side / 2, low, 0);
  const leftCorner = new Vector3(-side / 2, low, 0);
  const { keys, fromCorner, touch } = TRIANGLE_ROLL;
  const point = (to: Vector3, inward: Vector3): Vec3 =>
    toVec3(
      corner
        .clone()
        .add(to.clone().sub(corner).setLength(fromCorner))
        .addScaledVector(inward, touch),
    );
  const intoRight = new Vector3(-sin60, -0.5, 0);
  return [
    [keys[0], point(leftCorner, Y_AXIS), toVec3(Y_AXIS)],
    [keys[1], point(top, intoRight), toVec3(intoRight)],
  ];
}

/**
 * The hold and the strikes of the tambourine (design 5.3,
 * `docs/reference/percussion-technique.md` 8). The places are in head heights `H`.
 */
export const TAMBOURINE_HOLD = {
  /** The middle of the head of the held tambourine, from the left shoulder joint. */
  head: [0.7, -0.19, -1.23],
  /** The direction out of the head. */
  face: [0.15, 0.9, 0.35],
  /** The direction on the head from its middle to the grip of the left paw on the frame. */
  grip: [-0.8, 0, 0.6],
  /**
   * The distance of the spot of a soft note from the middle of the head toward the right paw, in
   * meters.
   */
  rimSpot: 0.07,
  /**
   * The distance of the spot of a louder note from the middle of the head toward the right paw, in
   * meters.
   */
  middleSpot: 0.035,
  /** A note below this loudness is soft: the fingertips strike near the rim. */
  soft: 0.4,
  /** A note above this loudness is loud: the knuckles of a loose fist strike the middle. */
  loud: 0.75,
  /** The curl of the right fingers for a soft, a middle, and a loud note, in radians. */
  curls: [0.3, 0.9, 1.5],
  /** The distance of the thumb roll from the middle of the head, in meters. */
  thumbRadius: 0.085,
  /** The arc of the thumb along the rim in a thumb roll, in radians. */
  thumbArc: 0.8,
  /**
   * The middle of the thumb roll arc, in radians around the head from the direction to the right
   * paw.
   */
  thumbAt: 0.5,
  /** The turn of the left forearm to each side in a shake roll, in radians. */
  shake: 12 * MathUtils.DEG2RAD,
  /** The turns of a shake roll each second, as a fast turn of a door knob. */
  shakeRate: 7,
  /** A roll at or above this loudness is a shake roll, and a softer roll is a thumb roll. */
  shakeLoud: 0.5,
  /** The forward lean of the spine at the trap table, in radians. */
  tableLean: 0.15,
  /** The direction to which the right elbow points at the held tambourine. */
  poleR: [1.5, -0.5, 0.3],
  /**
   * The forward move of the right wrist in the middle of its move between the play place and the
   * trap table, in head heights `H`. On a straight line, the beater went 4 cm into the belly.
   */
  beaterArc: 0.205202,
} as const;

/**
 * One hand of a percussion player: a `mallet`, a cymbal `plate`, a fixed `hold` (the triangle), or
 * a `free` hand.
 */
export type PercussionSide =
  | {
      readonly kind: 'mallet';
      readonly arm: ArmRig;
      /** The head of the mallet in the bind pose. */
      readonly head: Vec3;
      readonly home: Vec3;
      /** In meters, or `null` (`PercussionHold.gripRise`). */
      readonly gripRise: number | null;
      readonly top: MalletTop;
      readonly across: MalletAcross | null;
      /**
       * The angle of the mallet in the bind pose from the plane normal to the forearm toward the
       * wrist, in radians.
       */
      readonly tilt: number;
      /** The distance from the grip to the middle of the head of the mallet, in meters. */
      readonly length: number;
      /** The inverse of the rotation of the mallet in the bind pose. */
      readonly inverse: Quat;
      readonly strikeRoll: boolean;
    }
  | {
      readonly kind: 'plate';
      readonly arm: ArmRig;
      /** The middle of the plane of the rim on the inner side of the cymbal in the bind pose. */
      readonly face: Vec3;
      /** -1 for the left cymbal and 1 for the right cymbal. */
      readonly sign: -1 | 1;
      /** The world rotation of the hand from the bind pose (`CRASH_MOTION.tilt`). */
      readonly turn: Quat;
      /** The radius of the rim, in meters. */
      readonly radius: number;
    }
  | {
      readonly kind: 'hold';
      readonly arm: ArmRig;
      readonly wrist: Vec3;
      /** The world rotation of the hand. */
      readonly hand: Quat;
      /**
       * The local rotation of the `malletL` bone so the triangle keeps its hang while the paw
       * stays in line with its forearm ({@link trianglePaw}).
       */
      readonly piece: Quat;
    }
  | {
      readonly kind: 'free';
      readonly arm: ArmRig;
      /** The paw on the instrument while the player plays, or `null` for an arm that hangs. */
      readonly steady: PawPlace | null;
    };

export interface PawPlace {
  /** In the model axes. */
  readonly wrist: Vec3;
  /** The world rotation of the hand from the bind pose. */
  readonly hand: Quat;
}

export interface PercussionRig {
  readonly instrument: PercussionInstrument;
  readonly hold: PercussionHold;
  /** In meters. */
  readonly headHeight: number;
  readonly chestBind: Vec3;
  /**
   * The chest with only `PercussionHold.lean`, so the roll of a mallet across the forearm
   * (`strikeRoll`) does not change with the motion of the body.
   */
  readonly steadyChest: SteadyChest;
  readonly left: PercussionSide;
  readonly right: PercussionSide;
  /** The targets of the instrument, by `targetKeyOf()`. */
  readonly targets: ReadonlyMap<number, StrikeTarget>;
  /** The target of each hand before its first strike. */
  readonly restL: StrikeTarget;
  readonly restR: StrikeTarget;
  /** The left arm in the rest pose, and when it does not play (design 5.2, 5.3). */
  readonly hangL: HangingArm;
  readonly hangR: HangingArm;
  readonly legs: PlantedLegs | null;
  /** The height of the shoulder joints above the spine joint in the bind pose, in meters. */
  readonly lever: number;
  /** The move of the instrument from its bind place, in meters, in the model axes. */
  readonly place: Vec3;
  /**
   * The crash point of the hand cymbals at the damp against the chest, in the model axes, or
   * `null`.
   */
  readonly dampPlace: Vec3 | null;
  readonly dampHands: readonly [left: DampHand | null, right: DampHand | null];
  readonly switch: SwitchRig | null;
}

interface SteadyChest {
  /** The place of the `chest` bone, in the model axes. */
  readonly position: Vec3;
  /** The world rotation of the `chest` bone from the bind pose. */
  readonly rotation: Quat;
}

/**
 * The places of the paws of the small percussion player with the held tambourine and at the trap
 * table (design 5.3).
 */
interface SwitchRig {
  readonly tambourine: PawPlace;
  readonly tableTambourine: PawPlace;
  readonly tableTriangle: PawPlace;
  readonly tableBeater: PawPlace;
  /** The middle of the head of the held tambourine, and the unit normal out of it. */
  readonly head: StrikeTarget;
  /** The unit direction on the head from its middle toward the right paw. */
  readonly toRight: Vec3;
  /**
   * The world rotation of the right hand that strikes the head: the palm faces the head, and the
   * fingers point forward and to the left so the wrist stays out of the belly.
   */
  readonly fingerHand: Quat;
  /** The tip of the middle claw of the right paw in the bind pose, from the bind wrist. */
  readonly tip: Vec3;
  /**
   * The bind of each body paw (`bodyForearmTurn()`): a switch mixes paw turns in the frame of the
   * body forearm.
   */
  readonly pawBinds: Readonly<Record<'L' | 'R', PawBind>>;
}

export type DampHand =
  | {
      readonly kind: 'palm';
      /** In the model axes. */
      readonly wrist: Vec3;
      /** The world rotation of the hand from the bind pose. */
      readonly hand: Quat;
    }
  | {
      readonly kind: 'grip';
      /** In the model axes. */
      readonly grip: Vec3;
      /** The share of `MalletAcross.pitch`. */
      readonly share: number;
      /**
       * True: keep the direction of the mallet at its target (`FingersDamp`). False: point from
       * the home to `grip` (`EdgeDamp`).
       */
      readonly keep: boolean;
      /**
       * The height that the lowest point of the paw goes to at the damp, in meters, or `null`
       * (`FingersDamp`).
       */
      readonly touch: number | null;
      /**
       * The corners of the paw in the bind pose, from the bind wrist (three numbers for each), for
       * `touch`, or empty.
       */
      readonly paw: Float32Array;
      /**
       * The shortest time of the move of the paw to the grip and back, in seconds, or 0 for
       * `DAMP_MOTION`.
       */
      readonly moveSec: number;
      /** The lift of the paw in the middle of its move, in meters (`FingersDamp.arc`). */
      readonly arc: number;
    };

function findTarget(model: PlayerModel, test: (t: PlayTarget) => boolean): PlayTarget {
  const target = model.instrument.targets.find(test);
  if (!target) {
    throw new Error(`The ${model.instrument.id} has no target for the pose.`);
  }
  return target;
}

/** Gives a target of a piece in the model axes of the bind pose. */
function bindTarget(model: PlayerModel, target: PlayTarget, at: Vec3 = target.from): StrikeTarget {
  const placed = model.pieces.find((p) => p.piece.bone === target.bone);
  const turn = new Quaternion(...(placed?.at.rotation ?? IDENTITY));
  return {
    point: placePoint(model.pieces, { bone: target.bone, at }),
    normal: toVec3(new Vector3(...target.normal).applyQuaternion(turn).normalize()),
  };
}

/**
 * Gives the octave shift of a xylophone part, in semitones (design 5.3): puts the highest key in
 * the highest octave of the bars, because the short high bars stand nearest to the badger. Shifted
 * to the middle of the bars, 0% of a steel drum part (keys 53 to 62) hit within 5 mm, and shifted
 * to the top, 51%.
 */
export function xylophoneShift(lowest: number, highest: number): number {
  const [low, high] = XYLOPHONE.keys;
  if (lowest >= low && highest <= high) {
    return 0;
  }
  return 12 * Math.floor((high - highest) / 12);
}

function xylophoneBar(pitch: number, shift: number): number {
  const [low, high] = XYLOPHONE.keys;
  let key = pitch + shift;
  while (key < low) {
    key += 12;
  }
  while (key > high) {
    key -= 12;
  }
  return key;
}

/** Gives the key of the target of a note (`shift` is in semitones from {@link xylophoneShift}). */
export function targetKeyOf(
  instrument: PercussionInstrument,
  pitch: number,
  kettles = 4,
  shift = 0,
): number {
  switch (instrument) {
    case 'timpani':
      return kettleOf(pitch, kettles);
    case 'xylophone':
      return xylophoneBar(pitch, shift);
    case 'small-percussion':
      return pitch === TAMBOURINE_KEY ? 1 : 0;
    case 'bass-drum':
    case 'snare-drum':
    case 'cymbals':
      return 0;
    default: {
      const unhandled: never = instrument;
      throw new Error(`The instrument "${String(unhandled)}" is not percussion.`);
    }
  }
}

/**
 * Gives the index of the left kettle and of the right kettle beside the front gap (design 4.6,
 * `buildTimpani()`), with 0 for the largest kettle.
 */
export function frontKettles(kettles: number): readonly [number, number] {
  const split = Math.ceil(kettles / 2);
  return [split - 1, split];
}

/**
 * Selects the kettle index of a timpani MIDI key (design 5.3), with 0 for the largest kettle. On a
 * tie, the larger kettle plays the note.
 */
export function kettleOf(pitch: number, kettles: number): number {
  let best = 0;
  let distance = Infinity;
  for (const [i, [low, high]] of TIMPANI.keys.slice(0, kettles).entries()) {
    const d = Math.abs(pitch - (low + high) / 2);
    if (d < distance) {
      best = i;
      distance = d;
    }
  }
  return best;
}

interface PlatePair {
  readonly sides: readonly [PercussionSide, PercussionSide];
  /** The crash point of the damp against the chest. */
  readonly chest: Vec3;
}

/**
 * Gives the two hands of a pair of hand cymbals, writes key 0 into `targets`, and finds the crash
 * point of the chest damp (design 5.3).
 */
function pairOfPlates(
  model: PlayerModel,
  left: ArmRig,
  right: ArmRig,
  inH: (v: Vec3) => Vector3,
  targets: Map<number, StrikeTarget>,
): PlatePair {
  const middle = new Vector3(...left.bind.shoulder)
    .add(new Vector3(...right.bind.shoulder))
    .multiplyScalar(0.5);
  const crash = inH(PERCUSSION_PLACES.crash).add(middle);
  const plateTurn = toQuat(new Quaternion().setFromAxisAngle(Z_AXIS, CRASH_MOTION.tilt));
  const normal = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(...plateTurn));
  targets.set(0, { point: toVec3(crash), normal: toVec3(normal) });
  const rim = (bone: 'malletL' | 'malletR') => {
    const target = findTarget(model, (t) => t.kind === 'plate' && t.bone === bone);
    const { point } = bindTarget(model, target);
    const to = bindTarget(model, target, target.to).point;
    return { point, radius: new Vector3(...point).distanceTo(new Vector3(...to)) };
  };
  const [rimL, rimR] = [rim('malletL'), rim('malletR')];
  const plate = (arm: ArmRig, at: typeof rimL, sign: -1 | 1): PercussionSide => ({
    kind: 'plate',
    arm,
    face: at.point,
    sign,
    turn: plateTurn,
    radius: at.radius,
  });
  const damp = PERCUSSION_HOLDS.cymbals.damp;
  const radius = Math.max(rimL.radius, rimR.radius);
  const y = crash.y - damp.drop * model.body.headHeight;
  const front = frontmostTrunk(model, (k) => y - radius + (2 * radius * k) / FRONT_POINTS);
  const z = Number.isFinite(front) ? front - radius - damp.room * model.body.headHeight : crash.z;
  return {
    sides: [plate(left, rimL, -1), plate(right, rimR, 1)],
    chest: [crash.x, y, Math.max(z, crash.z)],
  };
}

/** The number of steps between the heights at which {@link frontmostTrunk} measures. */
const FRONT_POINTS = 16;

/**
 * Gives the least z of the front of the trunk on the middle line across `k` from 0 to
 * `FRONT_POINTS`, or `Infinity` where the trunk has no front.
 */
function frontmostTrunk(model: PlayerModel, height: (k: number) => number): number {
  let front = Infinity;
  for (let k = 0; k <= FRONT_POINTS; k++) {
    const z = trunkFront(model, 0, height(k));
    if (z !== null) {
      front = Math.min(front, z);
    }
  }
  return front;
}

/**
 * Finds the move of a drum on a stand from its bind place to fit the body, in meters in the model
 * axes (design 5.3). The drum only goes up and forward.
 */
function fitDrumPlace(
  model: PlayerModel,
  fit: DrumFit,
  head: Vec3,
  radius: number,
  arms: readonly ArmRig[],
): Vec3 {
  const h = model.body.headHeight;
  const shoulder = (arm: ArmRig): Vector3 => new Vector3(...arm.bind.shoulder);
  const elbows = arms.map(
    (arm) => arm.bind.shoulder[1] - shoulder(arm).distanceTo(new Vector3(...arm.bind.elbow)),
  );
  const shoulders = arms.map((arm) => arm.bind.shoulder[1]);
  const mean = (values: readonly number[]): number =>
    values.reduce((sum, v) => sum + v, 0) / Math.max(values.length, 1);
  const high = mean(shoulders);
  const room = fit.gap * h;
  // The player faces -z, so the near rim is at the larger z.
  const rim = head[2] + radius;
  const forwardAt = (top: number): number => {
    const front = frontmostTrunk(model, (k) => top + (k / FRONT_POINTS) * (high - top));
    return Number.isFinite(front) ? Math.max(0, rim - (front - room)) : 0;
  };
  const share = room > 0 ? Math.min(1, forwardAt(head[1]) / room) : 0;
  const raise = share * Math.max(0, mean(elbows) - fit.drop * h - head[1]);
  return [0, raise, -forwardAt(head[1] + raise)];
}

export function percussionRig(model: PlayerModel, instrument: PercussionInstrument): PercussionRig {
  // A suspended cymbal has a target on its top, and the pair of hand cymbals has none.
  const suspended =
    instrument === 'cymbals' && model.instrument.targets.some((t) => t.kind === 'head');
  const hold: PercussionHold = suspended ? SUSPENDED_CYMBAL_HOLD : PERCUSSION_HOLDS[instrument];
  const h = model.body.headHeight;
  const left = armRig(model, 'L');
  const right = armRig(model, 'R');
  const inH = (v: Vec3): Vector3 => new Vector3(...v).multiplyScalar(h);
  const fromShoulder = (arm: ArmRig, v: Vec3): Vector3 =>
    inH(v).add(new Vector3(...arm.bind.shoulder));
  const malletHead = (bone: 'malletL' | 'malletR'): Vec3 =>
    bindTarget(
      model,
      findTarget(model, (t) => t.kind === 'mallet-head' && t.bone === bone),
    ).point;
  // The grip is the origin of the mallet bone.
  const malletLength = (bone: 'malletL' | 'malletR'): number => {
    const head = malletHead(bone);
    const grip = model.skeleton.positions[boneIndex(bone)] ?? head;
    return new Vector3(...head).distanceTo(new Vector3(...grip));
  };
  const place: Vec3 = hold.fit
    ? fitDrumPlace(
        model,
        hold.fit,
        bindTarget(
          model,
          findTarget(model, (t) => t.kind === 'head'),
        ).point,
        SNARE_DRUM.radius,
        [left, right],
      )
    : [0, 0, 0];
  const homeOf = (arm: ArmRig): Vec3 => {
    const [x, y, z] = hold.home;
    return [arm.side === 'L' ? -x : x, y, z];
  };
  const malletTilt = (arm: ArmRig, turn: Quaternion): number => {
    const forearm = new Vector3(...arm.bind.wrist).sub(new Vector3(...arm.bind.elbow)).normalize();
    const along = new Vector3(1, 0, 0).applyQuaternion(turn);
    return Math.asin(MathUtils.clamp(along.dot(forearm), -1, 1));
  };
  const mallet = (arm: ArmRig, bone: 'malletL' | 'malletR'): PercussionSide => {
    const turn = new Quaternion(
      ...(model.pieces.find((placed) => placed.piece.bone === bone)?.at.rotation ?? IDENTITY),
    );
    return {
      kind: 'mallet',
      arm,
      head: malletHead(bone),
      home: toVec3(fromShoulder(arm, homeOf(arm)).add(new Vector3(...place))),
      gripRise: hold.gripRise === null ? null : hold.gripRise * h,
      top: hold.top,
      across:
        hold.across && hold.across.pitch !== null && arm.side === 'R'
          ? { ...hold.across, pitch: hold.across.pitch * hold.pitchR }
          : hold.across,
      tilt: malletTilt(arm, turn),
      length: malletLength(bone),
      inverse: toQuat(turn.clone().invert()),
      strikeRoll: hold.strikeRoll,
    };
  };
  const targets = new Map<number, StrikeTarget>();
  const heads = model.instrument.targets.filter((t) => t.kind === 'head');
  let sides: readonly [PercussionSide, PercussionSide];
  let dampPlace: Vec3 | null = null;
  let dampHands: readonly [DampHand | null, DampHand | null] = [null, null];
  switch (instrument) {
    case 'timpani':
      for (const [i, head] of heads.entries()) {
        const move = hold.rim > 0 ? kettleHeadRadius(i) - hold.rim : 0;
        targets.set(i, towardPlayer(bindTarget(model, head), move));
      }
      sides = [mallet(left, 'malletL'), mallet(right, 'malletR')];
      break;
    case 'cymbals':
      if (suspended) {
        const top = bindTarget(
          model,
          findTarget(model, (t) => t.kind === 'head'),
        );
        targets.set(0, top);
        sides = [mallet(left, 'malletL'), mallet(right, 'malletR')];
        if (hold.damp?.kind === 'edge') {
          dampHands = pawsOnRim(top.point, hold.damp, [left, right], h, [
            gripAtStrike(offsetTarget(top, hold.offsetL), sides[0]),
            gripAtStrike(offsetTarget(top, hold.offsetR), sides[1]),
          ]);
        }
      } else {
        const plates = pairOfPlates(model, left, right, inH, targets);
        sides = plates.sides;
        dampPlace = plates.chest;
      }
      break;
    case 'bass-drum': {
      const head = bindTarget(
        model,
        findTarget(model, (t) => t.kind === 'head'),
      );
      targets.set(0, head);
      sides = [
        { kind: 'free', arm: left, steady: palmOnFarHead(head, HOOP_PAW, h) },
        mallet(right, 'malletR'),
      ];
      if (hold.damp?.kind === 'palm') {
        dampHands = [palmOnFarHead(head, hold.damp, h), null];
      }
      break;
    }
    case 'snare-drum':
      targets.set(
        0,
        offsetTarget(
          bindTarget(
            model,
            findTarget(model, (t) => t.kind === 'head'),
          ),
          place,
        ),
      );
      sides = [mallet(left, 'malletL'), mallet(right, 'malletR')];
      break;
    case 'xylophone': {
      const bars = findTarget(model, (t) => t.kind === 'bars');
      const [low, high] = bars.keys ?? [0, -1];
      for (let key = low; key <= high; key++) {
        targets.set(key, bindTarget(model, bars, xylophoneBarPosition(key)));
      }
      sides = [mallet(left, 'malletL'), mallet(right, 'malletR')];
      break;
    }
    case 'small-percussion': {
      const clip = fromShoulder(left, PERCUSSION_PLACES.triangleClip);
      const clipBind = model.skeleton.positions[boneIndex('malletL')] ?? toVec3(clip);
      const hand = new Quaternion(...PERCUSSION_PLACES.triangleTurn);
      const bindWrist = new Vector3(...left.bind.wrist);
      const held = (point: Vec3): Vector3 =>
        new Vector3(...point).sub(bindWrist).applyQuaternion(hand);
      const paw = trianglePaw(left, clip, new Vector3(...clipBind), hold.poleL);
      const wrist = toVec3(clip.clone().sub(held(clipBind)));
      const pawWrist = toVec3(
        clip.clone().sub(new Vector3(...clipBind).sub(bindWrist).applyQuaternion(paw)),
      );
      const barTarget = findTarget(model, (t) => t.kind === 'bar');
      const bar = bindTarget(model, barTarget);
      targets.set(0, {
        point: toVec3(held(bar.point).add(new Vector3(...wrist))),
        normal: toVec3(new Vector3(...bar.normal).applyQuaternion(hand)),
      });
      const onTable = bindTarget(
        model,
        findTarget(model, (t) => t.kind === 'head' && t.bone === 'instrument'),
      );
      targets.set(1, offsetTarget(onTable, [TAMBOURINE_HOLD.rimSpot, 0, 0]));
      for (const [key, local, inward] of triangleCorner()) {
        const placed = bindTarget(model, { ...barTarget, normal: inward }, local);
        targets.set(key, {
          point: toVec3(held(placed.point).add(new Vector3(...wrist))),
          normal: toVec3(
            new Vector3(...placed.normal)
              .applyQuaternion(hand)
              .add(new Vector3(0, 0, TRIANGLE_ROLL.front))
              .normalize(),
          ),
        });
      }
      sides = [
        {
          kind: 'hold',
          arm: left,
          wrist: pawWrist,
          hand: toQuat(paw),
          piece: toQuat(paw.clone().invert().multiply(hand)),
        },
        mallet(right, 'malletR'),
      ];
      break;
    }
    default: {
      const unhandled: never = instrument;
      throw new Error(`The instrument "${String(unhandled)}" is not percussion.`);
    }
  }
  const ordered = [...targets.values()].toSorted((a, b) => a.point[0] - b.point[0]);
  const fallback: StrikeTarget = { point: [0, 0, 0], normal: [0, 1, 0] };
  const [frontL, frontR] = frontKettles(targets.size);
  const pair = hold.pair;
  const restL = (pair ? targets.get(frontL) : undefined) ?? ordered[0] ?? fallback;
  const restR = (pair ? targets.get(frontR) : undefined) ?? ordered.at(-1) ?? fallback;
  if (hold.damp?.kind === 'fingers') {
    const { damp } = hold;
    const spot = (rest: StrikeTarget, offset: Vec3, side: PercussionSide): DampHand => {
      const { arm } = side;
      const target = offsetTarget(rest, offset);
      // The move toward the player at which the grip is the reach from the shoulder joint, at
      // most to the least distance from the near rim.
      const [x, , z] = target.point;
      const length = Math.hypot(x, z) || 1;
      const [sx, , sz] = arm.bind.shoulder;
      const ux = -x / length;
      const uz = -z / length;
      const dx = x - sx;
      const dz = z - sz;
      const b = dx * ux + dz * uz;
      const reach = damp.reach[arm.side === 'L' ? 0 : 1] * h;
      const c = dx * dx + dz * dz - reach * reach;
      const ahead = -b - Math.sqrt(Math.max(0, b * b - c));
      const move = MathUtils.clamp(c > 0 ? ahead : 0, 0, hold.rim - damp.rim);
      const point = towardPlayer(target, move).point;
      const grip = new Vector3(point[0], point[1] + damp.up * h, point[2]);
      // The smooth step of the move is 1.5 times faster than its mean speed at its middle.
      const struck = gripAtStrike(target, side);
      return {
        kind: 'grip',
        grip: toVec3(grip),
        share: damp.share,
        keep: true,
        touch: target.point[1] - damp.press * h,
        paw: pawCorners(model, arm),
        moveSec: (1.5 * grip.distanceTo(struck)) / damp.speed,
        arc: damp.arc * h,
      };
    };
    dampHands = [spot(restL, hold.offsetL, sides[0]), spot(restR, hold.offsetR, sides[1])];
  }
  // The lean turns the `spine` bone forward, and the chest follows it (`writeBody()`).
  const chestBind = model.skeleton.positions[boneIndex('chest')] ?? [0, 0, 0];
  const spineBind = new Vector3(...(model.skeleton.positions[boneIndex('spine')] ?? chestBind));
  const leaned = new Quaternion().setFromAxisAngle(X_AXIS, -hold.lean);
  return {
    instrument,
    hold,
    headHeight: h,
    chestBind,
    steadyChest: {
      position: toVec3(
        new Vector3(...chestBind).sub(spineBind).applyQuaternion(leaned).add(spineBind),
      ),
      rotation: toQuat(leaned),
    },
    left: sides[0],
    right: sides[1],
    targets,
    restL: offsetTarget(restL, hold.offsetL),
    restR: offsetTarget(restR, hold.offsetR),
    hangL: hangingArm(model, left, sides[0].kind === 'free' ? FREE_HANG : undefined),
    hangR: hangingArm(model, right),
    legs: hold.side ? plantedLegs(model) : null,
    lever: left.bind.shoulder[1] - (model.skeleton.positions[boneIndex('spine')]?.[1] ?? 0),
    place,
    dampPlace,
    dampHands,
    switch: instrument === 'small-percussion' ? switchRig(model, left, right, inH) : null,
  };
}

/** Gives the paw place that puts a piece on the trap table while keeping the piece in the paw. */
function tablePaw(
  model: PlayerModel,
  arm: ArmRig,
  bone: 'malletL' | 'malletR',
  place: TablePlace,
): PawPlace {
  const hand = new Quaternion(...place.hand);
  const origin = new Vector3(...(model.skeleton.positions[boneIndex(bone)] ?? arm.bind.wrist));
  const wrist = new Vector3(...place.at).sub(
    origin.sub(new Vector3(...arm.bind.wrist)).applyQuaternion(hand),
  );
  return { wrist: toVec3(wrist), hand: toQuat(hand) };
}

/**
 * Gives the rotation that turns `fromA` to `toA` exactly, and `fromB` to `toB` as near as the
 * first permits.
 */
function turnOfPair(fromA: Vector3, fromB: Vector3, toA: Vector3, toB: Vector3): Quaternion {
  const basis = (a: Vector3, b: Vector3): Matrix4 => {
    const x = a.clone().normalize();
    const y = b.clone().projectOnPlane(x).normalize();
    return new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y));
  };
  const target = basis(toA, toB);
  return new Quaternion().setFromRotationMatrix(target.multiply(basis(fromA, fromB).transpose()));
}

function switchRig(
  model: PlayerModel,
  left: ArmRig,
  right: ArmRig,
  inH: (v: Vec3) => Vector3,
): SwitchRig {
  const t = TAMBOURINE_HOLD;
  const held = bindTarget(
    model,
    findTarget(model, (target) => target.kind === 'head' && target.bone === 'malletL'),
  );
  const middle = inH(t.head).add(new Vector3(...left.bind.shoulder));
  const face = new Vector3(...t.face).normalize();
  const toGrip = new Vector3(...t.grip).projectOnPlane(face).normalize();
  const pinch = new Vector3(...(model.skeleton.positions[boneIndex('malletL')] ?? left.bind.wrist));
  const bindHead = new Vector3(...held.point);
  const hand = turnOfPair(new Vector3(...held.normal), pinch.sub(bindHead), face, toGrip);
  const wrist = middle
    .clone()
    .sub(bindHead.sub(new Vector3(...left.bind.wrist)).applyQuaternion(hand));
  const toRight = new Vector3(...right.bind.shoulder).sub(middle).projectOnPlane(face).normalize();
  const fingersTo = new Vector3(-1, 0, 0).sub(toRight).projectOnPlane(face).normalize();
  // The tip of the middle claw: the lowest corner of the fingers of the right paw in the bind pose.
  const { positions, bones } = model.mesh;
  const fingers = boneIndex('fingersR');
  let tip = new Vector3(...right.bind.wrist);
  for (let c = 0; c < bones.length; c++) {
    const y = positions[c * 3 + 1] ?? Infinity;
    if (bones[c] === fingers && y < tip.y) {
      tip = new Vector3(positions[c * 3] ?? 0, y, positions[c * 3 + 2] ?? 0);
    }
  }
  return {
    tambourine: { wrist: toVec3(wrist), hand: toQuat(hand) },
    tableTambourine: tablePaw(model, left, 'malletL', TABLE_PLACES.tambourine),
    tableTriangle: tablePaw(model, left, 'malletL', TABLE_PLACES.triangle),
    tableBeater: tablePaw(model, right, 'malletR', TABLE_PLACES.beater),
    head: { point: toVec3(middle), normal: toVec3(face) },
    toRight: toVec3(toRight),
    fingerHand: toQuat(pawTurn('R', face.clone().negate(), fingersTo)),
    tip: toVec3(tip.sub(new Vector3(...right.bind.wrist))),
    pawBinds: { L: pawBindOf(model.bodyRig.arms.L), R: pawBindOf(model.bodyRig.arms.R) },
  };
}

/**
 * Gives `[normal, up, toward]` for a drum head that stands on its side; the player faces -z (design
 * 5.3).
 */
function headAxes(normal: Vec3): readonly [normal: Vector3, up: Vector3, toward: Vector3] {
  const n = new Vector3(...normal);
  const toward = new Vector3().crossVectors(n, Y_AXIS).normalize();
  if (toward.z < 0) {
    toward.negate();
  }
  return [n, Y_AXIS.clone(), toward];
}

/**
 * Gives the free paw on the far head of the bass drum (`h` is the head height in meters, design
 * 5.3).
 */
function palmOnFarHead(
  near: StrikeTarget,
  rule: Pick<PalmDamp, 'wrist' | 'fingers' | 'yaw'>,
  h: number,
): Extract<DampHand, { kind: 'palm' }> {
  const [n, up, toward] = headAxes(near.normal);
  const middle = new Vector3(...near.point).addScaledVector(n, -BASS_DRUM.depth);
  const wrist = middle
    .addScaledVector(n, -rule.wrist[0] * h)
    .addScaledVector(up, rule.wrist[1] * h)
    .addScaledVector(toward, rule.wrist[2] * h);
  const fingers = toward
    .clone()
    .multiplyScalar(-Math.cos(rule.fingers))
    .addScaledVector(up, -Math.sin(rule.fingers));
  const hand = new Quaternion()
    .setFromAxisAngle(Y_AXIS, -rule.yaw)
    .multiply(pawTurn('L', n, fingers));
  return { kind: 'palm', wrist: toVec3(wrist), hand: toQuat(hand) };
}

function gripAtStrike(target: StrikeTarget, side: PercussionSide): Vector3 {
  const struck = new Vector3(...target.point);
  if (side.kind === 'mallet') {
    const along = struck
      .clone()
      .sub(new Vector3(...side.home))
      .normalize();
    struck.addScaledVector(along, -side.length);
  }
  return struck;
}

/**
 * Gives the damp grips at the rim of the suspended cymbal (`h` is the head height in meters, design
 * 5.3).
 */
function pawsOnRim(
  middle: Vec3,
  rule: EdgeDamp,
  arms: readonly [ArmRig, ArmRig],
  h: number,
  struck: readonly [Vector3, Vector3],
): readonly [DampHand, DampHand] {
  const paw = (arm: ArmRig, from: Vector3): DampHand => {
    const center = new Vector3(...middle);
    const out = new Vector3(...arm.bind.shoulder)
      .sub(center)
      .setY(0)
      .normalize()
      .applyAxisAngle(Y_AXIS, (arm.side === 'L' ? 1 : -1) * rule.around);
    const grip = center
      .addScaledVector(out, rule.rim + rule.grip[0] * h)
      .add(new Vector3(0, rule.grip[1] * h, 0));
    return {
      kind: 'grip',
      grip: toVec3(grip),
      share: rule.share,
      keep: false,
      touch: null,
      paw: new Float32Array(),
      // The smooth step of the move is 1.5 times faster than its mean speed at its middle.
      moveSec: (1.5 * grip.distanceTo(from)) / rule.speed,
      arc: 0,
    };
  };
  return [paw(arms[0], struck[0]), paw(arms[1], struck[1])];
}

/**
 * Gives the corners of the hand bone in the bind pose, from the bind wrist, with no two equal
 * corners (three numbers for each).
 */
function pawCorners(model: PlayerModel, arm: ArmRig): Float32Array {
  const { positions, bones } = model.mesh;
  const hand = boneIndex(arm.side === 'L' ? 'handL' : 'handR');
  const [wx, wy, wz] = arm.bind.wrist;
  const seen = new Set<string>();
  const out: number[] = [];
  for (let c = 0; c < bones.length; c++) {
    if (bones[c] !== hand) {
      continue;
    }
    const x = positions[c * 3] ?? 0;
    const y = positions[c * 3 + 1] ?? 0;
    const z = positions[c * 3 + 2] ?? 0;
    const key = `${x} ${y} ${z}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(x - wx, y - wy, z - wz);
    }
  }
  return Float32Array.from(out);
}

/**
 * Gives the world rotation of a paw from the bind pose (the palm faces in, the fingers point down,
 * and the thumb points forward) to unit `palm` and `fingers` directions.
 */
function pawTurn(side: 'L' | 'R', palm: Vector3, fingers: Vector3): Quaternion {
  const sign = side === 'L' ? 1 : -1;
  const thumb = new Vector3().crossVectors(palm, fingers).multiplyScalar(sign);
  const target = new Matrix4().makeBasis(palm, fingers, thumb);
  const bind = new Matrix4().makeBasis(
    new Vector3(sign, 0, 0),
    new Vector3(0, -1, 0),
    new Vector3(0, 0, -1),
  );
  return new Quaternion().setFromRotationMatrix(target.multiply(bind.transpose()));
}

/** Moves `target` by `offset`, in meters. */
export function offsetTarget(target: StrikeTarget, offset: Vec3): StrikeTarget {
  const point = new Vector3(...target.point).add(new Vector3(...offset));
  return { point: toVec3(point), normal: target.normal };
}

/**
 * Writes the directions across a forearm in the frame of the elbow (`poseBodyBones()`, design
 * 5.3): `up` is the mallet direction with no twist of the paw on the forearm, and `out` is the
 * hinge turned to the out side of the hand (-x for the left hand).
 */
export function acrossAxes(
  forearm: Vector3,
  upper: Vector3,
  side: 'L' | 'R',
  up: Vector3,
  out: Vector3,
): void {
  out.crossVectors(upper, forearm);
  if (out.lengthSq() < 1e-8) {
    out.set(1, 0, 0);
  }
  out.normalize();
  up.crossVectors(out, forearm).normalize();
  if ((side === 'L' ? -1 : 1) * out.x < 0) {
    out.negate();
  }
}

/** Moves `target` toward the origin on the floor plane by `distance`, in meters. */
function towardPlayer(target: StrikeTarget, distance: number): StrikeTarget {
  const [x, , z] = target.point;
  const length = Math.hypot(x, z);
  if (distance === 0 || length === 0) {
    return target;
  }
  return offsetTarget(target, [(-x / length) * distance, 0, (-z / length) * distance]);
}

/**
 * Gives the world rotation of the left paw that holds the clip of the triangle in line with its
 * forearm (design 5.3). With a turn of 90°, the paw twisted 84° at the wrist and its skin stood up
 * as a flat fin. Because the wrist follows the hand and the forearm follows the wrist, it solves
 * the arm four times.
 */
function trianglePaw(arm: ArmRig, clip: Vector3, pinch: Vector3, pole: Vec3): Quaternion {
  const shoulder = new Vector3(...arm.bind.shoulder);
  const elbow = new Vector3(...arm.bind.elbow);
  const bindWrist = new Vector3(...arm.bind.wrist);
  const upper = elbow.distanceTo(shoulder);
  const lower = bindWrist.distanceTo(elbow);
  const bindFore = bindWrist.clone().sub(elbow).normalize();
  const toPinch = pinch.clone().sub(bindWrist);
  const poleAt = new Vector3(...pole);
  const hand = new Quaternion(...PERCUSSION_PLACES.triangleTurn);
  const down = new Vector3(0, -1, 0);
  for (let pass = 0; pass < 4; pass++) {
    const wrist = clip.clone().sub(toPinch.clone().applyQuaternion(hand));
    const joints = solveTwoBone(shoulder, wrist, upper, lower, poleAt);
    const fore = joints.wrist.clone().sub(joints.elbow).normalize();
    hand.setFromUnitVectors(bindFore, fore);
    // The roll around the forearm that turns the grip line of the paw nearest to the hanging clip.
    const line = new Vector3(...TRIANGLE_GRIP_LINE).applyQuaternion(hand);
    line.addScaledVector(fore, -line.dot(fore));
    const hang = down.clone().addScaledVector(fore, -down.dot(fore));
    const roll = Math.atan2(new Vector3().crossVectors(line, hang).dot(fore), line.dot(hang));
    hand.premultiply(new Quaternion().setFromAxisAngle(fore, roll));
  }
  return hand;
}
