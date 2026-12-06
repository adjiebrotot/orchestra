import { Matrix4, Quaternion, Vector3 } from 'three';
import { toQuat, toVec3 } from './tuples.ts';
import type { Vec3 } from './tuples.ts';
import { applyTransform, transform } from './mesh.ts';
import type { MeshBuilder, Rgb, Transform } from './mesh.ts';
import { ball } from './primitives.ts';

export interface SurfacePoint {
  readonly point: Vec3;
  /** The unit normal of the surface at the point. */
  readonly normal: Vec3;
}

/** The size of an eye on x, y, and z, in H (design 4.5). */
export const EYE = [0.13, 0.18, 0.06] as const;

const EYE_SEGMENTS = 16;

/** 4 steps showed the corners of an octagon in a close view. */
const EYE_RINGS = 8;

const LIGHT_BALL = [12, 6] as const;

/** In H. */
const EYE_LIGHT = 0.04;

/** In H, above the middle of the eye. */
const EYE_LIGHT_UP = 0.035;

/** In H, for a thin disc flat on a bent eye. */
const EYE_LIGHT_DEPTH = 0.008;

/**
 * In H, to the +x side of the visible middle of the eye so both lights show on the upper left
 * seen from the front. A centered light on side-facing eyes points away on each side.
 */
const EYE_LIGHT_SIDE = 0.02;

/** In H, from the middle of the oval. */
const EYE_LIGHT_ACROSS = 0.04;

/** In linear values. */
export interface EyeColors {
  readonly eye: Rgb;
  readonly eyeLight: Rgb;
}

/**
 * The bend of an eye along its axis as `k0 u + k1 v + k2 u² + k3 u v + k4 v²`, in H, so the rim
 * lies in the fur (design 4.5, `BodyEyes.bends` of `models/body-format.ts`).
 */
export type EyeBend = readonly [u: number, v: number, uu: number, uv: number, vv: number];

function bendAt(bend: EyeBend, u: number, v: number): number {
  return bend[0] * u + bend[1] * v + bend[2] * u * u + bend[3] * u * v + bend[4] * v * v;
}

/** In H, in front of the middle of the oval. */
function frontDepth(u: number, v: number): number {
  const across = u / (0.5 * EYE[0]);
  const share = v / (0.5 * EYE[1]);
  return 0.5 * EYE[2] * Math.sqrt(Math.max(0, 1 - across * across - share * share));
}

/**
 * The share of the inward shift toward the visible middle of a side-facing eye ({@link
 * lightAcross}). The full shift misaligned the bear eyes and no shift misaligned the pig eyes.
 */
const EYE_LIGHT_INNER = 0.5;

const LIGHT_SCAN = 130;

/**
 * Gives the place of the light across an eye, in H, so it stands {@link EYE_LIGHT_SIDE} to the +x
 * side of the visible middle. When either eye would leave {@link EYE_LIGHT_ACROSS}, both move less
 * so the two lights match.
 */
function lightAcross(
  across: Vector3,
  n: Vector3,
  front: (u: number) => number,
  lift: number,
): number {
  // An eye that faces fully to the side has no place for the light to the right of its middle.
  if (Math.abs(across.x) < 0.2) {
    return 0;
  }
  // Scans across the oval because the bent depth can change faster than the place.
  const place = (side: number, mirror: 1 | -1): number => {
    const nx = mirror * n.x;
    const depth = (u: number): number => front(mirror * u);
    const target = -EYE_LIGHT_INNER * nx * depth(0) + side - mirror * lift;
    let best = 0;
    let miss = Infinity;
    for (let step = -LIGHT_SCAN; step <= LIGHT_SCAN; step++) {
      const u = (step / LIGHT_SCAN) * 0.5 * EYE[0];
      const off = Math.abs(u * across.x + nx * depth(u) - target);
      if (off < miss) {
        miss = off;
        best = u;
      }
    }
    return best;
  };
  let side = EYE_LIGHT_SIDE;
  for (
    let step = 0;
    step < 10 && Math.max(Math.abs(place(side, 1)), Math.abs(place(side, -1))) > EYE_LIGHT_ACROSS;
    step++
  ) {
    side *= 0.8;
  }
  return Math.min(EYE_LIGHT_ACROSS, Math.max(-EYE_LIGHT_ACROSS, place(side, 1)));
}

/** Bends the corners of a unit ball of radius 0.5 along its z axis; `bend` is in H. */
function bentBall(corners: readonly number[], bend: (u: number, v: number) => number): number[] {
  const out = [...corners];
  for (let c = 0; c < out.length; c += 3) {
    const u = (out[c] ?? 0) * EYE[0];
    const v = (out[c + 1] ?? 0) * EYE[1];
    out[c + 2] = (out[c + 2] ?? 0) + bend(u, v) / EYE[2];
  }
  return out;
}

interface EyeAxes {
  readonly across: Vector3;
  readonly up: Vector3;
  readonly n: Vector3;
}

export function eyeAxes(normal: Vec3): EyeAxes {
  const n = new Vector3(...normal);
  const up = new Vector3(0, 1, 0).projectOnPlane(n).normalize();
  const across = new Vector3().crossVectors(up, n);
  return { across, up, n };
}

/** In radians. */
const EYE_ROLL_LIMIT = (35 * Math.PI) / 180;

/**
 * The lean of the long axis of an oval in the front view, in radians; positive puts the top on +x.
 */
function frontLean(across: Vector3, up: Vector3): number {
  const a2 = (0.5 * EYE[0]) ** 2;
  const b2 = (0.5 * EYE[1]) ** 2;
  const xx = across.x * across.x * a2 + up.x * up.x * b2;
  const yy = across.y * across.y * a2 + up.y * up.y * b2;
  const xy = across.x * across.y * a2 + up.x * up.y * b2;
  return 0.5 * Math.atan2(2 * xy, yy - xx);
}

/**
 * Finds the turn of an oval in its plane, in radians, that cancels its front lean (up to
 * {@link EYE_ROLL_LIMIT}). Without it, the rhino ovals leaned 22° toward each other, a sad look.
 */
function uprightRoll(axes: EyeAxes, bend: EyeBend): number {
  const across = axes.across.clone().addScaledVector(axes.n, bend[0]);
  const up = axes.up.clone().addScaledVector(axes.n, bend[1]);
  const lean = (roll: number): number => {
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    return frontLean(
      across.clone().multiplyScalar(c).addScaledVector(up, s),
      up.clone().multiplyScalar(c).addScaledVector(across, -s),
    );
  };
  let roll = 0;
  const d = 1e-4;
  for (let step = 0; step < 6; step++) {
    const slope = (lean(roll + d) - lean(roll - d)) / (2 * d);
    if (Math.abs(slope) < 1e-6) {
      break;
    }
    roll = Math.min(EYE_ROLL_LIMIT, Math.max(-EYE_ROLL_LIMIT, roll - lean(roll) / slope));
  }
  return roll;
}

interface OvalFrame extends EyeAxes {
  /** In H. */
  readonly bend: (u: number, v: number) => number;
}

function ovalFrame(normal: Vec3, bend: EyeBend | undefined, upright = true): OvalFrame {
  const axes = eyeAxes(normal);
  const k = bend ?? [0, 0, 0, 0, 0];
  const roll = upright ? uprightRoll(axes, k) : 0;
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return {
    across: axes.across.clone().multiplyScalar(c).addScaledVector(axes.up, s),
    up: axes.up.clone().multiplyScalar(c).addScaledVector(axes.across, -s),
    n: axes.n,
    bend: (u, v) => bendAt(k, u * c - v * s, u * s + v * c),
  };
}

function ovalTransform(point: Vec3, frame: OvalFrame, h: number): Transform {
  const onFace = toQuat(
    new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(frame.across, frame.up, frame.n),
    ),
  );
  return transform(point, onFace, [EYE[0] * h, EYE[1] * h, EYE[2] * h]);
}

export type OvalFaces = readonly [segments: number, rings: number];

interface OvalCorner {
  readonly point: Vec3;
  /** The depth in front of the middle of the eye before the bend, in meters. */
  readonly depth: number;
}

/** Gives the oval corners as {@link addEye} places them; `h` is the head height in meters. */
export function ovalCorners(
  eye: SurfacePoint,
  h: number,
  bend: EyeBend | undefined,
  faces: OvalFaces,
  upright: boolean,
): OvalCorner[] {
  const frame = ovalFrame(eye.normal, bend, upright);
  const at = ovalTransform(eye.point, frame, h);
  const oval = ball(0.5, ...faces);
  const bent = bend ? bentBall(oval, frame.bend) : oval;
  const corners: OvalCorner[] = [];
  for (let c = 0; c < oval.length; c += 3) {
    corners.push({
      point: applyTransform(at, [bent[c] ?? 0, bent[c + 1] ?? 0, bent[c + 2] ?? 0]),
      depth: (oval[c + 2] ?? 0) * EYE[2] * h,
    });
  }
  return corners;
}

/** Adds one bead eye and its highlight on `bone`; `h` is the head height in meters (design 4.5). */
export function addEye(
  builder: MeshBuilder,
  colors: EyeColors,
  eye: SurfacePoint,
  h: number,
  bone: number,
  bend?: EyeBend,
): void {
  const { point, normal } = eye;
  const frame = ovalFrame(normal, bend);
  const { across, n } = frame;
  const oval = ball(0.5, EYE_SEGMENTS, EYE_RINGS);
  builder.add(bend ? bentBall(oval, frame.bend) : oval, {
    color: colors.eye,
    bone,
    at: ovalTransform(point, frame, h),
    finish: 'lacquer',
  });

  if (bend) {
    addBentLight(builder, colors, point, frame, h, bone);
    return;
  }
  const u = lightAcross(across, n, () => 0.5 * EYE[2], 0);
  const light = new Vector3(...point)
    .addScaledVector(n, 0.5 * EYE[2] * h)
    .addScaledVector(across, u * h)
    .add(new Vector3(0, EYE_LIGHT_UP * h, 0));
  builder.add(ball(0.5, ...LIGHT_BALL), {
    color: colors.eyeLight,
    bone,
    at: transform(toVec3(light), undefined, [EYE_LIGHT * h, EYE_LIGHT * h, 0.5 * EYE_LIGHT * h]),
    finish: 'lacquer',
  });
}

function addBentLight(
  builder: MeshBuilder,
  colors: EyeColors,
  point: Vec3,
  frame: OvalFrame,
  h: number,
  bone: number,
): void {
  const { across, up, n } = frame;
  const v = EYE_LIGHT_UP;
  const front = (u: number, at: number): number => frontDepth(u, at) + frame.bend(u, at);
  const u = lightAcross(across, n, (place) => front(place, v), v * up.x);
  const d = 1e-4;
  const slopeU = (front(u + d, v) - front(u - d, v)) / (2 * d);
  const slopeV = (front(u, v + d) - front(u, v - d)) / (2 * d);
  const facing = new Vector3()
    .addScaledVector(across, -slopeU)
    .addScaledVector(up, -slopeV)
    .add(n)
    .normalize();
  const discUp = up.clone().projectOnPlane(facing).normalize();
  const discAcross = new Vector3().crossVectors(discUp, facing);
  const onOval = toQuat(
    new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(discAcross, discUp, facing)),
  );
  const light = new Vector3(...point)
    .addScaledVector(up, v * h)
    .addScaledVector(across, u * h)
    .addScaledVector(n, front(u, v) * h);
  builder.add(ball(0.5, ...LIGHT_BALL), {
    color: colors.eyeLight,
    bone,
    at: transform(toVec3(light), onOval, [EYE_LIGHT * h, EYE_LIGHT * h, EYE_LIGHT_DEPTH * h]),
    finish: 'lacquer',
  });
}
