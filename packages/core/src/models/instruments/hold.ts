import { Quaternion, Vector3 } from 'three';
import { applyTransform, transform } from '../mesh.ts';
import { toQuat, toVec3 } from '../tuples.ts';
import type { Vec3 } from '../tuples.ts';
import type { MeshBuilder, Transform } from '../mesh.ts';
import { boneIndex } from '../rig.ts';
import type {
  HoldAnchor,
  InstrumentBone,
  InstrumentModel,
  InstrumentPiece,
  PedalTurn,
  PiecePoint,
  StringLine,
} from './types.ts';

/**
 * Body anchors in model axes (design 4.7): the player faces -z, left is -x, and the floor is
 * y = 0.
 */
export interface HoldBody {
  /** In meters (design 4.5). */
  readonly headHeight: number;
  readonly headCenter: Vec3;
  readonly mouth: Vec3;
  readonly palmL: Vec3;
  readonly palmR: Vec3;
  /**
   * Under the seat point of a seated body, so a forward body takes its floor instruments with it.
   */
  readonly floor: Vec3;
}

export interface PlacedPiece {
  readonly piece: InstrumentPiece;
  /** Piece axes to model axes. `at.position` is the bind position of the bone. */
  readonly at: Transform;
}

/** Keyboard key ranges and hinge line in bind-pose model axes (design 4.6, 5.3). */
export interface PianoKeys {
  /** The MIDI key of index 0. */
  readonly first: number;
  /** Prefix offsets in the mesh in MIDI order: key `i` spans `[corners[i], corners[i + 1])`. */
  readonly corners: Uint32Array;
  readonly pivot: Vec3;
  /** Unit direction. A positive turn moves the front of a key down. */
  readonly axis: Vec3;
  /** In radians. */
  readonly angle: number;
}

/** Harp string ranges and geometry in bind-pose model axes (design 4.6, 5.3). */
export interface HarpStrings {
  /** Prefix offsets from the bass string: string `i` spans `[corners[i], corners[i + 1])`. */
  readonly corners: Uint32Array;
  readonly lines: readonly StringLine[];
  readonly swing: Vec3;
  readonly cross: number;
  readonly bone: InstrumentBone;
}

/** Harp pedal ranges and turns in bind-pose model axes (design 4.6, 5.3). */
export interface HarpPedals {
  /** Prefix offsets in `HARP_PEDALS.order`: pedal `i` spans `[corners[i], corners[i + 1])`. */
  readonly corners: Uint32Array;
  readonly turns: readonly PedalTurn[];
}

/**
 * Switched piece copies in bind-pose model axes (design 4.6, 5.3): copy `2 p` lies on the trap
 * table, copy `2 p + 1` is in a paw, and hidden copies collapse to `hides`.
 */
export interface PieceCopies {
  readonly starts: Uint32Array;
  readonly ends: Uint32Array;
  /** Three numbers for each copy: the bind position of its bone. */
  readonly hides: Float32Array;
}

interface PlacedInstrument {
  readonly pieces: readonly PlacedPiece[];
  readonly bones: ReadonlyMap<InstrumentBone, Vec3>;
  readonly keys: PianoKeys | null;
  readonly strings: HarpStrings | null;
  readonly pedals: HarpPedals | null;
  readonly copies: PieceCopies | null;
}

interface StringCorners {
  readonly index: number;
  readonly start: number;
  readonly end: number;
  readonly placed: PlacedPiece;
}

interface KeyCorners {
  readonly key: number;
  readonly start: number;
  readonly end: number;
  readonly at: Transform;
}

function bodyPoint(anchor: Exclude<HoldAnchor, 'instrument'>, body: HoldBody): Vec3 {
  switch (anchor) {
    case 'floor':
      return body.floor;
    case 'head':
      return body.headCenter;
    case 'mouth':
      return body.mouth;
    case 'palmL':
      return body.palmL;
    case 'palmR':
      return body.palmR;
    default: {
      const unhandled: never = anchor;
      throw new Error(`The hold anchor "${String(unhandled)}" is not known.`);
    }
  }
}

/**
 * Places each piece of `model` in the bind pose of `body`, in the order of `model.pieces` (design
 * 4.6).
 */
export function holdInstrument(model: InstrumentModel, body: HoldBody): PlacedPiece[] {
  const onBody = (piece: InstrumentPiece): Transform => {
    const h = piece.hold;
    if (h.anchor === 'instrument') {
      throw new Error(`The instrument piece of the ${model.id} cannot follow itself.`);
    }
    const origin = new Vector3(...bodyPoint(h.anchor, body))
      .addScaledVector(new Vector3(...h.offsetH), body.headHeight)
      .add(new Vector3(...h.offset));
    return transform(toVec3(origin), h.rotation);
  };
  const instrument = model.pieces.find((p) => p.bone === 'instrument');
  const instrumentAt = instrument ? onBody(instrument) : null;
  return model.pieces.map((piece) => {
    const h = piece.hold;
    if (h.anchor !== 'instrument') {
      return { piece, at: piece === instrument && instrumentAt ? instrumentAt : onBody(piece) };
    }
    if (!instrumentAt) {
      throw new Error(`The ${model.id} has a piece on the instrument, but no instrument piece.`);
    }
    return {
      piece,
      at: transform(
        applyTransform(instrumentAt, h.offset),
        toQuat(new Quaternion(...instrumentAt.rotation).multiply(new Quaternion(...h.rotation))),
      ),
    };
  });
}

/** Adds an instrument to the player mesh in its bind pose (design 4.4). */
export function attachInstrument(
  builder: MeshBuilder,
  model: InstrumentModel,
  body: HoldBody,
): PlacedInstrument {
  const pieces = holdInstrument(model, body);
  const bones = new Map<InstrumentBone, Vec3>();
  const keyed: KeyCorners[] = [];
  const strung: StringCorners[] = [];
  const pedaled: KeyCorners[] = [];
  const copied: { index: number; start: number; end: number; hide: Vec3 }[] = [];
  for (const placed of pieces) {
    const { piece, at } = placed;
    const bone = boneIndex(piece.bone);
    for (const part of piece.parts) {
      const start = builder.triangleCount * 3;
      if (part.colors) {
        builder.add(part.corners, {
          color: part.color,
          colors: part.colors,
          finish: part.finish,
          bone,
          at,
        });
      } else {
        builder.add(part.corners, { color: part.color, finish: part.finish, bone, at });
      }
      const end = builder.triangleCount * 3;
      if (part.copy !== undefined) {
        copied.push({ index: part.copy, start, end, hide: at.position });
      }
      if (part.key !== undefined) {
        keyed.push({ key: part.key, start, end, at });
      }
      if (part.string !== undefined) {
        strung.push({ index: part.string, start, end, placed });
      }
      if (part.pedal !== undefined) {
        pedaled.push({ key: part.pedal, start, end, at });
      }
    }
    bones.set(piece.bone, at.position);
  }
  return {
    pieces,
    bones,
    keys: keyed.length > 0 ? pianoKeys(model, keyed) : null,
    strings: strung.length > 0 ? harpStrings(model, strung) : null,
    pedals: pedaled.length > 0 ? harpPedals(model, pedaled) : null,
    copies: copied.length > 0 ? pieceCopies(model, copied) : null,
  };
}

/** Requires each copy to form one contiguous run in the mesh (design 4.6). */
function pieceCopies(
  model: InstrumentModel,
  copied: readonly { index: number; start: number; end: number; hide: Vec3 }[],
): PieceCopies {
  const count = Math.max(...copied.map((c) => c.index)) + 1;
  const starts = new Uint32Array(count);
  const ends = new Uint32Array(count);
  const hides = new Float32Array(3 * count);
  const seen = new Set<number>();
  for (const { index, start, end, hide } of copied) {
    if (seen.has(index) && ends[index] !== start) {
      throw new Error(`The parts of copy ${index} of the ${model.id} are not one run.`);
    }
    if (!seen.has(index)) {
      starts[index] = start;
      hides.set(hide, 3 * index);
    }
    ends[index] = end;
    seen.add(index);
  }
  if (seen.size !== count) {
    throw new Error(`The ${model.id} has no part for each copy index.`);
  }
  return { starts, ends, hides };
}

/** Requires pedals to form one contiguous ordered run on one piece (design 4.6). */
function harpPedals(model: InstrumentModel, pedaled: readonly KeyCorners[]): HarpPedals {
  const turns = model.pedalTurns;
  const first = pedaled[0];
  if (!turns || !first || turns.length !== pedaled.length) {
    throw new Error(`The ${model.id} has pedal parts, but no turn for each pedal.`);
  }

  const corners = new Uint32Array(pedaled.length + 1);
  for (const [i, part] of pedaled.entries()) {
    const before = pedaled[i - 1];
    if (part.key !== i || part.at !== first.at || (before && part.start !== before.end)) {
      throw new Error(`The pedals of the ${model.id} are not one run of parts in order.`);
    }
    corners[i] = part.start;
    corners[i + 1] = part.end;
  }
  const rotation = new Quaternion(...first.at.rotation);
  return {
    corners,
    turns: turns.map((turn) => ({
      pivot: applyTransform(first.at, turn.pivot),
      axis: toVec3(new Vector3(...turn.axis).applyQuaternion(rotation)),
      sharp: turn.sharp,
      flat: turn.flat,
    })),
  };
}

/** Requires strings to form one contiguous ordered run on one piece (design 4.6). */
function harpStrings(model: InstrumentModel, strung: readonly StringCorners[]): HarpStrings {
  const strings = model.strings;
  const first = strung[0];
  if (!strings || !first || strings.lines.length !== strung.length) {
    throw new Error(`The ${model.id} has string parts, but no line for each string.`);
  }

  const corners = new Uint32Array(strung.length + 1);
  for (const [i, part] of strung.entries()) {
    const before = strung[i - 1];
    if (part.index !== i || part.placed !== first.placed || (before && part.start !== before.end)) {
      throw new Error(`The strings of the ${model.id} are not one run of parts in order.`);
    }
    corners[i] = part.start;
    corners[i + 1] = part.end;
  }
  const { at, piece } = first.placed;
  const rotation = new Quaternion(...at.rotation);
  return {
    corners,
    lines: strings.lines.map((line) => ({
      bottom: applyTransform(at, line.bottom),
      top: applyTransform(at, line.top),
      radius: line.radius,
      pluck: line.pluck,
      swing: line.swing,
    })),
    swing: toVec3(new Vector3(...strings.swing).applyQuaternion(rotation)),
    cross: strings.cross,
    bone: piece.bone,
  };
}

/** Requires keys to form one contiguous run in MIDI order on one piece (design 4.6). */
function pianoKeys(model: InstrumentModel, keyed: readonly KeyCorners[]): PianoKeys {
  const turn = model.keyTurn;
  const first = keyed[0];
  if (!turn || !first) {
    throw new Error(`The ${model.id} has key parts, but no turn of its keys.`);
  }

  const corners = new Uint32Array(keyed.length + 1);
  for (const [i, part] of keyed.entries()) {
    const before = keyed[i - 1];
    if (
      part.key !== first.key + i ||
      part.at !== first.at ||
      (before && part.start !== before.end)
    ) {
      throw new Error(`The keys of the ${model.id} are not one run of parts in MIDI order.`);
    }
    corners[i] = part.start;
    corners[i + 1] = part.end;
  }
  const rotation = new Quaternion(...first.at.rotation);
  return {
    first: first.key,
    corners,
    pivot: applyTransform(first.at, turn.pivot),
    axis: toVec3(new Vector3(...turn.axis).applyQuaternion(rotation)),
    angle: turn.angle,
  };
}

export function placePoint(pieces: readonly PlacedPiece[], point: PiecePoint): Vec3 {
  const placed = pieces.find((p) => p.piece.bone === point.bone);
  if (!placed) {
    throw new Error(`No piece of the instrument follows the bone "${point.bone}".`);
  }
  return applyTransform(placed.at, point.at);
}
