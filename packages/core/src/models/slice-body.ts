import { Vector3 } from 'three';

import type { MeshData } from './mesh.ts';
import { boneIndex } from './rig.ts';
import type { BoneName } from './rig.ts';
import type { Vec3 } from './tuples.ts';

const SLICE_BINS = 24;

/** In head heights. */
const SLICE_STEP = 0.04;

/** The bones that the arms keep clear of (design 4.4). */
const SLICE_BONES: readonly BoneName[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'jaw',
  'earL',
  'earR',
  'trunk1',
  'trunk2',
  'trunk3',
  'tail1',
  'tail2',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'footL',
  'footR',
];

/** The horizontal bind-pose slices of one bone, binned across {@link SLICE_BINS} angles. */
export interface BodyPart {
  readonly bone: number;
  readonly bottom: number;
  readonly step: number;
  readonly slices: number;
  /** The packed `(x, z)` center of each slice. */
  readonly middles: Float32Array;
  /** The packed radii (`slices × SLICE_BINS`). */
  readonly radii: Float32Array;
  /** The center of the bounding sphere in the bind pose. */
  readonly center: Vec3;
  readonly radius: number;
}

interface SliceBody {
  readonly parts: readonly BodyPart[];
}

export function boneCorners(mesh: MeshData, bone: number): Vec3[] {
  const { positions, bones } = mesh;
  const seen = new Set<string>();
  const out: Vec3[] = [];
  for (let c = 0; c < bones.length; c++) {
    if (bones[c] !== bone) {
      continue;
    }
    const point: Vec3 = [
      positions[c * 3] ?? 0,
      positions[c * 3 + 1] ?? 0,
      positions[c * 3 + 2] ?? 0,
    ];
    const key = point.join(' ');
    if (!seen.has(key)) {
      seen.add(key);
      out.push(point);
    }
  }
  return out;
}

function fillBins(radii: Float32Array): void {
  const full = [...radii.keys()].filter((b) => (radii[b] ?? -1) >= 0);
  if (full.length === 0) {
    radii.fill(0);
    return;
  }
  const copy = radii.slice();
  for (let b = 0; b < SLICE_BINS; b++) {
    if ((copy[b] ?? -1) >= 0) {
      continue;
    }
    const before = full.findLast((f) => f < b) ?? (full.at(-1) ?? 0) - SLICE_BINS;
    const after = full.find((f) => f > b) ?? (full[0] ?? 0) + SLICE_BINS;
    const t = (b - before) / (after - before);
    const a = copy[(before + SLICE_BINS) % SLICE_BINS] ?? 0;
    radii[b] = a + ((copy[after % SLICE_BINS] ?? 0) - a) * t;
  }
}

function bodyPart(bone: number, corners: readonly Vec3[], h: number): BodyPart | null {
  if (corners.length < 4) {
    return null;
  }
  const ys = corners.map((p) => p[1]);
  const bottom = Math.min(...ys);
  const top = Math.max(...ys);
  const slices = Math.max(2, Math.ceil((top - bottom) / (SLICE_STEP * h)) + 1);
  const step = Math.max((top - bottom) / (slices - 1), 1e-6);
  const middles = new Float32Array(slices * 2);
  const radii = new Float32Array(slices * SLICE_BINS);

  for (let s = 0; s < slices; s++) {
    const y = bottom + s * step;
    const band = corners.filter((p) => Math.abs(p[1] - y) <= step);
    const xs = band.map((p) => p[0]);
    const zs = band.map((p) => p[2]);
    const mx = band.length > 0 ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
    const mz = band.length > 0 ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0;
    middles.set([mx, mz], s * 2);
    const bins = radii.subarray(s * SLICE_BINS, (s + 1) * SLICE_BINS);
    bins.fill(-1);
    for (const [x, , z] of band) {
      const turn = Math.atan2(z - mz, x - mx) / (2 * Math.PI);
      const b = Math.round((turn - Math.floor(turn)) * SLICE_BINS) % SLICE_BINS;
      bins[b] = Math.max(bins[b] ?? -1, Math.hypot(x - mx, z - mz));
    }
    fillBins(bins);
  }

  const center = new Vector3();
  for (const p of corners) {
    center.add(new Vector3(...p));
  }
  center.divideScalar(corners.length);
  const radius = Math.max(...corners.map((p) => center.distanceTo(new Vector3(...p))));
  return {
    bone,
    bottom,
    step,
    slices,
    middles,
    radii,
    center: [center.x, center.y, center.z],
    radius,
  };
}

/** Builds the arm-clearance slices of a body in its bind pose (design 4.4). `h` is in meters. */
export function sliceBody(mesh: MeshData, h: number): SliceBody {
  const parts: BodyPart[] = [];
  for (const name of SLICE_BONES) {
    const bone = boneIndex(name);
    const part = bodyPart(bone, boneCorners(mesh, bone), h);
    if (part) {
      parts.push(part);
    }
  }
  return { parts };
}

/**
 * Returns the depth of `local` (in bind axes) inside `part`, in meters, or `-Infinity` outside its
 * height range, and writes the outward unit direction to `out`.
 */
export function bindDepth(part: BodyPart, local: Vector3, out: Vector3): number {
  const at = (local.y - part.bottom) / part.step;
  if (at < 0 || at > part.slices - 1) {
    return -Infinity;
  }
  const s0 = Math.min(Math.floor(at), part.slices - 2);
  const t = at - s0;
  const mix = (a: number, b: number, u: number): number => a + (b - a) * u;
  const mx = mix(part.middles[s0 * 2] ?? 0, part.middles[s0 * 2 + 2] ?? 0, t);
  const mz = mix(part.middles[s0 * 2 + 1] ?? 0, part.middles[s0 * 2 + 3] ?? 0, t);
  const dx = local.x - mx;
  const dz = local.z - mz;
  const distance = Math.hypot(dx, dz);
  const turn = Math.atan2(dz, dx) / (2 * Math.PI);
  const bin = (turn - Math.floor(turn)) * SLICE_BINS;
  const b0 = Math.floor(bin) % SLICE_BINS;
  const b1 = (b0 + 1) % SLICE_BINS;
  const u = bin - Math.floor(bin);
  const radius = (s: number): number =>
    mix(part.radii[s * SLICE_BINS + b0] ?? 0, part.radii[s * SLICE_BINS + b1] ?? 0, u);
  const depth = mix(radius(s0), radius(s0 + 1), t) - distance;
  if (distance > 1e-9) {
    out.set(dx / distance, 0, dz / distance);
  } else {
    out.set(0, 0, -1);
  }
  return depth;
}
