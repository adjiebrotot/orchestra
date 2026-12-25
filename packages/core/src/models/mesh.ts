import { Quaternion, Vector3 } from 'three';
import { IDENTITY, toVec3 } from './tuples.ts';
import type { Quat, Vec3 } from './tuples.ts';
import { GRAIN_SIZE, grainOf, grainPlaces, pushGrain } from './grain.ts';
import type { PartGrain } from './grain.ts';

/** Linear (r, g, b), each 0 to 1. */
export type Rgb = readonly [number, number, number];

/** The surface finish of a triangle (design 4.5, materials). */
export type Finish =
  | 'matte'
  | 'satin'
  | 'varnish'
  | 'lacquer'
  | 'metal'
  | 'eye'
  | 'polish'
  | 'string'
  | 'felt'
  | 'drumhead';

interface FinishValues {
  /** From 0 to 1. */
  readonly roughness: number;
  /** From 0 to 1. */
  readonly metalness: number;
  /** Environment reflection factor, from 0 to 4 (design 4.5, materials). */
  readonly reflection: number;
  /** Extra reflection factor at a flat view angle, from 1 to 8 (design 4.5, materials). */
  readonly graze: number;
  /** Crease angle in degrees; 0 keeps each face flat (design 4.5, materials). */
  readonly crease: number;
}

/**
 * Design 4.5, materials. The key order sets the indices in {@link MeshData.finishes}. The packed
 * bodies store these indices, so a new finish goes at the end.
 */
export const FINISHES = {
  matte: { roughness: 0.85, metalness: 0, reflection: 1, graze: 1, crease: 0 },
  varnish: { roughness: 0.3, metalness: 0, reflection: 1.8, graze: 1, crease: 60 },
  lacquer: { roughness: 0.16, metalness: 0, reflection: 2.2, graze: 1, crease: 60 },
  metal: { roughness: 0.18, metalness: 0.9, reflection: 4, graze: 1, crease: 60 },
  eye: { roughness: 0.16, metalness: 0, reflection: 2.2, graze: 1, crease: 60 },
  polish: { roughness: 0.08, metalness: 0, reflection: 1.1, graze: 5, crease: 60 },
  string: { roughness: 0.18, metalness: 0.9, reflection: 4, graze: 1, crease: 60 },
  felt: { roughness: 0.9, metalness: 0, reflection: 1, graze: 1, crease: 60 },
  drumhead: { roughness: 0.45, metalness: 0, reflection: 1.5, graze: 1, crease: 60 },
  satin: { roughness: 0.5, metalness: 0, reflection: 1.3, graze: 2.5, crease: 60 },
} as const satisfies Readonly<Record<Finish, FinishValues>>;

export const FINISH_ORDER: readonly Finish[] = Object.keys(FINISHES).filter(
  (key): key is Finish => key in FINISHES,
);

/**
 * Non-indexed triangle geometry so each corner can hold its own normal at a hard edge (design 4.5).
 */
export interface MeshData {
  /** In meters, counterclockwise from outside. */
  readonly positions: Float32Array;
  /** In linear values. */
  readonly colors: Float32Array;
  /** The main bone of each corner, or 0 for a static mesh (design 4.4). */
  readonly bones: Uint8Array;
  /** The second bone of each corner. It equals `bones` for a rigid corner. */
  readonly blendBones: Uint8Array;
  /** Weight of the second bone, from 0 to 0.5. */
  readonly blendWeights: Float32Array;
  /** Per-triangle index into {@link FINISH_ORDER}. */
  readonly finishes: Uint8Array;
  /**
   * The place of each corner in the pattern of its material, and the number of the material
   * (design 4.5, materials): {@link GRAIN_SIZE} normalized values for each corner.
   */
  readonly grain: Int16Array;
}

/** Design 4.4, 4.7. */
export interface CornerSkin {
  readonly bone: number;
  /** Equals `bone` for a rigid corner. */
  readonly blendBone: number;
  /** From 0 to 0.5. */
  readonly blendWeight: number;
}

/** Scale first, then rotation, then translation. */
export interface Transform {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
}

export function transform(
  position: Vec3 = [0, 0, 0],
  rotation: Quat = IDENTITY,
  scaleBy: Vec3 = [1, 1, 1],
): Transform {
  return { position, rotation, scale: scaleBy };
}

const scratchPoint = new Vector3();
const scratchScale = new Vector3();
const scratchRotation = new Quaternion();
const scratchPosition = new Vector3();

export function applyTransform(t: Transform, p: Vec3): Vec3 {
  return toVec3(
    scratchPoint
      .set(...p)
      .multiply(scratchScale.set(...t.scale))
      .applyQuaternion(scratchRotation.set(...t.rotation))
      .add(scratchPosition.set(...t.position)),
  );
}

interface PartOptions {
  /** In linear values. */
  readonly color: Rgb;
  /** Optional per-corner linear RGB (9 numbers for each triangle). */
  readonly colors?: readonly number[];
  readonly bone?: number;
  readonly at?: Transform;
  readonly finish?: Finish;
  /** The pattern of the part, or none to read it from the color. */
  readonly grain?: PartGrain;
}

/** Converts a CSS hex color in sRGB (such as `#a8a090`) to linear r, g, b. */
export function srgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (byte: number): number => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel((value >> 16) & 0xff), channel((value >> 8) & 0xff), channel(value & 0xff)];
}

/** Gives the unnormalized normal of triangle `triangle` (length is twice the area). */
export function triangleNormal(corners: readonly number[], triangle: number): Vec3 {
  const at = (k: number): Vector3 => {
    const i = triangle * 9 + k * 3;
    return new Vector3(corners[i] ?? 0, corners[i + 1] ?? 0, corners[i + 2] ?? 0);
  };
  const a = at(0);
  return toVec3(new Vector3().crossVectors(at(1).sub(a), at(2).sub(a)));
}

/**
 * Splits triangles into those whose normal dot `direction` (unit) is at least `minDot`, and the
 * rest.
 */
export function splitByFacing(
  corners: readonly number[],
  direction: Vec3,
  minDot: number,
): [number[], number[]] {
  const matching: number[] = [];
  const others: number[] = [];
  const unit = new Vector3(...direction);
  for (let t = 0; t < corners.length / 9; t++) {
    const n = new Vector3(...triangleNormal(corners, t));
    const cosine = n.dot(unit) / n.length();
    (cosine >= minDot ? matching : others).push(...corners.slice(t * 9, t * 9 + 9));
  }
  return [matching, others];
}

export class MeshBuilder {
  readonly #positions: number[] = [];
  readonly #colors: number[] = [];
  readonly #bones: number[] = [];
  readonly #blendBones: number[] = [];
  readonly #blendWeights: number[] = [];
  readonly #finishes: number[] = [];
  readonly #grain: number[] = [];

  add(corners: readonly number[], options: PartOptions): void {
    const at = options.at ?? transform();
    const bone = options.bone ?? 0;
    const finish = FINISH_ORDER.indexOf(options.finish ?? 'matte');
    // Flip winding when a mirror scale turns faces inside out.
    const mirrored = at.scale[0] * at.scale[1] * at.scale[2] < 0;
    const order = mirrored ? [0, 2, 1] : [0, 1, 2];
    const kind = grainOf(options.color);
    const grain =
      options.grain ?? (kind === 'none' ? null : { kind, places: grainPlaces(corners, at, kind) });

    for (let t = 0; t < corners.length / 9; t++) {
      for (const k of order) {
        const i = t * 9 + k * 3;
        const p = applyTransform(at, [corners[i] ?? 0, corners[i + 1] ?? 0, corners[i + 2] ?? 0]);
        this.#positions.push(p[0], p[1], p[2]);
        if (options.colors) {
          this.#colors.push(
            options.colors[i] ?? options.color[0],
            options.colors[i + 1] ?? options.color[1],
            options.colors[i + 2] ?? options.color[2],
          );
        } else {
          this.#colors.push(options.color[0], options.color[1], options.color[2]);
        }
        this.#pushSkin({ bone, blendBone: bone, blendWeight: 0 });
        pushGrain(this.#grain, grain, t * 3 + k);
      }
      this.#finishes.push(finish);
    }
  }

  /**
   * Adds triangles with per-corner colors and skins and per-triangle finish indices (design 4.4).
   */
  addFaces(
    positions: ArrayLike<number>,
    colors: ArrayLike<number>,
    finishes: ArrayLike<number>,
    skin: (corner: number) => CornerSkin,
  ): void {
    for (let c = 0; c < positions.length / 3; c++) {
      const t = Math.floor(c / 3);
      this.#positions.push(
        positions[c * 3] ?? 0,
        positions[c * 3 + 1] ?? 0,
        positions[c * 3 + 2] ?? 0,
      );
      this.#colors.push(colors[c * 3] ?? 0, colors[c * 3 + 1] ?? 0, colors[c * 3 + 2] ?? 0);
      this.#pushSkin(skin(c));
      pushGrain(this.#grain, null, c);
      if (c % 3 === 2) {
        this.#finishes.push(finishes[t] ?? 0);
      }
    }
  }

  #pushSkin(skin: CornerSkin): void {
    if (!(skin.blendWeight >= 0 && skin.blendWeight <= 0.5)) {
      throw new Error(`The weight of the second bone (${skin.blendWeight}) is not from 0 to 0.5.`);
    }

    this.#bones.push(skin.bone);
    this.#blendBones.push(skin.blendWeight > 0 ? skin.blendBone : skin.bone);
    this.#blendWeights.push(skin.blendWeight);
  }

  /** Merges a built mesh at `at`, which must have no mirror scale (design 4.4). */
  addMesh(data: MeshData, at: Transform): void {
    for (let v = 0; v < data.bones.length; v++) {
      const i = v * 3;
      const p = applyTransform(at, [
        data.positions[i] ?? 0,
        data.positions[i + 1] ?? 0,
        data.positions[i + 2] ?? 0,
      ]);
      this.#positions.push(p[0], p[1], p[2]);
      this.#colors.push(data.colors[i] ?? 0, data.colors[i + 1] ?? 0, data.colors[i + 2] ?? 0);
      this.#bones.push(data.bones[v] ?? 0);
      this.#blendBones.push(data.blendBones[v] ?? 0);
      this.#blendWeights.push(data.blendWeights[v] ?? 0);
      for (let k = 0; k < GRAIN_SIZE; k++) {
        this.#grain.push(data.grain[v * GRAIN_SIZE + k] ?? 0);
      }
    }
    for (const finish of data.finishes) {
      this.#finishes.push(finish);
    }
  }

  get triangleCount(): number {
    return this.#finishes.length;
  }

  build(): MeshData {
    return {
      positions: new Float32Array(this.#positions),
      colors: new Float32Array(this.#colors),
      bones: new Uint8Array(this.#bones),
      blendBones: new Uint8Array(this.#blendBones),
      blendWeights: new Float32Array(this.#blendWeights),
      finishes: new Uint8Array(this.#finishes),
      grain: new Int16Array(this.#grain),
    };
  }
}
