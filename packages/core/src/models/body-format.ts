import type { EyeBend } from './eyes.ts';
import { FINISH_ORDER } from './mesh.ts';
import type { Finish } from './mesh.ts';
import { packCoordinate, PACKED_STEP } from './packed-mesh.ts';
import {
  byteReader,
  readByte,
  readVarint,
  toBase64,
  unzigzag,
  writeVarint,
  zigzag,
} from './packed-bytes.ts';
import type { ByteReader } from './packed-bytes.ts';
import type { Quat, Vec3 } from './tuples.ts';
import { clamp01 } from '../math.ts';

/** Matches `ARM_SEGMENTS` of `tools/rig/blender/body_lib.py`. */
export const ARM_SEGMENTS = 4;

/** Design 4.4, 4.7. Left side first. */
export const ARM_SEGMENT_BONES = [
  'upper_arm_seg0_L',
  'upper_arm_seg1_L',
  'upper_arm_seg2_L',
  'upper_arm_seg3_L',
  'forearm_seg0_L',
  'forearm_seg1_L',
  'forearm_seg2_L',
  'forearm_seg3_L',
  'elbow_L',
  'wrist_L',
  'upper_arm_seg0_R',
  'upper_arm_seg1_R',
  'upper_arm_seg2_R',
  'upper_arm_seg3_R',
  'forearm_seg0_R',
  'forearm_seg1_R',
  'forearm_seg2_R',
  'forearm_seg3_R',
  'elbow_R',
  'wrist_R',
] as const;

export type ArmSegmentBone = (typeof ARM_SEGMENT_BONES)[number];

/** Hand-rig digit bones (design 4.4, 5.3): left side first, `digit1` at the thumb side. */
export const DIGIT_BONES = [
  'digit1_L',
  'digit2_L',
  'digit3_L',
  'digit4_L',
  'digit5_L',
  'digit1_R',
  'digit2_R',
  'digit3_R',
  'digit4_R',
  'digit5_R',
] as const;

export const DIGITS = 5;

/**
 * Body bone order used by packed skins (design 4.4, 4.7, 5.1): required bones in parent order,
 * then {@link OPTIONAL_BODY_BONES} at the end so required indices never shift.
 */
export const BODY_BONES = [
  'root',
  'hips',
  'spine',
  'spine1',
  'chest',
  'neck',
  'head',
  'ear_L',
  'ear_R',
  'clavicle_L',
  'upper_arm_L',
  'forearm_L',
  'forearm_twist_L',
  'hand_L',
  'fingers_L',
  'clavicle_R',
  'upper_arm_R',
  'forearm_R',
  'forearm_twist_R',
  'hand_R',
  'fingers_R',
  'thigh_L',
  'shin_L',
  'foot_L',
  'toes_L',
  'thigh_R',
  'shin_R',
  'foot_R',
  'toes_R',
  'tail',
  'eye_L',
  'eye_R',
  'tail_tip',
  'jaw',
  ...ARM_SEGMENT_BONES,
  ...DIGIT_BONES,
] as const;

export type BodyBone = (typeof BODY_BONES)[number];

/** Design 4.4, 4.7. */
export const OPTIONAL_BODY_BONES = [
  'tail_tip',
  'jaw',
  ...ARM_SEGMENT_BONES,
  ...DIGIT_BONES,
] as const;

type OptionalBodyBone = (typeof OPTIONAL_BODY_BONES)[number];

export type RequiredBodyBone = Exclude<BodyBone, OptionalBodyBone>;

export type BodyHeads = Readonly<Record<RequiredBodyBone, Vec3>> &
  Readonly<Partial<Record<OptionalBodyBone, Vec3>>>;

export const BODY_PARENTS = {
  root: null,
  hips: 'root',
  spine: 'hips',
  spine1: 'spine',
  chest: 'spine1',
  neck: 'chest',
  head: 'neck',
  ear_L: 'head',
  ear_R: 'head',
  clavicle_L: 'chest',
  upper_arm_L: 'clavicle_L',
  forearm_L: 'upper_arm_L',
  forearm_twist_L: 'forearm_L',
  hand_L: 'forearm_twist_L',
  fingers_L: 'hand_L',
  clavicle_R: 'chest',
  upper_arm_R: 'clavicle_R',
  forearm_R: 'upper_arm_R',
  forearm_twist_R: 'forearm_R',
  hand_R: 'forearm_twist_R',
  fingers_R: 'hand_R',
  thigh_L: 'hips',
  shin_L: 'thigh_L',
  foot_L: 'shin_L',
  toes_L: 'foot_L',
  thigh_R: 'hips',
  shin_R: 'thigh_R',
  foot_R: 'shin_R',
  toes_R: 'foot_R',
  tail: 'hips',
  eye_L: 'head',
  eye_R: 'head',
  tail_tip: 'tail',
  jaw: 'head',
  upper_arm_seg0_L: 'upper_arm_L',
  upper_arm_seg1_L: 'upper_arm_L',
  upper_arm_seg2_L: 'upper_arm_L',
  upper_arm_seg3_L: 'upper_arm_L',
  forearm_seg0_L: 'forearm_L',
  forearm_seg1_L: 'forearm_L',
  forearm_seg2_L: 'forearm_L',
  forearm_seg3_L: 'forearm_L',
  elbow_L: 'upper_arm_L',
  wrist_L: 'forearm_twist_L',
  upper_arm_seg0_R: 'upper_arm_R',
  upper_arm_seg1_R: 'upper_arm_R',
  upper_arm_seg2_R: 'upper_arm_R',
  upper_arm_seg3_R: 'upper_arm_R',
  forearm_seg0_R: 'forearm_R',
  forearm_seg1_R: 'forearm_R',
  forearm_seg2_R: 'forearm_R',
  forearm_seg3_R: 'forearm_R',
  elbow_R: 'upper_arm_R',
  wrist_R: 'forearm_twist_R',
  digit1_L: 'fingers_L',
  digit2_L: 'fingers_L',
  digit3_L: 'fingers_L',
  digit4_L: 'fingers_L',
  digit5_L: 'fingers_L',
  digit1_R: 'fingers_R',
  digit2_R: 'fingers_R',
  digit3_R: 'fingers_R',
  digit4_R: 'fingers_R',
  digit5_R: 'fingers_R',
} as const satisfies Readonly<Record<BodyBone, BodyBone | null>>;

/** Left (`L`) is at -x (design 4.4). */
export type Side = 'L' | 'R';

export const BODY_LEG_BONES = [
  'thigh_L',
  'shin_L',
  'foot_L',
  'toes_L',
  'thigh_R',
  'shin_R',
  'foot_R',
  'toes_R',
] as const;

type BodyLegBone = (typeof BODY_LEG_BONES)[number];

export const BODY_TAIL_BONES = ['tail', 'tail_tip'] as const;

type BodyTailBone = (typeof BODY_TAIL_BONES)[number];

export const BODY_TRUNK_BONES = ['hips', 'spine', 'spine1', 'chest', 'neck', 'head'] as const;

type BodyTrunkBone = (typeof BODY_TRUNK_BONES)[number];

export const BODY_ARM_BONES = [
  'clavicle_L',
  'upper_arm_L',
  'forearm_L',
  'forearm_twist_L',
  'hand_L',
  'fingers_L',
  'clavicle_R',
  'upper_arm_R',
  'forearm_R',
  'forearm_twist_R',
  'hand_R',
  'fingers_R',
] as const;

export type BodyArmBone = (typeof BODY_ARM_BONES)[number];

/** The standing pose of a seated body that also stands, such as a soloist (design 4.4). */
export interface BodyStanding {
  /** The move from seated to standing. The lowest standing sole sets the height. */
  readonly lift: Vec3;
  /** The world turns from the bind pose to the pose of the sheet. */
  readonly turns: Readonly<Record<BodyLegBone, Quat>>;
  readonly tailTurns?: Readonly<Record<BodyTailBone, Quat>>;
  readonly trunkTurns?: Readonly<Partial<Record<BodyTrunkBone | 'tail', Quat>>>;
  /**
   * Used by `standingBody()` to solve the arm correctives again when the seated rig reclined the
   * trunk.
   */
  readonly armTurns?: Readonly<Record<BodyArmBone, Quat>>;
}

const BODY_PALETTES = ['tan'] as const;

export type BodyPalette = (typeof BODY_PALETTES)[number];

/** Matches `RAISE_LIMIT` of `tools/rig/blender/body_lib.py`. */
export const BODY_RAISES = 4;

/** A corrective shape for a raised upper arm, a bent elbow, or a bent wrist (design 4.4). */
export interface BodyRaise {
  readonly side: Side;
  /** Defaults to the upper arm when omitted. */
  readonly bone?: 'forearm' | 'hand';
  /**
   * The full-weight turn from the bind pose, in the axes of the chest, the upper arm, or the
   * forearm.
   */
  readonly turn: Quat;
  /** In radians from `turn`: full weight up to `full`, zero from `none`. */
  readonly fade: readonly [full: number, none: number];
}

/** The bead eyes that replace the mesh eyes (design 4.4, 4.5, `models/eyes.ts`). */
export interface BodyEyes {
  /** The head height that sizes the eyes, in meters. */
  readonly headHeight: number;
  /**
   * The unit direction of each eye in the bind pose. The bear head surface under the eye faces
   * 29° up, so the surface normal hid too much of the front.
   */
  readonly directions: Readonly<Record<Side, Vec3>>;
  readonly bends?: Readonly<Record<Side, EyeBend>>;
}

/** The eyelids of a body that shows its mesh eyes (design 4.4, 5.1). */
interface BodyLids {
  /** The turn from open to closed, in radians. */
  readonly angle: number;
  /** The unit hinge axis in the bind pose. A positive turn closes the lid down over the eye. */
  readonly axes: Readonly<Record<Side, Vec3>>;
}

/** Design 4.5, 7.2. */
export interface BodyTexture {
  /** The path to the web copy of the color map, relative to the repository. */
  readonly file: string;
  /**
   * The packed corner codes (`PackedBodyUvs.corners`); the UV points load later from
   * `bodies/<name>-uvs.ts`.
   */
  readonly corners: string;
  readonly palettes?: Readonly<Partial<Record<BodyPalette, string>>>;
}

/**
 * A packed rigged body in model axes (-z front, -x left, soles on y = 0, x = 0 symmetry plane),
 * in meters (design 4.4). Generated by `pnpm body-module <animal>`.
 */
export interface Body {
  /** The path to the source GLB, relative to the repository. */
  readonly source: string;
  readonly sha256: string;
  readonly scale: number;
  readonly heads: BodyHeads;
  /** The unit palm normal in the bind pose. */
  readonly palms: Readonly<Record<Side, Vec3>>;
  readonly fingerTips: Readonly<Record<Side, Vec3>>;
  /**
   * The upper-arm direction in the pose of the sheet (chest axes), where arm correctives reach full
   * weight.
   */
  readonly sheetArms: Readonly<Record<Side, Vec3>>;
  /** The head height `H` before any rig head scaling, so holds in `H` keep their places. */
  readonly headHeight: number;
  readonly headCenter: Vec3;
  readonly nose: Vec3;
  /** Falls back to `MOUTH_DROP` H below `nose` when omitted (design 4.4). */
  readonly mouth?: Vec3;
  /** `null` when the body shows mesh eyes (design 4.5). */
  readonly eyes: BodyEyes | null;
  readonly lids?: BodyLids;
  readonly floor: Vec3;
  /** `null` for a standing body. */
  readonly seatHeight: number | null;
  /** `null` for a standing body or a bench body. */
  readonly chairDepth: number | null;
  readonly chairWidth?: number;
  readonly benchDepth?: number;
  /**
   * `null` when the body never switches stance. Otherwise the leg correctives follow the arm
   * correctives.
   */
  readonly standing: BodyStanding | null;
  /** Up to {@link BODY_RAISES}; packed after the two arm-down shapes and before the leg shapes. */
  readonly raises?: readonly BodyRaise[];
  /** In degrees (design 4.5). */
  readonly crease: number;
  /** The sRGB channel threshold from 0 to 1 (`bodyCornerColorsSteps()`, design 4.5). */
  readonly colorBlend?: number;
  /** The head-turn limits and left-hand lift of a conductor, in degrees (design 5.4). */
  readonly cueHeadLeft?: number;
  readonly cueHeadRight?: number;
  readonly cueLift?: number;
  /**
   * The fold triangles that smooth across all `matte` neighbors with no crease limit (design 4.4).
   */
  readonly rim?: readonly number[];
  /** The mesh eyeball triangles that smooth with no crease limit (design 4.4). */
  readonly eyeballs?: readonly number[];
  readonly mesh: string;
  readonly texture?: BodyTexture;
  readonly palettes?: Readonly<Partial<Record<BodyPalette, string>>>;
  /** The unit elbow hinge axes in the bind pose for bodies with straight bind arms (design 4.4). */
  readonly hinges?: Readonly<Record<Side, Vec3>>;
}

export const BODY_INFLUENCES = 4;

const BODY_WEIGHT_STEPS = 255;

/** In meters. */
export const CORRECTIVE_STEP = 1e-4;

export const COLOR_STEPS = 65535;

/** Quarter texel of a 2048-pixel map. */
const UV_STEPS = 8192;

/** The sentinel UV coordinate for untextured corners. */
export const NO_UV = -1;

/** `u` from left, `v` from top, each 0 to 1. */
type BodyUv = readonly [u: number, v: number];

export type BodyTriangleUvs = readonly [BodyUv, BodyUv, BodyUv] | null;

export interface BodyVertex {
  /** In meters. */
  readonly position: Vec3;
  /** Pairs of `[bone index in BODY_BONES, weight]` summing to 1. */
  readonly skin: readonly (readonly [bone: number, weight: number])[];
}

export interface BodyTriangle {
  /** Counterclockwise from outside. */
  readonly corners: readonly [number, number, number];
  /** In linear values. */
  readonly color: Vec3;
  readonly finish: Finish;
}

export interface BodyMesh {
  /** In meters. */
  readonly positions: Float32Array;
  /** Four bone indices for each vertex. Unused slots are 0. */
  readonly joints: Uint8Array;
  /** Four weights for each vertex, summing to 1. */
  readonly weights: Float32Array;
  readonly corners: Uint32Array;
  /** Three numbers for each triangle, in linear values. */
  readonly colors: Float32Array;
  /** One index into `FINISH_ORDER` for each triangle. */
  readonly finishes: Uint8Array;
  /** Vertex deltas in meters. */
  readonly correctives: readonly Float32Array[];
}

/**
 * Quantizes normalized weights into integers summing to {@link BODY_WEIGHT_STEPS} by largest
 * remainder.
 */
export function weightSteps(weights: readonly number[]): number[] {
  const total = weights.reduce((sum, w) => sum + w, 0);
  const exact = weights.map((w) => (w / total) * BODY_WEIGHT_STEPS);
  const steps = exact.map(Math.floor);
  const order = exact
    .map((value, i) => [value - Math.floor(value), i] as const)
    .toSorted((a, b) => b[0] - a[0] || a[1] - b[1]);
  let missing = BODY_WEIGHT_STEPS - steps.reduce((sum, s) => sum + s, 0);
  for (const [, i] of order) {
    if (missing <= 0) {
      break;
    }
    steps[i] = (steps[i] ?? 0) + 1;
    missing -= 1;
  }
  return steps;
}

interface Palette {
  readonly colors: readonly (readonly [Vec3, Finish])[];
  readonly triangleColors: readonly number[];
}

function paletteOf(triangles: readonly BodyTriangle[]): Palette {
  const keys = new Map<string, number>();
  const colors: (readonly [Vec3, Finish])[] = [];
  const triangleColors = triangles.map((t) => {
    const steps = t.color.map((c) => Math.round(clamp01(c) * COLOR_STEPS));
    const key = `${steps.join(' ')} ${t.finish}`;
    let index = keys.get(key);
    if (index === undefined) {
      index = colors.length;
      keys.set(key, index);
      colors.push([[steps[0] ?? 0, steps[1] ?? 0, steps[2] ?? 0], t.finish]);
    }
    return index;
  });
  return { colors, triangleColors };
}

/** Packs a remapped color palette matching the order of {@link packBodyMesh} as base64. */
export function packBodyPalette(
  triangles: readonly BodyTriangle[],
  map: (color: Vec3, finish: Finish) => Vec3,
): string {
  const out: number[] = [];
  const { colors } = paletteOf(triangles);
  writeVarint(out, colors.length);
  for (const [steps, finish] of colors) {
    const linear: Vec3 = [steps[0] / COLOR_STEPS, steps[1] / COLOR_STEPS, steps[2] / COLOR_STEPS];
    for (const c of map(linear, finish)) {
      writeVarint(out, Math.round(clamp01(c) * COLOR_STEPS));
    }
  }
  return toBase64(out);
}

const RECENT_CORNERS = 8;

const PLANE_LIMIT = 0x10000;

/** Writes 16-bit integers as low-byte plane then high-byte plane for better gzip compression. */
function writePlanes(out: number[], values: readonly number[]): void {
  for (const value of values) {
    if (!Number.isInteger(value) || value < 0 || value >= PLANE_LIMIT) {
      throw new Error(`The number ${value} does not fit in two bytes.`);
    }
    out.push(value & 0xff);
  }
  for (const value of values) {
    out.push(value >> 8);
  }
}

function readPlanes(reader: ByteReader, count: number): Uint16Array {
  const values = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    values[i] = readByte(reader);
  }
  for (let i = 0; i < count; i++) {
    values[i] = (values[i] ?? 0) | (readByte(reader) << 8);
  }
  return values;
}

interface CornerState {
  readonly recent: number[];
  high: number;
  previous: number;
}

function noteCorner(state: CornerState, corner: number, place: number): void {
  if (place >= 0) {
    state.recent.splice(place, 1);
  }
  state.recent.unshift(corner);
  if (state.recent.length > RECENT_CORNERS) {
    state.recent.pop();
  }
  state.high = Math.max(state.high, corner);
  state.previous = corner;
}

function packCorners(corners: readonly number[]): number[] {
  const state: CornerState = { recent: [], high: -1, previous: 0 };
  return corners.map((corner) => {
    const place = state.recent.indexOf(corner);
    let code: number;
    if (place >= 0) {
      code = place;
    } else if (corner === state.high + 1) {
      code = RECENT_CORNERS;
    } else {
      code = RECENT_CORNERS + 1 + zigzag(corner - state.previous);
    }
    noteCorner(state, corner, place);
    return code;
  });
}

/**
 * Packs a body mesh into base64 as separate streams (counts, axis-delta byte planes, skin counts,
 * bones, weights, corner codes, palette, triangle colors, sparse corrective deltas) for gzip.
 */
export function packBodyMesh(
  vertices: readonly BodyVertex[],
  triangles: readonly BodyTriangle[],
  correctives: readonly (readonly Vec3[])[],
): string {
  const out: number[] = [];
  const { colors, triangleColors } = paletteOf(triangles);

  writeVarint(out, vertices.length);
  writeVarint(out, triangles.length);
  writeVarint(out, colors.length);
  writeVarint(out, correctives.length);
  for (let axis = 0; axis < 3; axis++) {
    let last = 0;
    writePlanes(
      out,
      vertices.map((vertex) => {
        const steps = packCoordinate(vertex.position[axis] ?? 0);
        const delta = zigzag(steps - last);
        last = steps;
        return delta;
      }),
    );
  }
  const bones: number[] = [];
  const steps: number[] = [];
  for (const [v, vertex] of vertices.entries()) {
    if (vertex.skin.length === 0 || vertex.skin.length > BODY_INFLUENCES) {
      throw new Error(`The vertex ${v} has ${vertex.skin.length} bones.`);
    }
    out.push(vertex.skin.length);
    bones.push(...vertex.skin.map(([bone]) => bone));
    steps.push(...weightSteps(vertex.skin.map(([, w]) => w)).slice(0, -1));
  }
  out.push(...bones, ...steps);
  const corners = triangles.flatMap((triangle) => [...triangle.corners]);
  for (const corner of corners) {
    if (!vertices[corner]) {
      throw new Error(`A triangle names the vertex ${corner}, which does not exist.`);
    }
  }
  for (const code of packCorners(corners)) {
    writeVarint(out, code);
  }
  for (const [colorSteps, finish] of colors) {
    for (const step of colorSteps) {
      writeVarint(out, step);
    }
    out.push(FINISH_ORDER.indexOf(finish));
  }
  for (const index of triangleColors) {
    writeVarint(out, index);
  }
  const moved = correctives.map((corrective) =>
    corrective.flatMap((move, v) =>
      move.some((d) => Math.round(d / CORRECTIVE_STEP) !== 0) ? [v] : [],
    ),
  );
  for (const list of moved) {
    writeVarint(out, list.length);
  }
  writePlanes(
    out,
    moved.flatMap((list) => list.map((v, k) => v - (list[k - 1] ?? 0))),
  );
  for (let axis = 0; axis < 3; axis++) {
    for (const [s, list] of moved.entries()) {
      for (const v of list) {
        writeVarint(out, zigzag(Math.round((correctives[s]?.[v]?.[axis] ?? 0) / CORRECTIVE_STEP)));
      }
    }
  }
  return toBase64(out);
}

/** Unpacks a mesh from {@link packBodyMesh}, optionally replacing its colors with `palette`. */
export function unpackBodyMesh(packed: string, palette?: string): BodyMesh {
  const reader = byteReader(packed);
  const vertexCount = readVarint(reader);
  const triangleCount = readVarint(reader);
  const colorCount = readVarint(reader);
  const correctiveCount = readVarint(reader);

  const positions = new Float32Array(vertexCount * 3);
  for (let axis = 0; axis < 3; axis++) {
    const deltas = readPlanes(reader, vertexCount);
    let last = 0;
    for (let v = 0; v < vertexCount; v++) {
      last += unzigzag(deltas[v] ?? 0);
      positions[v * 3 + axis] = last * PACKED_STEP;
    }
  }

  const joints = new Uint8Array(vertexCount * BODY_INFLUENCES);
  const weights = new Float32Array(vertexCount * BODY_INFLUENCES);
  const counts = Array.from({ length: vertexCount }, () => readByte(reader));
  for (const [v, count] of counts.entries()) {
    for (let k = 0; k < count; k++) {
      joints[v * BODY_INFLUENCES + k] = readByte(reader);
    }
  }
  for (const [v, count] of counts.entries()) {
    let rest = BODY_WEIGHT_STEPS;
    for (let k = 0; k < count; k++) {
      const step = k < count - 1 ? readByte(reader) : rest;
      rest -= step;
      weights[v * BODY_INFLUENCES + k] = step / BODY_WEIGHT_STEPS;
    }
  }

  const corners = new Uint32Array(triangleCount * 3);
  const state: CornerState = { recent: [], high: -1, previous: 0 };
  for (let c = 0; c < corners.length; c++) {
    const code = readVarint(reader);
    const place = code < RECENT_CORNERS ? code : -1;
    let corner: number;
    if (place >= 0) {
      corner = state.recent[place] ?? -1;
    } else if (code === RECENT_CORNERS) {
      corner = state.high + 1;
    } else {
      corner = state.previous + unzigzag(code - RECENT_CORNERS - 1);
    }
    if (corner < 0 || corner >= vertexCount) {
      throw new Error(`The corner ${c} names the vertex ${corner}, which does not exist.`);
    }
    corners[c] = corner;
    noteCorner(state, corner, place);
  }

  const entries = Array.from({ length: colorCount }, () => {
    const rgb = [0, 1, 2].map(() => readVarint(reader) / COLOR_STEPS);
    return { rgb, finish: readByte(reader) };
  });
  if (palette !== undefined) {
    const other = byteReader(palette);
    const count = readVarint(other);
    if (count !== colorCount) {
      throw new Error(`The palette has ${count} colors, and the mesh has ${colorCount}.`);
    }
    for (const entry of entries) {
      entry.rgb = [0, 1, 2].map(() => readVarint(other) / COLOR_STEPS);
    }
  }
  const colors = new Float32Array(triangleCount * 3);
  const finishes = new Uint8Array(triangleCount);
  for (let t = 0; t < triangleCount; t++) {
    const entry = entries[readVarint(reader)];
    colors.set(entry?.rgb ?? [1, 1, 1], t * 3);
    finishes[t] = entry?.finish ?? 0;
  }

  const moved = Array.from({ length: correctiveCount }, () => readVarint(reader));
  const steps = readPlanes(
    reader,
    moved.reduce((sum, count) => sum + count, 0),
  );
  let at = 0;
  const lists = moved.map((count) => {
    const list = new Uint32Array(count);
    let v = 0;
    for (let k = 0; k < count; k++) {
      v += steps[at] ?? 0;
      at += 1;
      list[k] = v;
    }
    return list;
  });
  const correctives = lists.map(() => new Float32Array(vertexCount * 3));
  for (let axis = 0; axis < 3; axis++) {
    for (const [s, list] of lists.entries()) {
      const corrective = correctives[s];
      for (const v of list) {
        const move = unzigzag(readVarint(reader)) * CORRECTIVE_STEP;
        if (corrective) {
          corrective[v * 3 + axis] = move;
        }
      }
    }
  }
  return { positions, joints, weights, corners, colors, finishes, correctives };
}

type UvFrame = Pick<BodyMesh, 'positions' | 'corners'>;

/** In steps of {@link UV_STEPS}. */
type UvSteps = readonly [u: number, v: number];

/**
 * Predicts a corner UV from two known corners of the triangle by angle-preserving projection (v
 * from top).
 */
function predictUv(
  frame: UvFrame,
  t: number,
  known: readonly (readonly [corner: number, point: UvSteps])[],
  k: number,
  last: UvSteps,
): UvSteps {
  const [first, second] = known;
  if (!first) {
    return last;
  }
  if (!second) {
    return first[1];
  }
  const place = (corner: number): Vec3 => {
    const v = frame.corners[t * 3 + corner] ?? 0;
    return [
      frame.positions[v * 3] ?? 0,
      frame.positions[v * 3 + 1] ?? 0,
      frame.positions[v * 3 + 2] ?? 0,
    ];
  };
  const [a, b, c] = [place(first[0]), place(second[0]), place(k)];
  const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const d = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ee = (e[0] ?? 0) ** 2 + (e[1] ?? 0) ** 2 + (e[2] ?? 0) ** 2;
  if (ee === 0) {
    return first[1];
  }
  const s =
    ((d[0] ?? 0) * (e[0] ?? 0) + (d[1] ?? 0) * (e[1] ?? 0) + (d[2] ?? 0) * (e[2] ?? 0)) / ee;
  const w = [0, 1, 2].map((i) => (d[i] ?? 0) - s * (e[i] ?? 0));
  const h = Math.sqrt(((w[0] ?? 0) ** 2 + (w[1] ?? 0) ** 2 + (w[2] ?? 0) ** 2) / ee);
  const [ua, va] = first[1];
  const [fu, fv] = [second[1][0] - ua, second[1][1] - va];
  const side = (second[0] - first[0] + 3) % 3 === 1 ? 1 : -1;
  const clamp = (x: number): number => Math.min(UV_STEPS, Math.max(0, Math.round(x)));
  return [clamp(ua + s * fu + side * h * fv), clamp(va + s * fv - side * h * fu)];
}

function noteUv<T>(lists: Map<number, T[]>, vertex: number, place: number, point: T): void {
  let list = lists.get(vertex);
  if (!list) {
    list = [];
    lists.set(vertex, list);
  }
  if (place >= 0) {
    list.splice(place, 1);
  }
  list.unshift(point);
}

/**
 * Split into `corners` (bundled with the body) and `points` (loaded after the first frame, design
 * 7.2).
 */
export interface PackedBodyUvs {
  readonly corners: string;
  readonly points: string;
}

/** Packs triangle UVs into topology (`corners`) and predicted coordinate residuals (`points`). */
export function packBodyUvs(uvs: readonly BodyTriangleUvs[], frame: UvFrame): PackedBodyUvs {
  if (uvs.length * 3 !== frame.corners.length) {
    throw new Error(`The mesh has ${frame.corners.length / 3} triangles, and ${uvs.length} UVs.`);
  }
  const lists = new Map<number, UvSteps[]>();
  let last: UvSteps = [0, 0];
  const codes: number[] = [];
  const misses: [number[], number[]] = [[], []];
  for (const [t, triangle] of uvs.entries()) {
    if (!triangle) {
      continue;
    }
    const points = triangle.map(([u, v]): UvSteps => {
      if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) {
        throw new Error(`The texture point (${u}, ${v}) is out of the range from 0 to 1.`);
      }
      return [Math.round(u * UV_STEPS), Math.round(v * UV_STEPS)];
    });
    const placeIn = (list: readonly UvSteps[], point: UvSteps): number =>
      list.findIndex(([u, v]) => u === point[0] && v === point[1]);
    const known: (readonly [number, UvSteps])[] = [];
    for (const [k, point] of points.entries()) {
      if (placeIn(lists.get(frame.corners[t * 3 + k] ?? 0) ?? [], point) >= 0) {
        known.push([k, point]);
      }
    }
    for (const [k, point] of points.entries()) {
      const list = lists.get(frame.corners[t * 3 + k] ?? 0) ?? [];
      const place = placeIn(list, point);
      codes.push(place >= 0 ? place : list.length);
      if (place < 0) {
        const guess = predictUv(frame, t, known, k, last);
        misses[0].push(zigzag(point[0] - guess[0]));
        misses[1].push(zigzag(point[1] - guess[1]));
        known.push([k, point]);
        last = point;
      }
      noteUv(lists, frame.corners[t * 3 + k] ?? 0, place, point);
    }
  }

  const corners: number[] = [];
  writeVarint(corners, uvs.length);
  corners.push(...uvs.map((triangle) => (triangle ? 1 : 0)));
  for (const code of codes) {
    writeVarint(corners, code);
  }
  const points: number[] = [];
  writeVarint(points, misses[0].length);
  writePlanes(points, misses[0]);
  writePlanes(points, misses[1]);
  return { corners: toBase64(corners), points: toBase64(points) };
}

/** Unpacks per-corner UV point indices, or -1 for untextured triangles. */
export function unpackBodyUvCorners(packed: string, frame: Pick<BodyMesh, 'corners'>): Int32Array {
  const reader = byteReader(packed);
  const triangleCount = readVarint(reader);
  if (triangleCount * 3 !== frame.corners.length) {
    throw new Error(
      `The mesh has ${frame.corners.length / 3} triangles, and ${triangleCount} UVs.`,
    );
  }
  const textured = Array.from({ length: triangleCount }, () => readByte(reader) === 1);

  const out = new Int32Array(triangleCount * 3).fill(-1);
  const lists = new Map<number, number[]>();
  let next = 0;
  for (const [t, has] of textured.entries()) {
    if (!has) {
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const vertex = frame.corners[t * 3 + k] ?? 0;
      const list = lists.get(vertex);
      const length = list?.length ?? 0;
      const code = readVarint(reader);
      if (code > length) {
        throw new Error(
          `A corner names the texture point ${code} of its vertex, which does not exist.`,
        );
      }
      let point = next;
      if (code < length) {
        point = list?.[code] ?? -1;
      } else {
        next += 1;
      }
      noteUv(lists, vertex, code < length ? code : -1, point);
      out[t * 3 + k] = point;
    }
  }
  return out;
}

/** Unpacks per-corner `(u, v)` floats, filling untextured corners with {@link NO_UV}. */
export function unpackBodyUvs(packed: string, corners: Int32Array, frame: UvFrame): Float32Array {
  const reader = byteReader(packed);
  const count = readVarint(reader);
  const missU = readPlanes(reader, count);
  const missV = readPlanes(reader, count);

  const values = new Int32Array(count * 2);
  const out = new Float32Array(corners.length * 2).fill(NO_UV);
  let last: UvSteps = [0, 0];
  let next = 0;
  for (let t = 0; t * 3 < corners.length; t++) {
    if ((corners[t * 3] ?? -1) < 0) {
      continue;
    }
    const first = next;
    const known: (readonly [number, UvSteps])[] = [];
    for (let k = 0; k < 3; k++) {
      const point = corners[t * 3 + k] ?? 0;
      if (point < first) {
        known.push([k, [values[point * 2] ?? 0, values[point * 2 + 1] ?? 0]]);
      }
    }
    for (let k = 0; k < 3; k++) {
      const point = corners[t * 3 + k] ?? 0;
      if (point === next) {
        if (point >= count) {
          throw new Error(
            `A corner names the texture point ${point}, and the packed points hold ${count}.`,
          );
        }
        const guess = predictUv(frame, t, known, k, last);
        last = [guess[0] + unzigzag(missU[point] ?? 0), guess[1] + unzigzag(missV[point] ?? 0)];
        values[point * 2] = last[0];
        values[point * 2 + 1] = last[1];
        known.push([k, last]);
        next = point + 1;
      }
      out[(t * 3 + k) * 2] = (values[point * 2] ?? 0) / UV_STEPS;
      out[(t * 3 + k) * 2 + 1] = (values[point * 2 + 1] ?? 0) / UV_STEPS;
    }
  }
  if (next !== count) {
    throw new Error(
      `The corners name ${next} texture points, and the packed points hold ${count}.`,
    );
  }
  return out;
}
