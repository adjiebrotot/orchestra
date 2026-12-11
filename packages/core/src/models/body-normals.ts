import { runAll } from '../score/steps.ts';
import type { Steps } from '../score/steps.ts';
import { FINISH_ORDER } from './mesh.ts';
import type { BodyMesh } from './body-format.ts';

const MATTE = FINISH_ORDER.indexOf('matte');

/**
 * Calculates per-corner unit normals with a crease angle in degrees (design 4.4, 4.5). Only
 * `matte` faces smooth across creases; `rim` fold faces smooth across all `matte` neighbors with
 * no crease limit, and `eyeballs` smooth across eyeball neighbors with no crease limit.
 */
export function bodyNormals(
  mesh: Pick<BodyMesh, 'positions' | 'corners' | 'finishes'>,
  crease: number,
  rim: readonly number[] = [],
  eyeballs: readonly number[] = [],
): Float32Array {
  return runAll(bodyCorrectiveNormalsSteps(mesh, crease, [], rim, eyeballs)).corners;
}

export interface CorrectiveNormals {
  readonly corners: Float32Array;
  /** Per-corner normal delta for each corrective shape at full weight. */
  readonly moves: readonly Float32Array[];
}

/**
 * Calculates the base normals and each corrective normal delta in steps, recomputing only vertices
 * adjacent to moved vertices (design 7.2).
 */
export function* bodyCorrectiveNormalsSteps(
  mesh: Pick<BodyMesh, 'positions' | 'corners' | 'finishes'>,
  crease: number,
  correctives: readonly Float32Array[],
  rim: readonly number[] = [],
  eyeballs: readonly number[] = [],
): Steps<CorrectiveNormals> {
  const rules = normalRules(mesh, crease, rim, eyeballs);
  const frame = meshFrame(mesh);
  const corners = new Float32Array(mesh.corners.length * 3);
  for (let c = 0; c < mesh.corners.length; c++) {
    writeCornerNormal(rules, frame, c, corners);
  }
  const moves: Float32Array[] = [];
  for (const corrective of correctives) {
    yield;
    moves.push(correctiveMove(mesh, rules, frame, corners, corrective));
  }
  return { corners, moves };
}

function correctiveMove(
  mesh: Pick<BodyMesh, 'positions' | 'corners'>,
  rules: NormalRules,
  frame: MeshFrame,
  base: Float32Array,
  corrective: Float32Array,
): Float32Array {
  const { positions, corners } = mesh;
  const moved = positions.map((p, i) => p + (corrective[i] ?? 0));
  const vertexCount = positions.length / 3;
  const moves = new Uint8Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    const x = corrective[v * 3] ?? 0;
    const y = corrective[v * 3 + 1] ?? 0;
    const z = corrective[v * 3 + 2] ?? 0;
    moves[v] = x !== 0 || y !== 0 || z !== 0 ? 1 : 0;
  }
  const faces = frame.faces.slice();
  const angles = frame.angles.slice();
  const near = new Uint8Array(vertexCount);
  for (let t = 0; t < corners.length / 3; t++) {
    const a = corners[t * 3] ?? 0;
    const b = corners[t * 3 + 1] ?? 0;
    const c = corners[t * 3 + 2] ?? 0;
    if (moves[a] === 1 || moves[b] === 1 || moves[c] === 1) {
      frameTriangle(moved, corners, t, faces, angles);
      near[a] = 1;
      near[b] = 1;
      near[c] = 1;
    }
  }
  const movedFrame: MeshFrame = { faces, angles, start: frame.start, around: frame.around };
  const after = base.slice();
  for (let v = 0; v < vertexCount; v++) {
    if (near[v] === 1) {
      for (let i = frame.start[v] ?? 0; i < (frame.start[v + 1] ?? 0); i++) {
        writeCornerNormal(rules, movedFrame, frame.around[i] ?? 0, after);
      }
    }
  }
  const move = new Float32Array(base.length);
  for (let i = 0; i < base.length; i++) {
    move[i] = (after[i] ?? 0) - (base[i] ?? 0);
  }
  return move;
}

interface NormalRules {
  readonly corners: Uint32Array;
  readonly finishes: Uint8Array;
  readonly isRim: Uint8Array;
  readonly isBall: Uint8Array;
  readonly limit: number;
}

function normalRules(
  mesh: Pick<BodyMesh, 'corners' | 'finishes'>,
  crease: number,
  rim: readonly number[],
  eyeballs: readonly number[],
): NormalRules {
  const { corners, finishes } = mesh;
  return {
    corners,
    finishes,
    isRim: faceFlags(corners.length / 3, rim),
    isBall: faceFlags(corners.length / 3, eyeballs),
    limit: Math.cos((crease * Math.PI) / 180) - 1e-6,
  };
}

function writeCornerNormal(
  rules: NormalRules,
  frame: MeshFrame,
  c: number,
  out: Float32Array,
): void {
  const { corners, finishes, isRim, isBall, limit } = rules;
  const { faces, angles, start, around } = frame;
  const own = Math.floor(c / 3);
  const ox = faces[own * 3] ?? 0;
  const oy = faces[own * 3 + 1] ?? 0;
  const oz = faces[own * 3 + 2] ?? 0;
  let sx = ox;
  let sy = oy;
  let sz = oz;
  const ball = isBall[own] === 1;
  if (finishes[own] === MATTE || ball) {
    sx = 0;
    sy = 0;
    sz = 0;
    const whole = isRim[own] === 1;
    const v = corners[c] ?? 0;
    for (let i = start[v] ?? 0; i < (start[v + 1] ?? 0); i++) {
      const other = around[i] ?? 0;
      const face = Math.floor(other / 3);
      const fx = faces[face * 3] ?? 0;
      const fy = faces[face * 3 + 1] ?? 0;
      const fz = faces[face * 3 + 2] ?? 0;
      const skin = finishes[face] === MATTE;
      let counts = whole ? skin : other === c || (skin && ox * fx + oy * fy + oz * fz >= limit);
      if (ball) {
        counts = isBall[face] === 1;
      }
      if (counts) {
        const weight = angles[other] ?? 0;
        sx += fx * weight;
        sy += fy * weight;
        sz += fz * weight;
      }
    }
  }
  let length = Math.hypot(sx, sy, sz);
  if (length === 0) {
    [sx, sy, sz] = ox !== 0 || oy !== 0 || oz !== 0 ? [ox, oy, oz] : [0, 1, 0];
    length = 1;
  }
  out[c * 3] = sx / length;
  out[c * 3 + 1] = sy / length;
  out[c * 3 + 2] = sz / length;
}

const COLOR_CORNERS_PER_STEP = 4000;

/**
 * Blends per-triangle linear `colors` across `matte` corners within `crease` degrees and `blend`
 * sRGB channel difference, in steps (design 4.5, 7.2).
 */
export function* bodyCornerColorsSteps(
  mesh: Pick<BodyMesh, 'positions' | 'corners' | 'finishes'>,
  colors: ArrayLike<number>,
  crease: number,
  blend: number,
): Steps<Float32Array> {
  const { corners, finishes } = mesh;
  const cornerCount = corners.length;
  const out = new Float32Array(cornerCount * 3);
  for (let c = 0; c < cornerCount; c++) {
    const t = Math.floor(c / 3);
    out[c * 3] = colors[t * 3] ?? 0;
    out[c * 3 + 1] = colors[t * 3 + 1] ?? 0;
    out[c * 3 + 2] = colors[t * 3 + 2] ?? 0;
  }
  if (blend <= 0) {
    return out;
  }
  const { faces, angles, start, around } = meshFrame(mesh);
  yield;
  const srgb = Float32Array.from({ length: colors.length }, (_, i) => toSrgb(colors[i] ?? 0));
  const limit = Math.cos((crease * Math.PI) / 180) - 1e-6;
  for (let c = 0; c < cornerCount; c++) {
    if (c % COLOR_CORNERS_PER_STEP === COLOR_CORNERS_PER_STEP - 1) {
      yield;
    }
    const own = Math.floor(c / 3);
    if (finishes[own] !== MATTE) {
      continue;
    }
    const ox = faces[own * 3] ?? 0;
    const oy = faces[own * 3 + 1] ?? 0;
    const oz = faces[own * 3 + 2] ?? 0;
    let r = 0;
    let g = 0;
    let b = 0;
    let total = 0;
    const v = corners[c] ?? 0;
    for (let i = start[v] ?? 0; i < (start[v + 1] ?? 0); i++) {
      const other = around[i] ?? 0;
      const face = Math.floor(other / 3);
      if (finishes[face] !== MATTE) {
        continue;
      }
      const turn =
        ox * (faces[face * 3] ?? 0) +
        oy * (faces[face * 3 + 1] ?? 0) +
        oz * (faces[face * 3 + 2] ?? 0);
      let step = 0;
      for (let k = 0; k < 3; k++) {
        step = Math.max(step, Math.abs((srgb[face * 3 + k] ?? 0) - (srgb[own * 3 + k] ?? 0)));
      }
      if (other === c || (turn >= limit && step <= blend)) {
        const weight = angles[other] ?? 0;
        r += (colors[face * 3] ?? 0) * weight;
        g += (colors[face * 3 + 1] ?? 0) * weight;
        b += (colors[face * 3 + 2] ?? 0) * weight;
        total += weight;
      }
    }
    if (total > 0) {
      out[c * 3] = r / total;
      out[c * 3 + 1] = g / total;
      out[c * 3 + 2] = b / total;
    }
  }
  return out;
}

function toSrgb(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
}

function faceFlags(count: number, list: readonly number[]): Uint8Array {
  const flags = new Uint8Array(count);
  for (const t of list) {
    flags[t] = 1;
  }
  return flags;
}

interface MeshFrame {
  readonly faces: Float32Array;
  readonly angles: Float32Array;
  readonly start: Uint32Array;
  readonly around: Uint32Array;
}

function frameTriangle(
  p: Float32Array,
  corners: Uint32Array,
  t: number,
  faces: Float32Array,
  angles: Float32Array,
): void {
  const a = (corners[t * 3] ?? 0) * 3;
  const b = (corners[t * 3 + 1] ?? 0) * 3;
  const c = (corners[t * 3 + 2] ?? 0) * 3;
  const ux = (p[b] ?? 0) - (p[a] ?? 0);
  const uy = (p[b + 1] ?? 0) - (p[a + 1] ?? 0);
  const uz = (p[b + 2] ?? 0) - (p[a + 2] ?? 0);
  const wx = (p[c] ?? 0) - (p[a] ?? 0);
  const wy = (p[c + 1] ?? 0) - (p[a + 1] ?? 0);
  const wz = (p[c + 2] ?? 0) - (p[a + 2] ?? 0);
  const nx = uy * wz - uz * wy;
  const ny = uz * wx - ux * wz;
  const nz = ux * wy - uy * wx;
  const length = Math.hypot(nx, ny, nz);
  if (length > 0) {
    faces[t * 3] = nx / length;
    faces[t * 3 + 1] = ny / length;
    faces[t * 3 + 2] = nz / length;
  } else {
    faces.fill(0, t * 3, t * 3 + 3);
  }
  const ends = [a, b, c];
  for (let k = 0; k < 3; k++) {
    const o = ends[k] ?? 0;
    const e = ends[(k + 1) % 3] ?? 0;
    const f = ends[(k + 2) % 3] ?? 0;
    const ex = (p[e] ?? 0) - (p[o] ?? 0);
    const ey = (p[e + 1] ?? 0) - (p[o + 1] ?? 0);
    const ez = (p[e + 2] ?? 0) - (p[o + 2] ?? 0);
    const fx = (p[f] ?? 0) - (p[o] ?? 0);
    const fy = (p[f + 1] ?? 0) - (p[o + 1] ?? 0);
    const fz = (p[f + 2] ?? 0) - (p[o + 2] ?? 0);
    const lengths = Math.hypot(ex, ey, ez) * Math.hypot(fx, fy, fz);
    angles[t * 3 + k] =
      lengths > 0
        ? Math.acos(Math.min(1, Math.max(-1, (ex * fx + ey * fy + ez * fz) / lengths)))
        : 0;
  }
}

function meshFrame(mesh: Pick<BodyMesh, 'positions' | 'corners'>): MeshFrame {
  const { positions: p, corners } = mesh;
  const cornerCount = corners.length;
  const faces = new Float32Array(cornerCount);
  const angles = new Float32Array(cornerCount);
  for (let t = 0; t < cornerCount / 3; t++) {
    frameTriangle(p, corners, t, faces, angles);
  }

  const vertexCount = p.length / 3;
  const start = new Uint32Array(vertexCount + 1);
  for (const v of corners) {
    start[v + 1] = (start[v + 1] ?? 0) + 1;
  }
  for (let v = 0; v < vertexCount; v++) {
    start[v + 1] = (start[v + 1] ?? 0) + (start[v] ?? 0);
  }
  const fill = start.slice(0, vertexCount);
  const around = new Uint32Array(cornerCount);
  for (let c = 0; c < cornerCount; c++) {
    const v = corners[c] ?? 0;
    around[fill[v] ?? 0] = c;
    fill[v] = (fill[v] ?? 0) + 1;
  }

  return { faces, angles, start, around };
}
