import type { Quat, Vec3 } from '../tuples.ts';
import type { PartGrain } from '../grain.ts';
import type { Finish, Rgb } from '../mesh.ts';
import type { BoneName, InstrumentParent } from '../rig.ts';

/** Design 4.6. */
export type InstrumentId =
  | 'violin'
  | 'viola'
  | 'cello'
  | 'contrabass'
  | 'harp'
  | 'piano'
  | 'choir-folder'
  | 'flute'
  | 'oboe'
  | 'clarinet'
  | 'bassoon'
  | 'horn'
  | 'trumpet'
  | 'trombone'
  | 'tuba'
  | 'timpani'
  | 'bass-drum'
  | 'snare-drum'
  | 'cymbals'
  | 'small-percussion'
  | 'xylophone'
  | 'baton';

/**
 * The instruments that a species can play at its own scale (design 4.6). Adding an instrument here
 * makes `typecheck` stop at each place that must read the scale.
 */
const SCALED_INSTRUMENTS = [
  'violin',
  'viola',
  'cello',
  'contrabass',
  'flute',
  'oboe',
  'clarinet',
  'bassoon',
  'trumpet',
  'trombone',
  'cymbals',
  'harp',
] as const satisfies readonly InstrumentId[];

/**
 * `hand` is a pair of crash cymbals; `suspended` is one cymbal on a stand with mallets (design
 * 4.6).
 */
export type CymbalForm = 'hand' | 'suspended';

export type ScaledInstrument = (typeof SCALED_INSTRUMENTS)[number];

export function isScaledInstrument(id: InstrumentId): id is ScaledInstrument {
  return SCALED_INSTRUMENTS.some((scaled) => scaled === id);
}

/** Design 4.7. */
export type InstrumentBone = Extract<
  BoneName,
  'instrument' | 'slide' | 'bow' | 'malletL' | 'malletR' | 'baton'
>;

export interface InstrumentPart {
  /** 9 numbers for each triangle, counterclockwise from outside, in meters. */
  readonly corners: readonly number[];
  readonly color: Rgb;
  /** Optional per-corner linear RGB (9 numbers for each triangle). */
  readonly colors?: readonly number[];
  readonly finish: Finish;
  /** The pattern of the material of the part (design 4.5, materials). */
  readonly grain?: PartGrain;
  /** The MIDI key of a keyboard key that depresses when played (design 4.6, 5.3). */
  readonly key?: number;
  /** The index of a harp string, from 0 at the bass string (design 4.6, 5.3). */
  readonly string?: number;
  /** The index of a harp pedal, in the order of `HARP_PEDALS.order` (design 4.6, 5.3). */
  readonly pedal?: number;
  /** The copy index of a switched piece: table copy or paw copy (design 4.6, 5.3). */
  readonly copy?: number;
}

/** The balance-rail hinge of keyboard keys, in piece axes (design 4.6, 5.3). */
export interface KeyTurn {
  readonly pivot: Vec3;
  /** Unit direction. A positive turn moves the front of a key down. */
  readonly axis: Vec3;
  /** The turn at the key bottom, in radians. */
  readonly angle: number;
}

/** The turn of one harp pedal around its root from the natural notch (design 4.6, 5.3). */
export interface PedalTurn {
  readonly pivot: Vec3;
  /** Unit direction. A positive angle moves the end of the pedal down. */
  readonly axis: Vec3;
  /** In radians: positive down, negative up. */
  readonly sharp: number;
  readonly flat: number;
}

/**
 * The anchor point in the bind pose. `instrument` places a piece relative to the `instrument`
 * piece (such as the trombone slide).
 */
export type HoldAnchor = 'floor' | 'head' | 'mouth' | 'palmL' | 'palmR' | 'instrument';

/** Design 4.6, 4.7. */
export interface PieceHold {
  readonly anchor: HoldAnchor;
  /** In head heights `H` of the player. */
  readonly offsetH: Vec3;
  /** In meters (in instrument piece axes when `anchor` is `instrument`). */
  readonly offset: Vec3;
  readonly rotation: Quat;
}

/**
 * One rigid piece following one bone, whose origin is the bind position of that bone (design 4.4).
 */
export interface InstrumentPiece {
  readonly bone: InstrumentBone;
  readonly parts: readonly InstrumentPart[];
  readonly hold: PieceHold;
  /**
   * Unrendered corners (9 numbers for each triangle) used for the layout footprint in place of
   * `parts`, so a detailed model does not move the seats (design 4.5).
   */
  readonly footprint?: readonly number[];
}

export interface PiecePoint {
  readonly bone: InstrumentBone;
  readonly at: Vec3;
}

/** The axis of a tube or bar that a palm closes around, in piece axes (design 5.3). */
export interface GripTube {
  readonly bone: InstrumentBone;
  readonly from: Vec3;
  readonly to: Vec3;
}

/** The touch points of the player in the playing pose (`null` when not touched). */
interface InstrumentGrips {
  readonly palmL: PiecePoint | null;
  readonly palmR: PiecePoint | null;
  /** With none, the palm closes around the woodwind line from the left grip to the right grip. */
  readonly tubeL?: GripTube;
  readonly tubeR?: GripTube;
  readonly mouth: PiecePoint | null;
  readonly chin: PiecePoint | null;
}

/** The kind of target that the pose of step 5 aims at (design 4.7, 5.3). */
export type PlayTargetKind =
  | 'bow-contact'
  | 'fingerboard'
  | 'bow-hair'
  | 'strings'
  | 'keyboard'
  | 'slide'
  | 'bell'
  | 'head'
  | 'bars'
  | 'mallet-head'
  | 'plate'
  | 'bar'
  | 'tip';

export interface PlayTarget {
  readonly kind: PlayTargetKind;
  readonly bone: InstrumentBone;
  /** In piece axes. */
  readonly from: Vec3;
  /** Equal to `from` for a point. */
  readonly to: Vec3;
  /** Unit direction out of the surface, toward the hand, the bow, or the mallet. */
  readonly normal: Vec3;
  /** The MIDI keys at `from` and `to`, for a pitch line. */
  readonly keys: readonly [low: number, high: number] | null;
}

/** One harp string in piece axes (design 4.6). */
export interface StringLine {
  readonly bottom: Vec3;
  readonly top: Vec3;
  /** In meters. */
  readonly radius: number;
  /** The share of the length from `bottom` to the pluck point. */
  readonly pluck: number;
  /** The largest swing at the pluck point after a loudest pluck, in meters. */
  readonly swing: number;
}

/** Design 4.6, 5.3. */
interface InstrumentStrings {
  /** From the bass string, in the order of the string parts. */
  readonly lines: readonly StringLine[];
  /** Unit direction of the long axis of the swing ellipse, normal to the strings. */
  readonly swing: Vec3;
  /** The short axis of the swing ellipse, as a share of the long axis. */
  readonly cross: number;
}

export interface InstrumentModel {
  readonly id: InstrumentId;
  /** The parent of the `instrument` bone (design 4.7). */
  readonly parent: InstrumentParent;
  /** The main piece is first. */
  readonly pieces: readonly InstrumentPiece[];
  readonly grips: InstrumentGrips;
  readonly targets: readonly PlayTarget[];
  /** Bounding box size of the main piece, in meters. */
  readonly size: Vec3;
  readonly keyTurn?: KeyTurn;
  readonly strings?: InstrumentStrings;
  readonly pedalTurns?: readonly PedalTurn[];
}
