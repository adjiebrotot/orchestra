import { Matrix4, Quaternion, Vector3 } from 'three';
import { IDENTITY, toQuat, toVec3 } from '../tuples.ts';
import { applyTransform, transform } from '../mesh.ts';
import { grainOf, grainPlaces } from '../grain.ts';
import type { Bounds } from '../bounds.ts';
import type { Quat, Vec3 } from '../tuples.ts';
import type { Finish, Rgb, Transform } from '../mesh.ts';
import { box, cylinder } from '../primitives.ts';
import type {
  HoldAnchor,
  InstrumentBone,
  InstrumentPart,
  InstrumentPiece,
  PieceHold,
} from './types.ts';

/** Reverses triangle winding on a negative determinant so mirrored faces stay outside. */
export function placeCorners(corners: readonly number[], at: Transform): number[] {
  const mirrored = at.scale[0] * at.scale[1] * at.scale[2] < 0;
  const order = mirrored ? [0, 2, 1] : [0, 1, 2];
  const out: number[] = [];
  for (let t = 0; t < corners.length / 9; t++) {
    for (const k of order) {
      const i = t * 9 + k * 3;
      out.push(...applyTransform(at, [corners[i] ?? 0, corners[i + 1] ?? 0, corners[i + 2] ?? 0]));
    }
  }
  return out;
}

function flipCornerTriples(values: readonly number[]): number[] {
  const out: number[] = [];
  for (let t = 0; t < values.length / 9; t++) {
    for (const k of [0, 2, 1]) {
      const i = t * 9 + k * 3;
      out.push(values[i] ?? 0, values[i + 1] ?? 0, values[i + 2] ?? 0);
    }
  }
  return out;
}

function turnYTo(direction: Vector3): Quat {
  return toQuat(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.clone().normalize()),
  );
}

/** Rotation aligning piece `+x` to `along` and piece `+y` near `up`. */
export function pointing(along: Vec3, up: Vec3): Quat {
  const x = new Vector3(...along).normalize();
  const y = new Vector3(...up).projectOnPlane(x).normalize();
  const basis = new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y));
  return toQuat(new Quaternion().setFromRotationMatrix(basis));
}

export function hold(
  anchor: HoldAnchor,
  offsetH: Vec3 = [0, 0, 0],
  rotation = IDENTITY,
  offset: Vec3 = [0, 0, 0],
): PieceHold {
  return { anchor, offsetH, offset, rotation };
}

export interface PartSink {
  add(corners: readonly number[], color: Rgb, at?: Transform, finish?: Finish): void;
  rod(from: Vec3, to: Vec3, radius: number, segments: number, color: Rgb, finish?: Finish): void;
  bar(from: Vec3, to: Vec3, width: number, depth: number, color: Rgb, finish?: Finish): void;
}

export class PieceBuilder implements PartSink {
  readonly #parts: InstrumentPart[] = [];
  readonly #footprint: number[] = [];
  readonly #size: number;
  readonly #spaceSize: number;

  /**
   * `size` scales every placed part; `spaceSize` scales the layout footprint so a smaller
   * instrument can keep its full-size footprint.
   */
  constructor(size = 1, spaceSize = size) {
    this.#size = size;
    this.#spaceSize = spaceSize;
  }

  add(
    corners: readonly number[],
    color: Rgb,
    at: Transform = transform(),
    finish: Finish = 'matte',
    colors?: readonly number[],
  ): void {
    const mirrored = at.scale[0] * at.scale[1] * at.scale[2] < 0;
    this.#parts.push({
      ...this.#part(corners, color, at),
      ...(colors && { colors: mirrored ? flipCornerTriples(colors) : colors }),
      finish,
    });
  }

  /** Places the corners of a part, and gives them the pattern of the material of its color. */
  #part(
    corners: readonly number[],
    color: Rgb,
    at: Transform,
  ): Pick<InstrumentPart, 'corners' | 'color' | 'grain'> {
    const placed = this.#place(corners, at);
    const kind = grainOf(color);
    if (kind === 'none') {
      return { corners: placed, color };
    }
    const mirrored = at.scale[0] * at.scale[1] * at.scale[2] < 0;
    const places = grainPlaces(corners, at, kind, this.#size);
    return {
      corners: placed,
      color,
      grain: { kind, places: mirrored ? flipCornerTriples(places) : places },
    };
  }

  footprint(corners: readonly number[], at: Transform = transform()): void {
    this.#footprint.push(...this.#place(corners, at, this.#spaceSize));
  }

  footprintRod(from: Vec3, to: Vec3, radius: number, segments: number): void {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    this.footprint(
      cylinder(radius, radius, axis.length(), segments),
      transform(from, turnYTo(axis)),
    );
  }

  /** Returns a sink that writes only to the layout footprint, so detail does not move seats. */
  space(): PartSink {
    return {
      add: (...args: Parameters<PartSink['add']>) => {
        const [corners, , at = transform()] = args;
        this.footprint(corners, at);
      },
      rod: (from, to, radius, segments) => {
        this.footprintRod(from, to, radius, segments);
      },
      bar: (from, to, width, depth) => {
        const axis = new Vector3(...to).sub(new Vector3(...from));
        this.footprint(
          box(width, axis.length(), depth),
          transform(toVec3(new Vector3(...from).addScaledVector(axis, 0.5)), turnYTo(axis)),
        );
      },
    };
  }

  key(key: number, corners: readonly number[], color: Rgb, at: Transform): void {
    this.#parts.push({ ...this.#part(corners, color, at), finish: 'matte', key });
  }

  string(index: number, corners: readonly number[], color: Rgb, finish: Finish): void {
    this.#parts.push({ ...this.#part(corners, color, transform()), finish, string: index });
  }

  pedal(index: number, corners: readonly number[], color: Rgb, at: Transform): void {
    this.#parts.push({ ...this.#part(corners, color, at), finish: 'metal', pedal: index });
  }

  #place(corners: readonly number[], at: Transform, s = this.#size): number[] {
    const placed = placeCorners(corners, at);
    return s === 1 ? placed : placed.map((c) => c * s);
  }

  rod(
    from: Vec3,
    to: Vec3,
    radius: number,
    segments: number,
    color: Rgb,
    finish: Finish = 'matte',
  ): void {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    this.add(
      cylinder(radius, radius, axis.length(), segments),
      color,
      transform(from, turnYTo(axis)),
      finish,
    );
  }

  taper(
    from: Vec3,
    to: Vec3,
    fromRadius: number,
    toRadius: number,
    segments: number,
    color: Rgb,
  ): void {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    this.add(
      cylinder(fromRadius, toRadius, axis.length(), segments),
      color,
      transform(from, turnYTo(axis)),
    );
  }

  /** Keeps its x axis when the segment lies in the y-z plane. */
  bar(
    from: Vec3,
    to: Vec3,
    width: number,
    depth: number,
    color: Rgb,
    finish: Finish = 'matte',
  ): void {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    this.add(
      box(width, axis.length(), depth),
      color,
      transform(toVec3(new Vector3(...from).addScaledVector(axis, 0.5)), turnYTo(axis)),
      finish,
    );
  }

  build(bone: InstrumentBone, pieceHold: PieceHold): InstrumentPiece {
    const piece: InstrumentPiece = { bone, parts: [...this.#parts], hold: pieceHold };
    if (this.#footprint.length > 0) {
      return { ...piece, footprint: [...this.#footprint] };
    }
    return piece;
  }
}

export function pieceBounds(piece: InstrumentPiece): Bounds {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const part of piece.parts) {
    for (let i = 0; i < part.corners.length; i++) {
      const c = part.corners[i] ?? 0;
      const axis = i % 3;
      min[axis] = Math.min(min[axis] ?? Infinity, c);
      max[axis] = Math.max(max[axis] ?? -Infinity, c);
    }
  }
  return {
    min: [min[0] ?? 0, min[1] ?? 0, min[2] ?? 0],
    max: [max[0] ?? 0, max[1] ?? 0, max[2] ?? 0],
  };
}

/** In meters. */
export function pieceSize(piece: InstrumentPiece): Vec3 {
  const { min, max } = pieceBounds(piece);
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

export function triangleCount(pieces: readonly InstrumentPiece[]): number {
  let count = 0;
  for (const piece of pieces) {
    for (const part of piece.parts) {
      count += part.corners.length / 9;
    }
  }
  return count;
}
