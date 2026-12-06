import { MathUtils, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import { harpStringPosition } from '../models/instruments/harp.ts';
import { placePoint } from '../models/instruments/hold.ts';
import type { PlacedPiece } from '../models/instruments/hold.ts';
import { pianoKeyFront } from '../models/instruments/piano.ts';
import { IDENTITY, ORIGIN, toVec3 } from '../models/tuples.ts';
import type { Quat, Vec3 } from '../models/tuples.ts';
import type { Steps } from '../score/steps.ts';
import type { PlayerNote } from '../score/types.ts';
import { Z_AXIS } from './axes.ts';
import { mixPole, mixRotation } from './blend.ts';
import type { InstrumentOf } from './family.ts';
import { createFrame, posePoint, setBoneRotation, setFromBasis } from './frames.ts';
import type { TorsoFrames } from './frames.ts';
import {
  HAND_MOTION,
  buildHandTrack,
  createHandState,
  handStateAt,
  splitHands,
} from './hand-notes.ts';
import type {
  HandAction,
  HandNote,
  HandReach,
  HandState,
  HandTrack,
  HandTurns,
  PalmMeans,
} from './hand-notes.ts';
import {
  ARM_REACH,
  armRig,
  createArmTask,
  limitReach,
  poseShoulder,
  writeArm,
  writeCurl,
} from './ik.ts';
import { lapHand } from './lap.ts';
import type { LapHand } from './lap.ts';
import type { ArmRig } from './ik.ts';
import { pedalFoot } from './pedal.ts';
import { clamp01 } from '../math.ts';
import type { PedalFoot } from './pedal.ts';
import { buildDigitTrack } from './piano-digits.ts';
import type { DigitTrack } from './piano-digits.ts';
import { POLAR_BEAR_PAW, clawOffset, planFingeringSteps } from './piano-fingering.ts';
import type { PianoFingering } from './piano-fingering.ts';
import { harpFeet } from './harp-feet.ts';
import type { HarpFeet } from './harp-feet.ts';
import { HARP_FINGERING, planHarpFingerings } from './harp-fingering.ts';
import type { HarpFingering } from './harp-fingering.ts';

export type HandsInstrument = InstrumentOf<'keyboard' | 'harp'>;

/**
 * The values of the hold of the piano and the harp (design 5.3). The directions are in the model
 * axes of the bind pose: the player faces -z, and its left is -x.
 */
interface HandsHold {
  readonly action: HandAction;
  /** In the axes of the instrument piece. The piano ignores `scale`. */
  readonly keyPoint: (key: number, scale: number) => Vec3;
  /**
   * The palm is this far from its key, in head heights `H`, in the instrument axes, so a larger
   * body keeps its hold.
   */
  readonly palmL: Vec3;
  readonly palmR: Vec3;
  /** The move of each palm for its highest keys, in the axes of the instrument piece. */
  readonly highL: HighPalm | null;
  readonly highR: HighPalm | null;
  /** The side of the palm, in the axes of the instrument piece. */
  readonly faceL: Vec3;
  readonly faceR: Vec3;
  /**
   * The direction of the fingers, in the axes of the instrument piece, or `null` for the line from
   * the shoulder to the palm.
   */
  readonly aimL: Vec3 | null;
  readonly aimR: Vec3 | null;
  /** The forward lean of the spine in the playing pose, in radians. */
  readonly lean: number;
  /** The forward lean of the spine in the rest pose, in radians. */
  readonly restLean: number;
  /** In radians. */
  readonly restHeadLift: number;
  /**
   * In radians for each meter of the mean side offset of the two palms from the middle of the
   * body.
   */
  readonly sideLean: number;
  /** In radians. */
  readonly sideLeanMax: number;
  /** In radians: the shoulders stay low, as the shoulders of a real pianist. */
  readonly shoulderDrop: number;
  readonly reach: HandReach;
  /** The widest chord of one hand, in semitones. */
  readonly span: number;
  /** The most keys of a chord of one hand. */
  readonly most: number;
  /**
   * The least distance between the middles of the keys of the two hands, in semitones, or 0 for no
   * limit.
   */
  readonly apart: number;
  /** The directions to which the elbows point. */
  readonly poleL: Vec3;
  readonly poleR: Vec3;
  /** The curl of the fingers on the keys or the strings, and after a pluck, in radians. */
  readonly curl: number;
  readonly curlClosed: number;
  /**
   * The bend of the thumb after a pluck, in radians, or 0 when the thumb does not close alone.
   */
  readonly thumbClosed: number;
  /**
   * The move of each wrist at the middle of the change from rest to play, in head heights: out,
   * up, and forward.
   */
  readonly restArc: Vec3;
  readonly restL: RestingHand;
  readonly restR: RestingHand;
}

/** A hand in the rest pose, in its lap (design 5.3). */
type RestingHand = LapHand & {
  /** The direction to which the elbow points, out to the side of the body. */
  readonly pole: Vec3;
};

/** The move of a palm for its highest keys. */
interface HighPalm {
  /** The key at which the move starts. */
  readonly from: number;
  /** The key at which the move is full. */
  readonly to: number;
  /** The full move, in head heights `H`, in the axes of the instrument piece. */
  readonly offset: Vec3;
}

export const HANDS_HOLDS = {
  // The paw of the polar bear is longer than a white key, so the palm lies in front of the front
  // edge of the keys (`pianoKeyFront()`) and the curled claws lie on the key tops. `palmL` and
  // `palmR` differ because the two paws of the mesh differ.
  // The pose follows a professional pianist (`docs/reference/piano-technique.md`): the lean of 6°
  // and the shoulder drop of 4° bend the elbows 97° to 103°. A lean of 15° and a drop of 16° put
  // the trunk over the knees and bent the elbows 69° to 74°, and a lean of 8° folded 9 faces of
  // the left elbow and 13 of the right.
  // With `reach` to B♭4 and from C4, the arms went 10.6 cm (forearms) and 9.5 cm (upper arms) into
  // the trunk in the play, against 10.0 cm and 8.5 cm with this reach.
  // On the lifted piano, the case front stands above the rest paws: a `restArc` of 0.2 H up and
  // 0.15 H forward put the paws 3.1 cm into the case in the lift and 3.5 cm in the lowering,
  // 0.35 H up and 0.05 H forward 0.4 cm and 2.1 cm, and 0.5 H up and 0.1 H forward 0.4 cm and
  // 0.8 cm.
  piano: {
    action: 'strike',
    keyPoint: pianoKeyFront,
    palmL: [0, 0.13529, 0.092244],
    palmR: [0, 0.155395, 0.092244],
    highL: null,
    highR: null,
    faceL: [0, -1, 0],
    faceR: [0, -1, 0],
    aimL: null,
    aimR: null,
    lean: 6 * MathUtils.DEG2RAD,
    restLean: 8 * MathUtils.DEG2RAD,
    restHeadLift: 8 * MathUtils.DEG2RAD,
    // In the hold of 3 s after a stop at the outermost key, the breath turns the chest about 2°,
    // pushing the arm further into the belly. With 60° and 10° at most, the forearm went 5.8 cm
    // and the upper arm 6.2 cm in, against 4.0 cm and 3.9 cm with 80° and 18°. Elbows 0.1 up in
    // place of the side lean folded 10 faces of each arm in the play (limit 8).
    sideLean: 80 * MathUtils.DEG2RAD,
    sideLeanMax: 18 * MathUtils.DEG2RAD,
    shoulderDrop: 4 * MathUtils.DEG2RAD,
    reach: { leftHighest: 65, rightLowest: 63 },
    span: HAND_MOTION.span,
    most: Infinity,
    // The wide paws of the polar bear go up to 4.7 cm into each other when the palms are nearer
    // than 24 semitones. At 24 they go at most 0.2 cm in, and at 22 up to 1.1 cm. At 25 and more,
    // the right paw turns more than 15° further from its accepted grip.
    apart: 24,
    // With the elbows 0.3 down, the right arm goes 6.2 cm (forearm) and 7.5 cm (upper arm) into
    // the belly in the play, against 5.3 cm and 6.8 cm at 0.15 down. Level elbows go less deep,
    // but they fold 9 faces of each arm in the play, against 8 and 6 at 0.15 down.
    poleL: [-1, -0.15, 0.2],
    poleR: [1, -0.15, 0.2],
    curl: 30 * MathUtils.DEG2RAD,
    curlClosed: 30 * MathUtils.DEG2RAD,
    thumbClosed: 0,
    restArc: [0, 0.5, 0.1],
    // The rest pose follows a pianist before a performance (`docs/reference/piano-technique.md`,
    // section 8). The head lifts against `restLean` so the gaze is level and the face shows over
    // the lid. The offset lets the arms hang beside the belly: with 1.0 H up and 0.45 H forward
    // the paws sat at the chest, and offsets 0.5 H to 0.7 H up nearer the middle put the forearms
    // 1.0 cm to 5.5 cm into the belly. `along` 0.85 puts the wrists above the knee; `along` 1 put
    // the forearms 9.5 cm into the belly, against 1.4 cm here. The right paw turns in the plane of
    // its palm only toward a baton (`palmTurnAngle()` of `models/body-rig.ts`), so `restR.fingers`
    // turns 70° from the mirror of `restL.fingers`: the mirror swung the right paw 65° from its
    // bind and folded 17 faces of the inner wrist at rest, against 36° and 8 faces here.
    restL: {
      lap: { along: 0.85, offset: [-0.4, 0.5, -0.2] },
      palm: [0.3, -0.6, 1],
      fingers: [1, -0.3, 0],
      pole: [-1, 0, 0.3],
    },
    restR: {
      lap: { along: 0.85, offset: [0.4, 0.5, -0.2] },
      palm: [-0.3, -0.6, 1],
      fingers: [-0.08, -0.84, -0.53],
      pole: [1, 0, 0.3],
    },
  },
  // The pose follows a harpist (`docs/reference/harp-technique.md`). The short arms of the Tripo
  // fawn set the values, measured at 1/1.3 of the current size before the body and the harp grew
  // by 1.3 (design 4.4).
  // The spine stays erect (`lean` 0): with a lean of 3°, the muzzle touched the neck of the harp,
  // against a gap of at least 2.3 cm when erect.
  // For `palmL`, at 16 cm left of the strings the left fingers went up to 1.3 cm through the
  // strings, against 0 cm at 19 cm. For `faceL` (56° down), the paw swing is 74° at 45° down and
  // 70° at 50° (limit 70°), against 65° at 56°; at 63° the fingers went 3.9 cm through the
  // strings. For `aimL`, fingers along the line from the shoulder bent the left paw 86° to 91° on
  // its bind forearm.
  // For `faceR` (27° down and 20° back), at 6° down the right paw missed 1.3 % of its note targets
  // by up to 8.5 mm, and without the turn back the right forearm twisted 62° instead of 42°. For
  // `palmR`, the higher palm of the smaller harp bent the right elbow to 82° against 96°.
  // For `poleR`, the right elbow points out, up, and back to pass outside the top of the soundbox:
  // with `[1, -1, 0]`, the right upper arm went 1.7 cm into the soundbox in 17 % of the samples.
  // For `poleL`, `[-0.85, -1, 0]` put the left paw 4.4 cm into the body against 1.1 cm here, and
  // `[-0.85, -1.5, 0.5]` folded 7 faces of the left arm against 6.
  harp: {
    action: 'pluck',
    keyPoint: harpStringPosition,
    palmL: [-0.67, 1.01, 0.090569],
    palmR: [0.409, 0.24, 0.18],
    // The highest strings of the left hand lie near the chest, so from C3 to D4 the palm moves
    // nearer to the strings, down, and toward the column. With the move from F3 and 4 cm toward
    // the column, the left paw went 3.3 cm into the chest, against 0.8 cm here.
    highL: { from: 48, to: 62, offset: [0.181139, -0.271708, -0.271708] },
    // From B3 to C7, the right palm moves down the strings and away from them, as the right wrist
    // of a harpist comes near the soundboard in the upper register (section 4). With a move of 17
    // cm from G4, the right elbow bent to 74°, against 96° here.
    highR: { from: 59, to: 96, offset: [0.1806, -0.85, 0] },
    faceL: [1, -1.5, 0],
    faceR: [-1, -0.55, 0.4],
    aimL: [0, 1, 0.5],
    aimR: null,
    lean: 0,
    restLean: 0,
    restHeadLift: 0,
    sideLean: 0,
    sideLeanMax: 0,
    shoulderDrop: 0,
    // The right hand reaches down to G2 and the left hand up to D4
    // (`docs/reference/harp-technique.md`, section 7.9): with the limit G4, the left paw went
    // 6.2 cm into the chest, against 2.6 cm with D4. One hand reaches a tenth and plays at most
    // four strings (section 7.4).
    reach: { leftHighest: 62, rightLowest: 43 },
    span: 16,
    most: HARP_FINGERING.fingers,
    apart: 0,
    poleL: [-0.85, -1.2, 0.3],
    poleR: [1, 1, 0.3],
    curl: 15 * MathUtils.DEG2RAD,
    curlClosed: 60 * MathUtils.DEG2RAD,
    // After its pluck, the thumb bends over finger 2 (`docs/reference/harp-technique.md`, section
    // 7.3). The thumb of the deer takes about three quarters of the bend, and near 90° the root of
    // the right thumb shows a thin crease, so the bend stays at 50°.
    thumbClosed: 50 * MathUtils.DEG2RAD,
    restArc: [0, 0, 0],
    // The arms hang at the sides with each hoof against the outer thigh, as the arms of a harpist
    // hang loose in a rest (`docs/reference/harp-technique.md`, section 5). The deep belly covers
    // the thigh tops: with the palms at the front of the thighs, the hooves went 4 to 7 cm into
    // the belly, and with the palms 0.48 H up and 0.5 H forward they hung in the air while a right
    // elbow forward twisted the right paw 82°. With the palms square to the thighs, the paws twist
    // 49° and 33° (against 29° and 13° here), and turned 0.5 back the claws go 1.2 cm into the
    // thighs.
    restL: {
      lap: { along: 0.4, offset: [-0.36, 0.05, 0.1] },
      palm: [1, 0, 0.4],
      fingers: [0, -1, -0.2],
      pole: [-0.5, 0, 1],
    },
    restR: {
      lap: { along: 0.4, offset: [0.36, 0.05, 0.1] },
      palm: [-1, 0, 0.4],
      fingers: [0, -1, -0.2],
      pole: [0.5, 0, 1],
    },
  },
} as const satisfies Readonly<Record<HandsInstrument, HandsHold>>;

const BONES = {
  instrument: boneIndex('instrument'),
  root: boneIndex('root'),
} as const;

/** One hand of a piano or harp player in the bind pose. */
interface HandSide {
  readonly arm: ArmRig;
  /** The side of the palm, in the model axes. */
  readonly face: Vec3;
  /** In the model axes, or `null` for the line from the shoulder to the palm. */
  readonly aim: Vec3 | null;
  /** The hand in the rest pose, in its lap or on a string (design 5.3). */
  readonly rest: {
    /** In the model axes. */
    readonly wrist: Vec3;
    /** The world rotation of the `hand` bone. */
    readonly rotation: Quat;
    /** The direction to which the elbow points. */
    readonly pole: Vec3;
    /** In meters, in the model axes ({@link HandsHold.restArc}). */
    readonly arc: Vec3;
  };
}

/** The points of a piano or harp player in the bind pose that the pose needs. */
export interface HandsRig {
  readonly hold: HandsHold;
  /** In meters. */
  readonly headHeight: number;
  /** The scale of the instrument (`instrumentScale()` of `models/species.ts`). */
  readonly scale: number;
  readonly chestBind: Vec3;
  readonly pieces: readonly PlacedPiece[];
  readonly left: HandSide;
  readonly right: HandSide;
  readonly foot: PedalFoot | null;
  readonly feet: HarpFeet | null;
}

/**
 * Finds the points of a piano or harp player that the pose needs. Throws if the instrument does
 * not stand on the floor.
 */
export function handsRig(model: PlayerModel, instrument: HandsInstrument, scale = 1): HandsRig {
  const { positions, parents } = model.skeleton;
  if (parents[BONES.instrument] !== BONES.root) {
    throw new Error(`The ${instrument} does not stand on the floor.`);
  }
  const hold = HANDS_HOLDS[instrument];
  const main = model.pieces.find((p) => p.piece.bone === 'instrument');
  const turn = new Quaternion(...(main?.at.rotation ?? IDENTITY));
  const faceOf = (face: Vec3): Vec3 =>
    toVec3(new Vector3(...face).applyQuaternion(turn).normalize());
  const side = (s: 'L' | 'R', face: Vec3, aim: Vec3 | null, rest: RestingHand): HandSide => {
    const arm = armRig(model, s);
    const turned = faceOf(face);
    const h = model.body.headHeight;
    const [out, up, forward] = hold.restArc;
    const arc: Vec3 = [(s === 'L' ? -out : out) * h, up * h, -forward * h];
    const resting = { ...lapHand(model, arm, rest), pole: rest.pole };
    return { arm, face: turned, aim: aim && faceOf(aim), rest: { ...resting, arc } };
  };

  return {
    hold,
    headHeight: model.body.headHeight,
    scale,
    chestBind: positions[boneIndex('chest')] ?? [0, 0, 0],
    pieces: model.pieces,
    left: side('L', hold.faceL, hold.aimL, hold.restL),
    right: side('R', hold.faceR, hold.aimR, hold.restR),
    foot: instrument === 'piano' ? pedalFoot(model) : null,
    feet: instrument === 'harp' ? harpFeet(model, scale) : null,
  };
}

/**
 * Gives the place of a palm for the keys of a note, in the model axes. `fingered` and `depth` are
 * in the axes of the instrument. `null` uses the middle of the keys. `HandNote.shift` does not
 * move the palm off its claws, because the fingering puts the palm away from the other hand
 * (`PIANO_FINGERING_COSTS.room`).
 */
function palmPoint(
  rig: HandsRig,
  side: 'L' | 'R',
  low: number,
  high: number,
  fingered: number | null = null,
  depth: number | null = null,
): Vec3 {
  const { keyPoint } = rig.hold;
  const offset = side === 'L' ? rig.hold.palmL : rig.hold.palmR;
  const middle = (a: number, b: number): Vector3 =>
    new Vector3(...keyPoint(a, rig.scale))
      .add(new Vector3(...keyPoint(b, rig.scale)))
      .multiplyScalar(0.5);
  const at = middle(low, high);
  if (fingered !== null) {
    at.x = fingered;
  }
  if (depth !== null) {
    at.z = depth;
  }
  at.addScaledVector(new Vector3(...offset), rig.headHeight);
  const highPalm = side === 'L' ? rig.hold.highL : rig.hold.highR;
  if (highPalm) {
    const share = clamp01(((low + high) / 2 - highPalm.from) / (highPalm.to - highPalm.from));
    at.addScaledVector(new Vector3(...highPalm.offset), share * rig.headHeight);
  }
  return placePoint(rig.pieces, { bone: 'instrument', at: toVec3(at) });
}

/**
 * Gives the place of the palm along the keys for the fingers of one note, in the axes of the
 * instrument (design 5.3), so that each claw stands over its key.
 */
function fingeredPalmX(
  rig: HandsRig,
  side: 'L' | 'R',
  fingering: PianoFingering,
  index: number,
): number | null {
  const from = fingering.first[index] ?? 0;
  const to = fingering.first[index + 1] ?? from;
  if (to <= from) {
    return null;
  }
  let sum = 0;
  for (let j = from; j < to; j++) {
    const key = fingering.keys[j] ?? 60;
    const finger = fingering.fingers[j] ?? 3;
    sum += rig.hold.keyPoint(key, rig.scale)[0] - clawOffset(finger, side, POLAR_BEAR_PAW);
  }
  return sum / (to - from);
}

/** The depth of the keys of a piano paw (design 5.3). */
const KEY_DEPTH = {
  /**
   * A piano paw plays the white keys of a note at the depth of a black key within this time before
   * or after the note, in seconds.
   */
  holdSec: 0.3,
  /**
   * Past {@link KEY_DEPTH.holdSec}, the paw moves out from a black key at most this fast, in meters
   * per second.
   */
  outSpeed: 0.3,
} as const;

/**
 * Gives the place of the palm in toward the keys for each note of a piano paw, in the axes of the
 * instrument (design 5.3, `docs/reference/piano-technique.md` section 5). A paw that went in for
 * each black key and out for each white key shook 12 cm in and out at each note of a fast
 * alternation of two chords a semitone apart. A note with no keys takes the depth of the near
 * notes, or `null` when there is none.
 */
function keyDepths(rig: HandsRig, notes: readonly HandNote[]): (number | null)[] {
  const { holdSec, outSpeed } = KEY_DEPTH;
  const own = notes.map((note) =>
    note.keys.length === 0
      ? null
      : Math.min(...note.keys.map((key) => rig.hold.keyPoint(key, rig.scale)[2])),
  );
  const known = own.filter((depth) => depth !== null);
  // The depth of the white keys, and the time past which a note cannot move the depth of a note.
  const front = Math.max(...known);
  const most = holdSec + (front - Math.min(...known)) / outSpeed;
  const depthFrom = (start: number, j: number, depth: number): number => {
    const other = own[j] ?? null;
    const away = Math.max(0, Math.abs((notes[j]?.start ?? 0) - start) - holdSec);
    return other === null ? depth : Math.min(depth, other + outSpeed * away);
  };
  return notes.map((note, i) => {
    let depth = own[i] ?? Infinity;
    for (let j = i - 1; j >= 0 && note.start - (notes[j]?.start ?? 0) <= most; j--) {
      depth = depthFrom(note.start, j, depth);
    }
    for (let j = i + 1; j < notes.length && (notes[j]?.start ?? 0) - note.start <= most; j++) {
      depth = depthFrom(note.start, j, depth);
    }
    return Number.isFinite(depth) ? Math.min(depth, front) : null;
  });
}

/**
 * The turns of the wrist of a piano paw (design 5.3). The paw already turns up to about 40° on its
 * forearm in the play, so each turn stays small, and the wrist does not twist.
 */
const FINGER_MOTION = {
  /**
   * The roll at a thumb pass (+) or a finger over the thumb (-), in radians
   * (`docs/reference/piano-technique.md` section 9.3).
   */
  passRoll: 6 * MathUtils.DEG2RAD,
  /** The roll toward the little finger in a chord, in radians: the weight of the outer key. */
  chordRoll: -4 * MathUtils.DEG2RAD,
  /**
   * The largest turn in the plane of the palm toward the next key of an arpeggio, in radians
   * (section 9.3).
   */
  arpeggioYaw: 8 * MathUtils.DEG2RAD,
  /** The paw turns toward a next note that starts within this time, in seconds. */
  yawGapSec: 0.3,
} as const;

/** Calculates the turns of a piano paw at each note from its fingering (design 5.3). */
function handTurns(
  notes: readonly HandNote[],
  fingering: PianoFingering,
  side: 'L' | 'R',
): HandTurns {
  const m = FINGER_MOTION;
  const rolls = new Float64Array(notes.length);
  const yaws = new Float64Array(notes.length);
  const pivots = new Float64Array(notes.length);
  for (const [i, note] of notes.entries()) {
    const from = fingering.first[i] ?? 0;
    const count = (fingering.first[i + 1] ?? from) - from;
    const pass = fingering.pass[i] ?? 0;
    rolls[i] = pass * m.passRoll + (count > 1 ? m.chordRoll : 0);
    if (count === 1) {
      pivots[i] = clawOffset(fingering.fingers[from] ?? 3, side, POLAR_BEAR_PAW);
    }
    // The paw turns toward the next key of a leap of three semitones or more, as in an arpeggio.
    const next = notes[i + 1];
    const key = note.keys[0];
    const nextKey = next?.keys[0];
    if (count === 1 && next?.keys.length === 1 && key !== undefined && nextKey !== undefined) {
      const step = nextKey - key;
      const share = MathUtils.clamp((Math.abs(step) - 2) / 3, 0, 1);
      yaws[i] = next.start - note.start < m.yawGapSec ? Math.sign(step) * share * m.arpeggioYaw : 0;
    }
  }
  return { rolls, yaws, pivots };
}

interface HandTracks {
  readonly left: HandTrack;
  readonly right: HandTrack;
  readonly digits: { readonly left: DigitTrack; readonly right: DigitTrack } | null;
}

/** Calculates the note data of the two hands of a piano or harp player (design 5.3, 7.2). */
export function* handTracksSteps(
  rig: HandsRig,
  notes: readonly PlayerNote[],
  loudness: readonly number[],
  amplitude: number,
): Steps<HandTracks> {
  const { hold } = rig;
  const [left, right] = splitHands(notes, loudness, hold.reach, hold.apart, hold.span, hold.most);
  const [firstL, firstR] = HAND_MOTION.startKeys;
  const { action } = rig.hold;
  const piano = action === 'strike';
  const fingeringL = piano ? yield* planFingeringSteps(left, 'L', POLAR_BEAR_PAW) : null;
  const fingeringR = piano ? yield* planFingeringSteps(right, 'R', POLAR_BEAR_PAW) : null;
  const harp = piano ? null : planHarpFingerings(left, right);
  const track = (
    side: 'L' | 'R',
    hand: readonly HandNote[],
    fingering: PianoFingering | null,
    strings: HarpFingering | null,
    firstKey: number,
  ): HandTrack => {
    const depths = fingering ? keyDepths(rig, hand) : null;
    return buildHandTrack(
      hand,
      action,
      (l, h, i) => {
        // A harp hand stands at the middle of the strings of the group of the note.
        const group = strings && i >= 0 ? (strings.groups[i] ?? 0) : -1;
        if (strings && group >= 0) {
          return palmPoint(rig, side, strings.groupLow[group] ?? l, strings.groupHigh[group] ?? h);
        }
        return palmPoint(
          rig,
          side,
          l,
          h,
          fingering && i >= 0 ? fingeredPalmX(rig, side, fingering, i) : null,
          // The place before the first note stands at the depth of the first note.
          depths?.[Math.max(i, 0)] ?? null,
        );
      },
      amplitude,
      firstKey,
      fingering?.pass ?? null,
      fingering && handTurns(hand, fingering, side),
      strings,
    );
  };
  const trackL = track('L', left, fingeringL, harp?.[0] ?? null, firstL);
  const trackR = track('R', right, fingeringR, harp?.[1] ?? null, firstR);
  const lean = hold.sideLean !== 0;
  return {
    left: lean ? { ...trackL, sideMeans: yield* sideMeansSteps(trackL) } : trackL,
    right: lean ? { ...trackR, sideMeans: yield* sideMeansSteps(trackR) } : trackR,
    digits:
      fingeringL && fingeringR
        ? {
            left: buildDigitTrack(left, fingeringL),
            right: buildDigitTrack(right, fingeringR),
          }
        : null,
  };
}

export interface HandsState {
  readonly left: HandState;
  readonly right: HandState;
}

/**
 * The half width of the window of the side lean of a keyboard player, in seconds (design 5.3).
 * With no window, the head of the polar bear swings 21 cm from side to side at up to 2.6 meters
 * per second in `bach-bwv1050`, and with 0.3 s it swings 14 cm at up to 0.5 meters per second.
 * With 0.35 s, the trunk lags behind the paws and the upper arms go deeper into the belly than
 * with no window.
 */
const SIDE_LEAN_WINDOW = 0.3;

/** The number of samples of the window of the side lean on each side of the song time. */
const SIDE_LEAN_STEPS = 30;

/**
 * The number of samples of the window between two baked means: 5 samples of 0.01 s, so 20 means
 * each second.
 */
const SIDE_LEAN_BAKE_STEPS = 5;

const SIDE_LEAN_SAMPLES_PER_STEP = 20_000;

const SIDE_LEAN_WEIGHTS = ((): Float64Array => {
  const weights = Float64Array.from(
    { length: 2 * SIDE_LEAN_STEPS + 1 },
    (_, i) => 0.5 + 0.5 * Math.cos((Math.PI * (i - SIDE_LEAN_STEPS)) / (SIDE_LEAN_STEPS + 1)),
  );
  const total = weights.reduce((sum, w) => sum + w, 0);
  return weights.map((w) => w / total);
})();

/** The scratch hand of {@link sideMeansSteps} and {@link meanSideAt}. Each call writes it first. */
const sideHand = createHandState();

/**
 * Bakes the mean side place of the palm over the window of the side lean at 20 times each second
 * (design 5.3, 7.2). The palm stands still outside that span, so the nearest mean holds there.
 */
function* sideMeansSteps(track: HandTrack): Steps<PalmMeans> {
  const dt = SIDE_LEAN_WINDOW / SIDE_LEAN_STEPS;
  let last = -Infinity;
  for (const end of track.moveEnds) {
    last = Math.max(last, end);
  }
  const first = track.moveStarts[0] ?? 0;
  const from = first - 2 * SIDE_LEAN_WINDOW;
  const samples = Number.isFinite(last)
    ? Math.ceil((last - first + 4 * SIDE_LEAN_WINDOW) / dt) + 1
    : 2 * SIDE_LEAN_STEPS + 1;
  const xs = new Float64Array(samples);
  for (let j = 0; j < samples; j++) {
    handStateAt(track, from + j * dt, sideHand);
    xs[j] = sideHand.point[0];
    if ((j + 1) % SIDE_LEAN_SAMPLES_PER_STEP === 0) {
      yield;
    }
  }
  const count = Math.max(
    1,
    Math.floor((samples - 1 - 2 * SIDE_LEAN_STEPS) / SIDE_LEAN_BAKE_STEPS) + 1,
  );
  const values = Float32Array.from({ length: count }, (_, b) => {
    let sum = 0;
    for (const [i, weight] of SIDE_LEAN_WEIGHTS.entries()) {
      sum += weight * (xs[b * SIDE_LEAN_BAKE_STEPS + i] ?? 0);
    }
    return sum;
  });
  return { start: from + SIDE_LEAN_WINDOW, step: SIDE_LEAN_BAKE_STEPS * dt, values };
}

/**
 * Gives the mean side place of the palm over the window of the side lean, along x in the model
 * axes.
 */
function meanSideAt(track: HandTrack, time: number): number {
  const means = track.sideMeans;
  if (means) {
    // A Catmull-Rom curve through the means: the speed of the lean has no step at a mean.
    const { values } = means;
    const last = values.length - 1;
    const at = MathUtils.clamp((time - means.start) / means.step, 0, last);
    const i = Math.max(Math.min(Math.floor(at), last - 1), 0);
    const x = at - i;
    const p1 = values[i] ?? 0;
    const p0 = values[i - 1] ?? p1;
    const p2 = values[i + 1] ?? p1;
    const p3 = values[i + 2] ?? p2;
    return (
      p1 + 0.5 * x * (p2 - p0 + x * (2 * p0 - 5 * p1 + 4 * p2 - p3 + x * (3 * (p1 - p2) + p3 - p0)))
    );
  }
  let sum = 0;
  for (const [i, weight] of SIDE_LEAN_WEIGHTS.entries()) {
    handStateAt(
      track,
      time + ((i - SIDE_LEAN_STEPS) / SIDE_LEAN_STEPS) * SIDE_LEAN_WINDOW,
      sideHand,
    );
    sum += weight * sideHand.point[0];
  }
  return sum;
}

/**
 * Calculates the side lean of the spine around the z axis, in radians (design 5.3). A positive
 * lean goes to the left of the player (-x).
 */
export function sideLeanAt(rig: HandsRig, left: HandTrack, right: HandTrack, time: number): number {
  const { sideLean, sideLeanMax } = rig.hold;
  if (sideLean === 0) {
    return 0;
  }
  const middle = (meanSideAt(left, time) + meanSideAt(right, time)) / 2;
  return MathUtils.clamp(-sideLean * middle, -sideLeanMax, sideLeanMax);
}

/**
 * The softness of the reach of the arms of a piano or harp player, as a part of the length of the
 * arm (design 4.7, `softLimit()`). Near the full reach, the palm comes to its limit on a curve, so
 * that the elbow does not snap straight in one frame.
 */
const REACH_SOFTNESS = 0.05;

const tip = new Vector3();
const lateral = new Vector3();
const pivot = new Vector3();
const yawTurn = new Quaternion();
const rollTurn = new Quaternion();

const shoulder = createFrame();
const face = new Vector3();
const palm = new Vector3();
const fingers = new Vector3();
const palmSide = new Vector3();
const turn = new Quaternion();
const shoulderTurn = new Quaternion();
const wrist = new Vector3();
const restWrist = new Vector3();
const restHand = new Quaternion();
const arcMove = new Vector3();
/** The arm task of {@link poseHand}. Each call writes each field before it reads it. */
const armTask = createArmTask();

/**
 * Turns a piano paw by the roll and the yaw of `hand` around the claw of the note (design 5.3):
 * yaw in the plane of the palm (+ toward the high keys), then roll around the line of the claws
 * (+ to the thumb side, down). Moves `palmAt` and turns `rotation` in place.
 */
function turnPaw(
  side: 'L' | 'R',
  hand: HandState,
  down: Vector3,
  back: Vector3,
  palmAt: Vector3,
  rotation: Quaternion,
): void {
  // The claws point from the shoulder to the palm, and the claw row runs toward the high keys.
  tip.copy(back).negate();
  lateral.crossVectors(down, tip).normalize();
  yawTurn.setFromAxisAngle(down, hand.yaw);
  tip.applyQuaternion(yawTurn);
  // A roll about the claw line takes the side of +x down: the thumb side of the left paw.
  rollTurn.setFromAxisAngle(tip, side === 'L' ? hand.roll : -hand.roll).multiply(yawTurn);
  rotation.premultiply(rollTurn);
  pivot.copy(lateral).multiplyScalar(hand.pivot);
  palmAt.add(pivot).sub(pivot.applyQuaternion(rollTurn));
}

/** The distance from the palm of a piano paw to its claw tips on the keys, in meters. */
const KICK_PIVOT = 0.06;

const kickAxis = new Vector3();
const kickTips = new Vector3();
const kickTurn = new Quaternion();

/**
 * Drops the wrist of a piano paw by `kick` (+ down, in radians) around its claw tips (design 5.3).
 * Moves `palmAt` and turns `rotation` in place.
 */
function kickPaw(
  kick: number,
  down: Vector3,
  back: Vector3,
  palmAt: Vector3,
  rotation: Quaternion,
): void {
  // A turn around back x down takes the back of the paw toward down.
  kickAxis.crossVectors(back, down).normalize();
  kickTurn.setFromAxisAngle(kickAxis, kick);
  rotation.premultiply(kickTurn);
  kickTips.copy(back).multiplyScalar(-KICK_PIVOT).add(palmAt);
  palmAt.sub(kickTips).applyQuaternion(kickTurn).add(kickTips);
}

function poseHand(
  rig: HandsRig,
  side: HandSide,
  hand: HandState,
  pole: Vec3,
  frames: TorsoFrames,
  weight: number,
  rotations: Float32Array,
): void {
  const { hold } = rig;
  const { chest, root } = frames;
  const { arm } = side;
  // The shoulder bone turns down around z: the left one toward -y from -x, the right one from +x.
  const drop = hold.shoulderDrop * weight * (arm.side === 'L' ? 1 : -1);
  shoulderTurn.setFromAxisAngle(Z_AXIS, drop);
  poseShoulder(arm, chest, rig.chestBind, shoulderTurn, shoulder);
  setBoneRotation(rotations, arm.bones.shoulder, shoulderTurn);
  face.fromArray(side.face);
  // The palm lifts against its face for a strike, and pulls back from it for a pluck.
  palm.fromArray(hand.point).addScaledVector(face, -(hand.lift + hand.pull));
  if (side.aim) {
    fingers.fromArray(side.aim);
  } else {
    fingers.subVectors(palm, shoulder.position);
  }
  fingers.addScaledVector(face, -fingers.dot(face)).normalize().negate();
  // The bind palm side of a hand is +x on the left and -x on the right, to the body.
  palmSide.copy(face).multiplyScalar(arm.side === 'L' ? 1 : -1);
  setFromBasis(turn, palmSide, fingers);
  if (hand.roll !== 0 || hand.yaw !== 0) {
    turnPaw(arm.side, hand, face, fingers, palm, turn);
  }
  if (hand.kick !== 0) {
    kickPaw(hand.kick, face, fingers, palm, turn);
  }
  wrist.fromArray(arm.palm).applyQuaternion(turn);
  limitReach(
    arm,
    shoulder.position,
    wrist.subVectors(palm, wrist),
    (REACH_SOFTNESS * arm.reach) / ARM_REACH,
  );

  // In the rest pose, the hand rests in its lap, which does not move with the chest.
  posePoint(root, ORIGIN, side.rest.wrist, restWrist);
  restHand.fromArray(side.rest.rotation).premultiply(root.rotation);
  armTask.arm = arm;
  armTask.shoulder = shoulder;
  armTask.wrist = wrist.lerpVectors(restWrist, wrist, weight).add(
    arcMove
      .fromArray(side.rest.arc)
      .applyQuaternion(root.rotation)
      .multiplyScalar(4 * weight * (1 - weight)),
  );
  armTask.hand = mixRotation(restHand, turn, weight, turn);
  armTask.pole = mixPole(side.rest.pole, pole, weight);
  writeArm(armTask, chest.rotation, rotations);
  const curl = hold.curl + (hold.curlClosed - hold.curl) * hand.closed;
  writeCurl(arm, curl * (1 - hand.flat) * weight, rotations);
}

/**
 * Writes the arms and the fingers of a piano or harp player (design 5.3, 4.7). `weight` is the
 * eased weight of the playing pose (0 is the rest pose, design 5.2, 5.5).
 *
 * The caller writes the lean of the hold into the spine before it calculates `frames`.
 */
export function poseHands(
  rig: HandsRig,
  frames: TorsoFrames,
  state: HandsState,
  weight: number,
  rotations: Float32Array,
): void {
  const { hold } = rig;
  poseHand(rig, rig.left, state.left, hold.poleL, frames, weight, rotations);
  poseHand(rig, rig.right, state.right, hold.poleR, frames, weight, rotations);
}
