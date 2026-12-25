import type { Rgb, Transform } from './mesh.ts';

/**
 * The material under a finish (design 4.5, materials). The order gives the number of each one in
 * {@link MeshData.grain}, and the shader of `surface-grain.ts` draws its pattern. `none` is a
 * plain surface.
 */
export const GRAINS = [
  'none',
  'spruce',
  'maple',
  'ebony',
  'beech',
  'rosewood',
  'brass',
  'copper',
  'steel',
  'paint',
  'leather',
  'felt',
  'skin',
  'paper',
] as const;

export type Grain = (typeof GRAINS)[number];

/** A color that names its material, so that each part of that color gets the pattern. */
export interface GrainedRgb extends Rgb {
  readonly grain: Grain;
}

/** Gives a color its material. */
export function grained(color: Rgb, grain: Grain): GrainedRgb {
  const [r, g, b] = color;
  return Object.assign([r, g, b] as const, { grain });
}

/** Gives the material of a color, or `none` for a plain color. */
export function grainOf(color: Rgb | GrainedRgb): Grain {
  return 'grain' in color ? color.grain : 'none';
}

/** The pattern of a part: its material and the place of each corner in it. */
export interface PartGrain {
  readonly kind: Grain;
  /** 3 numbers for each corner, in meters, with the grain along the first axis. */
  readonly places: readonly number[];
}

/** The number of values for each corner in {@link MeshData.grain}. */
export const GRAIN_SIZE = 4;

/** The largest place in a pattern, in meters. It is the 1 of the normalized values. */
export const GRAIN_REACH = 4;

/** The step between the numbers of two materials in the fourth value of a corner. */
export const GRAIN_STEP = 256;

/** The farthest shift of a pattern along the grain, and across it, in meters. */
const SHIFT = { along: 1.4, across: 0.12 } as const;

/**
 * The materials whose pattern has its center line on the part, as the joined halves of a violin.
 */
const CENTERED: ReadonlySet<Grain> = new Set(['spruce', 'maple', 'skin', 'copper', 'brass']);

/** Gives a value from -1 to 1 from a place, so that two parts of one shape look different. */
function scatter(x: number, y: number, z: number, salt: number): number {
  const wave = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + salt * 53.3) * 43758.5453;
  return (wave - Math.floor(wave)) * 2 - 1;
}

/**
 * Gives the place of each corner in the pattern of its material. The grain of a wood runs along
 * the longest side of the part, as a maker cuts it. `corners` and `at` are the shape and the
 * place of the part, and `size` is a scale after `at`.
 */
export function grainPlaces(
  corners: readonly number[],
  at: Transform,
  kind: Grain,
  size = 1,
): number[] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const [i, value] of corners.entries()) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis] ?? 0, value);
    max[axis] = Math.max(max[axis] ?? 0, value);
  }
  const scale = at.scale.map((value) => Math.abs(value) * size);
  const spans = scale.map((value, axis) => ((max[axis] ?? 0) - (min[axis] ?? 0)) * value);
  let along = 0;
  for (const [axis, span] of spans.entries()) {
    if (span > (spans[along] ?? 0) * 1.02) {
      along = axis;
    }
  }
  const [px, py, pz] = at.position;
  const centered = CENTERED.has(kind);
  const shift = [0, 1, 2].map(
    (salt) => scatter(px, py, pz, salt) * (salt === 0 ? SHIFT.along : centered ? 0 : SHIFT.across),
  );
  const places: number[] = [];
  const order = [along, (along + 1) % 3, (along + 2) % 3];
  for (let c = 0; c < corners.length / 3; c++) {
    for (const [k, axis] of order.entries()) {
      places.push((corners[c * 3 + axis] ?? 0) * (scale[axis] ?? 1) + (shift[k] ?? 0));
    }
  }
  return places;
}

/** Writes the four normalized values of a corner to `out` ({@link MeshData.grain}). */
export function pushGrain(out: number[], grain: PartGrain | null, corner: number): void {
  if (!grain || grain.kind === 'none') {
    out.push(0, 0, 0, 0);
    return;
  }
  for (let k = 0; k < 3; k++) {
    const share = (grain.places[corner * 3 + k] ?? 0) / GRAIN_REACH;
    out.push(Math.round(Math.max(-1, Math.min(1, share)) * 0x7fff));
  }
  out.push(GRAINS.indexOf(grain.kind) * GRAIN_STEP);
}
