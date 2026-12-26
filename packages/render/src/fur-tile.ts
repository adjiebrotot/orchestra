import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';

/** The side of a tile in texels. A power of two, so that each place wraps with a bit mask. */
export const TILE_SIDE = 512;

/**
 * The fur of the strand tile (design 4.5, fine strands): locks of strands that start apart and
 * meet at a tip. The lengths are parts of the side of the tile.
 */
const LOCKS = {
  seed: 11,
  count: 340,
  strands: 18,
  length: [0.22, 0.42],
  /** The width of a lock at its root, and the part of it at the tip. */
  width: 0.1,
  tip: 0.35,
  /** The largest turn of a lock from the strand direction, in radians. */
  turn: 0.2,
  /** Half of the width of a strand. */
  half: 0.0055,
} as const;

/** The skin of the skin tile (design 4.5, fine strands): folds between flat cells. */
const FOLDS = {
  seed: 23,
  /** The number of cells on each side. */
  cells: 22,
  /** The size of the waves that bend the cells, as a part of a cell. */
  wave: 0.34,
  /** The width of a fold as a part of a cell. */
  width: 0.42,
  /** The depth of the fine grain of the skin beside a fold of depth 1. */
  grain: 0.22,
} as const;

/** The largest slope that a tile stores. A slope is the change of the height for each texel. */
const MAX_SLOPE = 0.35;

const MASK = TILE_SIDE - 1;

interface HeightField {
  readonly height: Float32Array;
  /** The brightness of the coat at each texel, from -1 to 1. */
  readonly tone: Float32Array;
}

/** Draws one strand from the root to the tip. A strand hides each lower strand. */
function drawStrand(
  field: HeightField,
  from: readonly [number, number],
  to: readonly [number, number],
  bend: number,
  level: number,
  tone: number,
): void {
  const steps = Math.ceil(Math.abs(to[0] - from[0]) * TILE_SIDE);
  const half = LOCKS.half * TILE_SIDE;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round((from[0] + (to[0] - from[0]) * t) * TILE_SIDE) & MASK;
    const y = (from[1] + (to[1] - from[1]) * t + bend * Math.sin(Math.PI * t)) * TILE_SIDE;
    const reach = half * (1 - 0.75 * t * t);
    for (let row = Math.ceil(y - reach); row <= y + reach; row++) {
      const across = (row - y) / reach;
      // The strand lies on the strands below it: it rises from its root toward its tip.
      const height = level + 0.35 * t + 0.5 * Math.sqrt(1 - across * across);
      const at = (row & MASK) * TILE_SIDE + x;
      if (height > (field.height[at] ?? 0)) {
        field.height[at] = height;
        field.tone[at] = tone + 0.5 * (t - 0.5);
      }
    }
  }
}

function* furFieldSteps(): Steps<HeightField> {
  const random = mulberry32(LOCKS.seed);
  const field = {
    height: new Float32Array(TILE_SIDE * TILE_SIDE),
    tone: new Float32Array(TILE_SIDE * TILE_SIDE).fill(-0.4),
  };
  for (let lock = 0; lock < LOCKS.count; lock++) {
    if (lock % 16 === 0) {
      yield;
    }
    const x = random();
    const y = random();
    const length = LOCKS.length[0] + (LOCKS.length[1] - LOCKS.length[0]) * random();
    const turn = (random() * 2 - 1) * LOCKS.turn;
    const bend = (random() * 2 - 1) * 0.02;
    const level = random();
    const tone = (random() * 2 - 1) * 0.35;
    for (let strand = 0; strand < LOCKS.strands; strand++) {
      const side = (random() * 2 - 1) * LOCKS.width * 0.5;
      const start = x + random() * 0.08;
      const end = x + length * (0.75 + 0.25 * random());
      drawStrand(
        field,
        [start, y + side],
        [end, y + side * LOCKS.tip + (end - x) * turn],
        bend + (random() - 0.5) * 0.008,
        level + 0.3 * random(),
        tone + (random() * 2 - 1) * 0.35,
      );
    }
  }
  return field;
}

function* skinFieldSteps(): Steps<HeightField> {
  const random = mulberry32(FOLDS.seed);
  const { cells } = FOLDS;
  const points = Float32Array.from({ length: cells * cells * 2 }, () => random());
  const field = {
    height: new Float32Array(TILE_SIDE * TILE_SIDE),
    tone: new Float32Array(TILE_SIDE * TILE_SIDE),
  };
  for (let row = 0; row < TILE_SIDE; row++) {
    if (row % 16 === 0) {
      yield;
    }
    for (let column = 0; column < TILE_SIDE; column++) {
      const a = (column / TILE_SIDE) * 2 * Math.PI;
      const b = (row / TILE_SIDE) * 2 * Math.PI;
      const x =
        (column / TILE_SIDE) * cells +
        FOLDS.wave * (Math.sin(7 * b + 2 * a) + Math.sin(13 * a - 5 * b + 1));
      const y =
        (row / TILE_SIDE) * cells +
        FOLDS.wave * (Math.sin(6 * a - 3 * b) + Math.sin(12 * b + 7 * a + 2));
      const cellX = Math.floor(x);
      const cellY = Math.floor(y);
      let near = Infinity;
      let next = Infinity;
      for (let j = cellY - 1; j <= cellY + 1; j++) {
        for (let i = cellX - 1; i <= cellX + 1; i++) {
          const at = (((j + 2 * cells) % cells) * cells + ((i + 2 * cells) % cells)) * 2;
          const distance = Math.hypot(i + (points[at] ?? 0) - x, j + (points[at + 1] ?? 0) - y);
          if (distance < near) {
            next = near;
            near = distance;
          } else if (distance < next) {
            next = distance;
          }
        }
      }
      const t = Math.min(1, (next - near) / FOLDS.width);
      const flat = t * t * (3 - 2 * t);
      const at = row * TILE_SIDE + column;
      field.height[at] = flat * 1.5 * (0.4 + 0.6 * Math.min(1, next)) + random() * FOLDS.grain;
      field.tone[at] = flat * 2 - 1;
    }
  }
  return field;
}

/** Blurs a height field by one texel, so that no step of a strand gives a bright speck. */
function* smoothSteps(height: Float32Array): Steps<Float32Array> {
  const rows = new Float32Array(height.length);
  const out = new Float32Array(height.length);
  for (const [from, to, step] of [
    [height, rows, 1],
    [rows, out, TILE_SIDE],
  ] as const) {
    yield;
    for (let at = 0; at < from.length; at++) {
      const line = step === 1 ? at & ~MASK : at & MASK;
      const place = step === 1 ? at & MASK : at >> Math.log2(TILE_SIDE);
      const before = from[line + ((place - 1) & MASK) * step] ?? 0;
      const after = from[line + ((place + 1) & MASK) * step] ?? 0;
      to[at] = (before + 2 * (from[at] ?? 0) + after) / 4;
    }
  }
  return out;
}

/**
 * Packs a height field into the bytes of a texture: the slopes along x and y in red and green,
 * and the tone with a mean of 0.5 in blue. The mean of the slopes of a tile is 0, so a far tile
 * changes neither the normal nor the color.
 */
function* packSteps({ height: sharp, tone }: HeightField): Steps<Uint8Array<ArrayBuffer>> {
  const height = yield* smoothSteps(sharp);
  const bytes = new Uint8Array(TILE_SIDE * TILE_SIDE * 4);
  const mean = tone.reduce((sum, value) => sum + value, 0) / tone.length;
  const slopeByte = (slope: number): number =>
    Math.round((Math.min(1, Math.max(-1, slope / MAX_SLOPE)) * 0.5 + 0.5) * 255);
  for (let row = 0; row < TILE_SIDE; row++) {
    if (row % 64 === 0) {
      yield;
    }
    const above = ((row - 1) & MASK) * TILE_SIDE;
    const below = ((row + 1) & MASK) * TILE_SIDE;
    const middle = row * TILE_SIDE;
    for (let column = 0; column < TILE_SIDE; column++) {
      const at = middle + column;
      const left = height[middle + ((column - 1) & MASK)] ?? 0;
      const right = height[middle + ((column + 1) & MASK)] ?? 0;
      bytes[at * 4] = slopeByte((left - right) / 2);
      bytes[at * 4 + 1] = slopeByte(
        ((height[above + column] ?? 0) - (height[below + column] ?? 0)) / 2,
      );
      bytes[at * 4 + 2] = Math.round(
        Math.min(1, Math.max(0, 0.5 + ((tone[at] ?? 0) - mean) * 0.4)) * 255,
      );
      bytes[at * 4 + 3] = 255;
    }
  }
  return bytes;
}

/** The coat of a body: fur or feathers, or the bare skin of a thick-skinned animal. */
export type Coat = 'fur' | 'skin';

/**
 * Makes the bytes of the tile of a coat in steps (design 4.5, fine strands). The strands of the
 * fur run along x. The tile repeats with no seam.
 */
export function* coatTileSteps(coat: Coat): Steps<Uint8Array<ArrayBuffer>> {
  return yield* packSteps(yield* coat === 'fur' ? furFieldSteps() : skinFieldSteps());
}
