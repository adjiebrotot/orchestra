import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Data3DTexture,
  DepthTexture,
  FrontSide,
  Group,
  LinearFilter,
  Mesh,
  Points,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three';
import type { Camera, IUniform, Material, Object3D, PerspectiveCamera, Scene } from 'three';

import { LAMP_RIG, lampBeam } from '@pawchestra/core/models/beam.ts';
import type { LampBeam, LampSet } from '@pawchestra/core/models/beam.ts';
import { plankHash } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { cropTarget } from './letterbox.ts';
import type { UvRect } from './letterbox.ts';
import type { StagePair } from './light-pool.ts';
import { setUniform } from './programs.ts';
import { TIER_SETTINGS } from './quality.ts';
import type { QualityTier } from './quality.ts';

/**
 * The look of the visible beams (design 4.5, light and render). A beam is the cone of a lamp of
 * `models/beam.ts`. Its shader adds the light that the haze in the cone scatters to the camera:
 * the length of the view ray in the cone, times a density that is highest on the axis and falls to
 * 0 at the outline, with a slow noise and dust motes. The density along the axis is brightest at
 * the lamp, or it grows from the lamp ({@link BeamGrowth}). A real beam shows only in haze or dust,
 * which scatter its light to the eye (`docs/reference/hall-reference.md`).
 */
export const BEAM_LOOK = {
  /** The color of the scattered light, in sRGB. */
  color: '#ffcf9e',
  /**
   * The scattered light of a view ray of one stage side through the axis at the distance
   * {@link BEAM_LOOK}.source from the lamp, in linear values. The density scales with 1 / S, so
   * that each stage size shows the same beam. The exposure of `STAGE_TONE` dims the beam too.
   */
  strength: 18,
  /**
   * The part of the radius where the density starts to fall to the outline. A real beam is
   * brightest near its axis and has a soft edge, because the light of a spotlight falls from the
   * middle of its field.
   */
  core: 0.2,
  /**
   * The distance from the lamp where the density along the axis falls to half, as a part of the
   * length of the beam, for a venue with no growth ({@link BeamGrowth}). The light of a lamp falls
   * with the square of the distance, so a view ray near the lamp sees a narrow, bright part of the
   * beam, and the beam is brightest at its source.
   */
  source: 0.3,
  /**
   * The haze of a beam from a lamp in a slot of the ceiling (the hall): faint where the beam
   * leaves the slot, and full lower down, as the soft shafts of `docs/reference/hall-reference.md`.
   */
  ceiling: {
    /**
     * The half angle of the haze cone, as a part of the half angle of the lamp. The light of the
     * lamp falls to 10% at its field angle, so the eye sees a shaft only in the stronger middle,
     * and the haze stops inside the cone of the light. Thus two neighbor shafts keep a dark gap.
     */
    width: 0.5,
    /**
     * The color of the scattered light, in sRGB: a deep amber, with more color than
     * {@link BEAM_LOOK}.color. The haze adds this light to the view. A pale color added to a dark
     * red wall gives a gray beige, and the tone map turns a pale beam gray, so a deep amber keeps
     * the beam warm.
     */
    color: '#ff8c3a',
    /** The part of the length of the beam over which the density grows from `start` to 1. */
    rise: 0.75,
    /** The density at the lens, as a part of the full density. */
    start: 0.05,
    /**
     * The full density, as a part of the density at the lamp of a beam with no growth. The beams
     * of a lamp in the ceiling are long, and a camera behind the lamps looks along them, so the
     * density is a small part of the density of a short beam. A narrow haze cone (`width`) gives a
     * view ray a short path, so the value is higher than for a full cone.
     */
    plateau: 0.05,
    /**
     * The most light that one view ray gets from a shaft, in linear values. A camera that looks
     * along a shaft meets a long path of haze, and the sum of the light would lay a veil over the
     * wall behind it. The light of a long path rises toward this value by an exponential, and the
     * light of a short path stays as it is.
     */
    cap: 0.05,
    /** The part of the radius where the density starts to fall to the outline. */
    core: 0.6,
    /** The change of the density by the noise, from 0 to 1. */
    noise: 0.2,
  },
  /**
   * The length of the fade of the haze in front of a surface, in stage sides. A sample of the haze
   * at the gap `g` in front of the surface behind it counts `smoothstep(0, soft × S, g)`. Thus the
   * beam fades out softly where it meets the stage.
   */
  soft: 0.08,
  /**
   * The items on the stage: the players, the instruments, the stands, the chairs, and the risers.
   * The haze in front of an item does not show, so the beam veils no player. An item is a surface
   * inside the stage square, with a fade over `margin` meters at each edge, and higher than the
   * stage top: a fade from `low` to `high` meters, and a fade out from `top` to `topFade` meters.
   * The highest head of the demos, with the ears, is 2.54 m.
   */
  items: { low: 0.03, high: 0.2, top: 3, topFade: 4, margin: 0.3 },
  /**
   * The height above the stage top, in meters, over which the haze fades in from 0, for a venue
   * that asks for it ({@link BeamPalette}.floorFade). Many beams cross low over the stage, and a
   * view ray that runs along the floor through them gives a milky veil over the players. With the
   * fade, the beams show in the air above the heads and the stage floor shows clear.
   */
  floorFade: 3.2,
  /** The change of the density by the noise, from 0 to 1. */
  noise: 0.4,
  /** The size of one cell of the noise, in meters. */
  noiseScale: 2.4,
  /** The speed of the drift of the noise, in meters each second. */
  drift: 0.18,
  /** The size of a dust mote, in meters. */
  moteSize: 0.03,
  /** The light of a dust mote at the axis, in linear values. */
  moteStrength: 1.0,
} as const;

/**
 * Gives the unit vectors at right angles to an axis and to each other, for the circles of a cone.
 *
 * @param axis The unit axis.
 * @returns The two vectors.
 */
export function coneSides(axis: Vec3): [Vec3, Vec3] {
  const up: Vec3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const a = new Vector3(...axis);
  const first = new Vector3(...up).cross(a).normalize();
  const second = a.clone().cross(first);
  return [first.toArray(), second.toArray()];
}

/** How far the haze cone goes below the foot on the stage top, in meters. */
const HAZE_BELOW = 0.4;

/** The haze cone of a beam: the tip of the cone, and the distance of the lens and of the end. */
interface HazeCone {
  /** The tip of the cone, behind the lens, in meters. */
  readonly tip: Vec3;
  /** The distance from the tip to the lens, in meters. */
  readonly near: number;
  /** The distance from the tip to the end of the cone, in meters. */
  readonly far: number;
}

/**
 * Gives the haze cone of a beam: the cone of the lamp with its tip behind the lens, so that the
 * radius at a distance `s` from the tip is `tan(halfAngle) × s` (design 4.5). The beam starts at
 * the lens and ends a little below its foot on the stage top, so that the stage top cuts it.
 *
 * @param beam The cone of the lamp.
 * @returns The haze cone.
 */
export function hazeCone(beam: LampBeam): HazeCone {
  const near = beam.lens / Math.tan(beam.halfAngle);
  const tip: Vec3 = [
    beam.apex[0] - beam.axis[0] * near,
    beam.apex[1] - beam.axis[1] * near,
    beam.apex[2] - beam.axis[2] * near,
  ];
  return { tip, near, far: near + beam.length + HAZE_BELOW };
}

/**
 * Tells if a point is inside the haze cone of a beam (see {@link hazeCone}).
 *
 * @param beam The cone of the lamp.
 * @param point The point, in the stage axes.
 * @returns True inside the haze cone, from the lens down to the stage top.
 */
export function insideHaze(beam: LampBeam, point: Vec3): boolean {
  if (point[1] < 0) {
    return false;
  }
  const { tip, near, far } = hazeCone(beam);
  const w = new Vector3(point[0] - tip[0], point[1] - tip[1], point[2] - tip[2]);
  const axis = new Vector3(...beam.axis);
  const along = w.dot(axis);
  if (along < near || along > far) {
    return false;
  }
  return w.addScaledVector(axis, -along).length() < along * Math.tan(beam.halfAngle);
}

/** The size of the tiling noise texture of the beam, in texels on each side. */
export const NOISE_SIZE = 32;

/**
 * Makes a tiling value noise in a cube of texels: the noise of each texel is a smooth blend of
 * random values on a coarse grid of 8 cells on each side, and the grid wraps at the edges.
 *
 * @param size The texels on each side.
 * @returns The noise, from 0 to 255, x first, then y, then z.
 */
export function tilingNoise(size: number): Uint8Array {
  const cells = 8;
  const lattice = (x: number, y: number, z: number): number =>
    plankHash(
      ((x % cells) + cells) % cells,
      (((y % cells) + cells) % cells) * cells + (((z % cells) + cells) % cells),
    );
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  const data = new Uint8Array(size * size * size);
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const px = (x / size) * cells;
        const py = (y / size) * cells;
        const pz = (z / size) * cells;
        const ix = Math.floor(px);
        const iy = Math.floor(py);
        const iz = Math.floor(pz);
        const fx = smooth(px - ix);
        const fy = smooth(py - iy);
        const fz = smooth(pz - iz);
        let value = 0;
        for (let corner = 0; corner < 8; corner++) {
          const dx = corner & 1;
          const dy = (corner >> 1) & 1;
          const dz = (corner >> 2) & 1;
          const weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
          value += weight * lattice(ix + dx, iy + dy, iz + dz);
        }
        data[x + size * (y + size * z)] = Math.round(value * 255);
      }
    }
  }
  return data;
}

/**
 * The GLSL of the fades of the haze (design 4.5), for the haze and for the motes:
 *
 * - `depthFade()`: 0 at a surface, and a smoothstep to 1 at the gap {@link BEAM_LOOK}.soft × S in
 *   front of it.
 * - `surfaceFade()`: 0 in front of an item on the stage ({@link BEAM_LOOK}.items), and 1 in front
 *   of the stage top, the hall, and the air.
 * - `sceneDistance()`: the distance from the camera to the scene behind a fragment.
 */
const FADES = /* glsl */ `
#include <packing>
uniform float uSoft;
uniform float uFloorFade;
uniform vec4 uItems;
uniform vec2 uStageEdge;
uniform sampler2D uDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;

float depthFade(float gap) {
  return smoothstep(0.0, uSoft, gap);
}

float surfaceFade(vec3 p) {
  float edge = max(abs(p.x), abs(p.z)) - uStageEdge.x;
  float onStage = 1.0 - smoothstep(-uStageEdge.y, uStageEdge.y, edge);
  float item = smoothstep(uItems.x, uItems.y, p.y) * (1.0 - smoothstep(uItems.z, uItems.w, p.y));
  return 1.0 - onStage * item;
}

// The distance from the camera to the scene behind this fragment, along the view ray. viewZ is
// the view depth of the point on the ray at the distance hit.
float sceneDistance(float hit, float viewZ) {
  float depth = texture(uDepth, gl_FragCoord.xy / uResolution).x;
  return hit * perspectiveDepthToViewZ(depth, uNear, uFar) / viewZ;
}
`;

/**
 * The uniforms of the cone of a beam, in the shaders of the haze and of the motes: the tip of the
 * cone behind the lens, its unit axis, two unit vectors at right angles to the axis, the tangent of
 * the half angle, the distances of the lens and of the end from the tip, and the distance from the
 * lens where the density falls to half.
 */
const CONE_UNIFORMS = /* glsl */ `
uniform vec3 uTip;
uniform vec3 uAxis;
uniform vec3 uSide1;
uniform vec3 uSide2;
uniform float uTan;
uniform vec2 uSpan;
uniform float uSource;
uniform vec3 uGrow;

// The density along the axis at the distance s from the tip. With no growth, it is highest at the
// lens and falls with the square of the distance. With growth (the distance of full density, the
// density at the lens, and the full density), it rises from the lens by a smoothstep.
float axialDensity(float s) {
  float d = max(s - uSpan.x, 0.0);
  if (uGrow.x > 0.0) {
    return uGrow.z * mix(uGrow.y, 1.0, smoothstep(0.0, uGrow.x, d));
  }
  float e = d / uSource;
  return 1.0 / (1.0 + e * e);
}
`;

// The cone of the beam in the vertex shader: the position holds the cosine and the sine of the
// turn, scaled by 0 at the middle of the end cap, and the part of the length from 0 to 1.
const BEAM_VERTEX = /* glsl */ `
${CONE_UNIFORMS}
varying vec3 vWorld;
varying float vViewZ;
void main() {
  float s = mix(uSpan.x, uSpan.y, position.z);
  vec3 world = uTip + uAxis * s + (uSide1 * position.x + uSide2 * position.y) * (uTan * s);
  vWorld = world;
  vec4 view = viewMatrix * vec4(world, 1.0);
  vViewZ = view.z;
  gl_Position = projectionMatrix * view;
}
`;

const BEAM_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
uniform float uInside;
uniform float uCap;
uniform float uCore;
uniform float uNoise;
uniform float uNoiseScale;
uniform vec3 uDrift;
uniform sampler3D uNoiseTexture;
${CONE_UNIFORMS}
varying vec3 vWorld;
varying float vViewZ;
${FADES}

// The density of the haze at a point, with the noise: highest on the axis and near the lamp, and 0
// at the outline of the cone. The light of the lamp falls with the square of the distance.
float density(vec3 p) {
  vec3 w = p - uTip;
  float s = dot(w, uAxis);
  float rho = length(w - uAxis * s);
  float radial = 1.0 - smoothstep(uCore, 1.0, rho / max(uTan * s, 1e-3));
  float axial = axialDensity(s);
  vec3 q = p / uNoiseScale + uDrift;
  float n = texture(uNoiseTexture, q).r * 0.65 + texture(uNoiseTexture, q * 2.3 + 0.37).r * 0.35;
  float veil = uFloorFade > 0.0 ? smoothstep(0.0, uFloorFade, p.y) : 1.0;
  return radial * axial * veil * (1.0 - uNoise + uNoise * 2.0 * n);
}

// The cone of the beam is closed: the lens, the side, and the end. A ray that comes from outside
// meets it at the entry (the fragment) and at one exit. This returns the exit, or 1e6.
float coneExit(vec3 origin, vec3 dir, float after) {
  vec3 w = origin - uTip;
  float dA = dot(dir, uAxis);
  float wA = dot(w, uAxis);
  float k2 = 1.0 + uTan * uTan;
  float leave = 1e6;
  // The side: the points where the distance from the axis equals tan × the distance along it.
  float a = 1.0 - k2 * dA * dA;
  float b = 2.0 * (dot(dir, w) - k2 * dA * wA);
  float c = dot(w, w) - k2 * wA * wA;
  float disc = b * b - 4.0 * a * c;
  if (disc > 0.0 && abs(a) > 1e-6) {
    float root = sqrt(disc);
    for (int i = 0; i < 2; i++) {
      float t = (-b + (i == 0 ? -root : root)) / (2.0 * a);
      float s = wA + t * dA;
      if (t > after + 1e-3 && s >= uSpan.x - 1e-3 && s <= uSpan.y + 1e-3) {
        leave = min(leave, t);
      }
    }
  }
  // The lens and the end.
  if (abs(dA) > 1e-5) {
    for (int i = 0; i < 2; i++) {
      float plane = i == 0 ? uSpan.x : uSpan.y;
      float t = (plane - wA) / dA;
      vec3 p = w + dir * t;
      float rho = length(p - uAxis * dot(p, uAxis));
      if (t > after + 1e-3 && rho <= uTan * plane + 1e-3) {
        leave = min(leave, t);
      }
    }
  }
  return leave;
}

void main() {
  // A camera outside the haze cone draws the front faces, and a camera inside the back faces.
  bool front = gl_FrontFacing;
  if (front == (uInside > 0.5)) {
    discard;
  }
  vec3 origin = cameraPosition;
  vec3 toFragment = vWorld - origin;
  float hit = length(toFragment);
  vec3 dir = toFragment / hit;
  float near = front ? hit : 0.0;
  float far = hit;
  if (front) {
    far = coneExit(origin, dir, near);
  }
  // The stage top closes the haze cone.
  if (dir.y < -1e-4) {
    far = min(far, max(-origin.y / dir.y, near));
  }
  // The ray also ends on the scene: a player, a stand, or a riser.
  float scene = sceneDistance(hit, vViewZ);
  far = min(far, scene);
  float span = far - near;
  if (span <= 0.0) {
    discard;
  }
  float sum = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float t = near + span * (float(i) + 0.5) / float(SAMPLES);
    sum += density(origin + dir * t) * depthFade(scene - t);
  }
  float light = uStrength * sum * span / float(SAMPLES) * surfaceFade(origin + dir * scene);
  // A view ray along a long path of haze gets no more than the cap, so that no veil lies over a
  // wall behind the shaft.
  if (uCap > 0.0) {
    light = uCap * (1.0 - exp(-light / uCap));
  }
  gl_FragColor = vec4(uColor * light, 1.0);
  #include <colorspace_fragment>
}
`;

const MOTE_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float uTime;
uniform float uSize;
uniform float uPixels;
uniform float uCore;
${CONE_UNIFORMS}
varying float vLight;
varying vec3 vWorld;
varying float vViewZ;
void main() {
  // Each mote rises and falls slowly on its own path through the haze cone, and its place wraps.
  float along = fract(seed.z + 0.012 * uTime * (seed.w - 0.5));
  float s = mix(uSpan.x, uSpan.y - 0.4, 0.02 + 0.96 * along);
  float radius = uTan * s;
  float angle = seed.x * 6.2832 + 0.05 * uTime * (seed.w - 0.4);
  float r = sqrt(seed.y) * radius * 0.9;
  vec3 p = uTip + uAxis * s + (uSide1 * cos(angle) + uSide2 * sin(angle)) * r;
  p += 0.15 * vec3(sin(uTime * 0.31 + seed.w * 40.0), sin(uTime * 0.23 + seed.x * 30.0), cos(uTime * 0.27 + seed.y * 20.0));
  vec4 view = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = clamp(uSize * projectionMatrix[1][1] * uPixels * 0.5 / -view.z, 1.0, 6.0);
  float radial = 1.0 - smoothstep(uCore, 1.0, r / max(radius, 1e-3));
  float twinkle = 0.75 + 0.25 * sin(uTime * (0.8 + seed.w * 1.6) + seed.x * 50.0);
  // A mote smaller than one pixel spreads its light over the pixel.
  float size = uSize * projectionMatrix[1][1] * uPixels * 0.5 / -view.z;
  // The motes near the lamp are brighter, as the haze.
  float axial = axialDensity(s);
  vLight = radial * twinkle * min(1.0, size * size) * axial;
  vWorld = p;
  vViewZ = view.z;
}
`;

const MOTE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying float vLight;
varying vec3 vWorld;
varying float vViewZ;
${FADES}
void main() {
  float d = length(gl_PointCoord - 0.5);
  float alpha = 1.0 - smoothstep(0.0, 0.5, d);
  // A mote fades in front of a surface and in front of an item, as the haze does.
  float distance = length(vWorld - cameraPosition);
  float scene = sceneDistance(distance, vViewZ);
  float surface = surfaceFade(cameraPosition + (vWorld - cameraPosition) * (scene / distance));
  float light = uStrength * vLight * alpha * depthFade(scene - distance) * surface;
  gl_FragColor = vec4(uColor * light, 1.0);
  #include <colorspace_fragment>
}
`;

/** How the haze of a beam grows from its lamp (design 4.5): the values of {@link BEAM_LOOK}.ceiling. */
export interface BeamGrowth {
  /** The half angle of the haze cone, as a part of the half angle of the lamp. */
  readonly width: number;
  /** The most light that one view ray gets from the haze, in linear values. */
  readonly cap: number;
  /** The part of the length of the beam over which the density grows from `start` to 1. */
  readonly rise: number;
  /** The density at the lens, as a part of the full density. */
  readonly start: number;
  /** The full density, as a part of the density at the lamp of a beam with no growth. */
  readonly plateau: number;
  /** The part of the radius where the density starts to fall to the outline. */
  readonly core: number;
  /** The change of the density by the noise, from 0 to 1. */
  readonly noise: number;
}

/** The color and relative strength of the visible overhead beam of a venue (design 4.5). */
export interface BeamPalette {
  /** The sRGB color of the scattered haze and dust motes. */
  readonly color: string;
  /** The factor on {@link BEAM_LOOK}.strength, from 0 to 1 or above. */
  readonly strengthScale: number;
  /** The height of the fade of the haze over the stage, in meters, or 0 for no fade. */
  readonly floorFade: number;
  /** The growth of the haze from the lamp, or `null` for the haze that is brightest at the lamp. */
  readonly growth: BeamGrowth | null;
}

/** The number of faces around a haze cone. */
const CONE_SEGMENTS = 40;

/**
 * Makes the geometry of a haze cone: a side from the lens to the end, and a cap at the end. The
 * position of a vertex holds the cosine and the sine of its turn around the axis, and its part of
 * the length from 0 to 1. The vertex shader gives each vertex its place from the uniforms of the
 * beam, so one geometry serves each beam, and it never changes.
 *
 * @returns The geometry, with no bounds: the mesh is never culled.
 */
function coneGeometry(): BufferGeometry {
  const count = CONE_SEGMENTS;
  const positions = new Float32Array((count * 2 + 1) * 3);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    positions.set([x, y, 0], i * 3);
    positions.set([x, y, 1], (count + i) * 3);
  }
  // The middle of the end cap.
  positions.set([0, 0, 1], count * 2 * 3);
  const index: number[] = [];
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    // The side, with the front faces outside.
    index.push(i, count + next, count + i, i, next, count + next);
    // The end cap, with the front face outside.
    index.push(count + i, count + next, count * 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}

/** The uniforms of the cone, the fades, and the depth that the beam and the motes share. */
function coneUniforms(stageSide: number, color: string = BEAM_LOOK.color) {
  const { low, high, top, topFade, margin } = BEAM_LOOK.items;
  return {
    uColor: { value: new Color(color) },
    uCore: { value: BEAM_LOOK.core },
    uSoft: { value: BEAM_LOOK.soft * stageSide },
    uFloorFade: { value: 0 },
    uItems: { value: new Vector4(low, high, top, topFade) },
    uStageEdge: { value: new Vector2(stageSide / 2, margin) },
    uDepth: { value: null },
    uResolution: { value: new Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 100 },
    uTip: { value: new Vector3() },
    uAxis: { value: new Vector3(0, -1, 0) },
    uSide1: { value: new Vector3(1, 0, 0) },
    uSide2: { value: new Vector3(0, 0, 1) },
    uTan: { value: Math.tan(LAMP_RIG.halfAngle) },
    uSpan: { value: new Vector2(1, 10) },
    uSource: { value: 1 },
    uGrow: { value: new Vector3() },
    uCap: { value: 0 },
  };
}

/**
 * The texels of the noise texture ({@link tilingNoise}), made at the first haze. The noise does not
 * change, so each layout build uses the same texels.
 */
let noiseData: Uint8Array | null = null;

/**
 * Creates the noise texture of the beam (see {@link tilingNoise}).
 *
 * @returns The texture, with a linear filter and repeat on each axis.
 */
function noiseTexture(): Data3DTexture {
  noiseData ??= tilingNoise(NOISE_SIZE);
  const texture = new Data3DTexture(noiseData, NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
  texture.format = RedFormat;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Creates the dust motes of a beam: points that drift slowly through its haze cone (design 4.5).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param count The number of motes.
 * @param color The sRGB color of the motes.
 * @returns The points.
 */
function createMotes(stageSide: number, count: number, color: string): Points {
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) {
    seeds[i] = plankHash(i, 9173);
  }
  const geometry = new BufferGeometry();
  // The vertex shader places each mote from its seed, so the positions are only a placeholder.
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('seed', new BufferAttribute(seeds, 4));
  const material = new ShaderMaterial({
    vertexShader: MOTE_VERTEX,
    fragmentShader: MOTE_FRAGMENT,
    uniforms: {
      ...coneUniforms(stageSide, color),
      uTime: { value: 0 },
      uSize: { value: BEAM_LOOK.moteSize },
      uPixels: { value: 900 },
      uStrength: { value: BEAM_LOOK.moteStrength },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const motes = new Points(geometry, material);
  motes.frustumCulled = false;
  motes.name = 'motes';
  return motes;
}

/**
 * Creates the visible beams (design 4.5): one haze of {@link createHaze} for each lamp of
 * {@link LAMP_RIG}, in the order of the lamps.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tier The quality tier. It sets the noise samples and the number of motes
 *   ({@link setBeamTier}).
 * @param palette The color and strength scale of the venue.
 * @returns A group with a group of the cone and the motes for each lamp. With no lamp, the group is
 *   empty, and the depth pass of the frame still gives the room haze its depth.
 */
export function createBeam(stageSide: number, tier: QualityTier, palette?: BeamPalette): Group {
  const color = palette?.color ?? BEAM_LOOK.color;
  const group = new Group();
  const noise = noiseTexture();
  for (let i = 0; i < LAMP_RIG.count; i++) {
    group.add(createHaze(stageSide, tier, color, noise));
  }
  return group;
}

/**
 * Creates the haze of one beam: the cone of the lamp with the haze shader, and the dust motes of
 * the tier.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tier The quality tier.
 * @param color The sRGB color of the haze and motes.
 * @param noise The noise texture, which all beams share.
 * @returns A group with the cone and the motes.
 */
function createHaze(
  stageSide: number,
  tier: QualityTier,
  color: string,
  noise: Data3DTexture,
): Group {
  const geometry = coneGeometry();
  const uniforms = {
    ...coneUniforms(stageSide, color),
    uStrength: { value: BEAM_LOOK.strength / stageSide },
    uInside: { value: 0 },
    uNoise: { value: BEAM_LOOK.noise },
    uNoiseScale: { value: BEAM_LOOK.noiseScale },
    uDrift: { value: new Vector3() },
    uNoiseTexture: { value: noise },
  };
  // The cone shows both sides. three.js draws a transparent material with both sides in two
  // draws, the back faces first, and changes the side of the material for each draw, so it looked
  // up the program of the material two times in each frame. One material for each side, with one
  // group each over all faces, gives the same two draws in the same order. The two materials
  // share the uniforms.
  const sides = [BackSide, FrontSide].map(
    (side) =>
      new ShaderMaterial({
        vertexShader: BEAM_VERTEX,
        fragmentShader: BEAM_FRAGMENT,
        uniforms,
        defines: { SAMPLES: TIER_SETTINGS[tier].beamSamples },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side,
      }),
  );
  const count = geometry.index?.count ?? geometry.getAttribute('position').count;
  for (const i of sides.keys()) {
    geometry.addGroup(0, count, i);
  }
  const cone = new Mesh(geometry, sides);
  cone.name = 'beam';
  cone.renderOrder = 1;
  cone.frustumCulled = false;
  // The motes of the highest tier. A lower tier draws only a part of them.
  const most = Math.max(...Object.values(TIER_SETTINGS).map((settings) => settings.motes));
  const group = new Group().add(
    cone,
    createMotes(stageSide, Math.ceil(most / LAMP_RIG.count), color),
  );
  setHazeTier(group, tier);
  return group;
}

/**
 * Sets the beams for a new quality tier (design 2.6): the samples of the haze along each view ray
 * and the number of dust motes. A tier with no motes hides them.
 *
 * @param beam The group of {@link createBeam}.
 * @param tier The quality tier.
 */
export function setBeamTier(beam: Group, tier: QualityTier): void {
  for (const haze of beam.children) {
    setHazeTier(haze, tier);
  }
}

/**
 * Sets the haze of one beam for a new quality tier ({@link setBeamTier}). The motes of the tier are
 * shared out among the beams.
 *
 * @param haze The group of {@link createHaze}.
 * @param tier The quality tier.
 */
function setHazeTier(haze: Object3D, tier: QualityTier): void {
  const settings = TIER_SETTINGS[tier];
  const motes = Math.ceil(settings.motes / LAMP_RIG.count);
  for (const child of haze.children) {
    if (child instanceof Mesh) {
      for (const material of shaderMaterials(child)) {
        if (material.defines['SAMPLES'] !== settings.beamSamples) {
          material.defines['SAMPLES'] = settings.beamSamples;
          material.needsUpdate = true;
        }
      }
    } else if (child instanceof Points) {
      child.geometry.setDrawRange(0, motes);
      child.visible = motes > 0;
    }
  }
}

/** The draw of a depth pass with a depth material for each mesh (`VariantMaterials`). */
export interface DepthDraw {
  /**
   * Draws with the depth materials in place of the materials of the meshes.
   *
   * @param draw Renders the scene.
   */
  renderDepth(draw: () => void): void;
}

/** The parts of the renderer that the depth pass of the beam uses. A `WebGLRenderer` has them. */
export interface DepthRenderer {
  getRenderTarget(): WebGLRenderTarget | null;
  setRenderTarget(target: WebGLRenderTarget | null): void;
  render(scene: Object3D, camera: Camera): void;
}

/**
 * The depth of the scene with no light effects and no hall, at the size of the drawing buffer
 * (design 4.5). The haze and the motes read it: a view ray ends on the scene, the haze fades in
 * front of a surface, and an item on the stage gets no haze. It renders before the scene, because
 * the scene target cannot give its depth to its own pass. A depth at half size gave a jagged edge
 * of haze around each player.
 */
export class BeamDepth {
  readonly #target: WebGLRenderTarget;
  readonly #texture: DepthTexture;

  /** The flag `visible` of each hidden object of a render, written before each read. */
  readonly #visible: boolean[] = [];

  #width = 1;
  #height = 1;

  constructor() {
    this.#texture = new DepthTexture(1, 1, UnsignedIntType);
    this.#target = new WebGLRenderTarget(1, 1, { type: UnsignedByteType });
    this.#target.depthTexture = this.#texture;
  }

  /** The depth texture of the last {@link BeamDepth.render}. */
  get texture(): DepthTexture {
    return this.#texture;
  }

  /** The width and the height of the drawing buffer, in pixels. */
  get size(): readonly [number, number] {
    return [this.#width, this.#height];
  }

  /**
   * Sets the size of the drawing buffer.
   *
   * @param width The width of the drawing buffer, in pixels.
   * @param height The height of the drawing buffer, in pixels.
   */
  setSize(width: number, height: number): void {
    if (width === this.#width && height === this.#height) {
      return;
    }
    this.#width = width;
    this.#height = height;
    this.#target.setSize(width, height);
  }

  /**
   * Limits the depth pass to the part of the canvas that shows the scene: the letterbox of
   * Cinematic mode (design 2.5).
   *
   * @param rect The part, or `null` for the full canvas.
   */
  crop(rect: UvRect | null): void {
    cropTarget(this.#target, rect);
  }

  /**
   * Renders the depth of a scene with some objects hidden: the light effects, which write no
   * depth, and the hall. The haze in front of the hall shows in full, so the hall needs no depth.
   * The pass also renders the shadow map of the frame, and the scene pass keeps it
   * (`StageScene.render()`). No hidden object casts a shadow, so the shadow map does not change.
   *
   * Each bone texture uploads one time in a frame: the stage computes the bone matrices before
   * this pass and keeps them for each render of the frame (`holdSkeletons()` of
   * `scene/player.ts`). A second upload of a texture that the GPU uses split the shadow pass into
   * small passes with a copy before each one, 0.3 ms of GPU time on the development Mac.
   *
   * @param renderer The renderer.
   * @param scene The scene.
   * @param camera The camera.
   * @param hidden The objects to hide.
   * @param depth Draws with a depth material that writes no color in place of the material of
   *   each mesh (`VariantMaterials.renderDepth()`).
   */
  render(
    renderer: DepthRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    hidden: readonly Object3D[],
    depth: DepthDraw,
  ): void {
    const visible = this.#visible;
    visible.length = hidden.length;
    for (let i = 0; i < hidden.length; i++) {
      const object = hidden[i];
      if (object) {
        visible[i] = object.visible;
        object.visible = false;
      }
    }
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.#target);
    depth.renderDepth(() => {
      renderer.render(scene, camera);
    });
    renderer.setRenderTarget(target);
    for (let i = 0; i < hidden.length; i++) {
      const object = hidden[i];
      if (object) {
        object.visible = visible[i] ?? true;
      }
    }
  }
}

/** The state of the beam in one frame. */
interface BeamFrame {
  /** The stage side `S`, in meters. */
  readonly stageSide: number;
  /** The factor of the camera (design 4.5, 5.6), from 0 to 1. */
  readonly factor: number;
  /** The camera of the frame. */
  readonly camera: PerspectiveCamera;
  /** The wall time, in seconds, for the drift of the noise and of the motes. */
  readonly timeSec: number;
  /** The depth of the scene of the frame. Its size is the size of the drawing buffer. */
  readonly depth: BeamDepth;
  /**
   * The foot of each beam on the stage top, in the order of the lamps: the lamps turn to them, and
   * a solo moves them to the soloed players. Without it, the default feet.
   */
  readonly feet?: readonly StagePair[] | undefined;
  /** The lamps of the venue. Without them, the row of {@link LAMP_RIG}. */
  readonly lamps?: LampSet | undefined;
  /** The factor of the venue on {@link BEAM_LOOK}.strength. The default is 1. */
  readonly strengthScale?: number;
  /** The height of the fade of the haze over the stage, in meters. The default is 0: no fade. */
  readonly floorFade?: number;
  /** The growth of the haze from the lamp. The default is `null`: no growth. */
  readonly growth?: BeamGrowth | null;
}

/**
 * Sets the beams for the camera of a frame (design 2.4, 4.5, 5.6): the factor of the camera, the
 * cone of each beam, the side of the cone that the camera sees, the depth of the scene, and the
 * drift. Each lamp stays in its place and turns to its foot.
 *
 * @param beam The group of {@link createBeam}.
 * @param frame The state of the frame.
 */
export function setBeamFrame(beam: Group, frame: BeamFrame): void {
  for (const [i, haze] of beam.children.entries()) {
    const lamp = lampBeam(frame.stageSide, i, frame.feet?.[i], frame.lamps);
    const width = frame.growth?.width ?? 1;
    setHazeFrame(haze, frame, { ...lamp, halfAngle: lamp.halfAngle * width });
  }
}

/**
 * Sets the haze of one beam for the camera of a frame ({@link setBeamFrame}).
 *
 * @param haze The group of {@link createHaze}.
 * @param frame The state of the frame.
 * @param beam The cone of the haze of this beam: the cone of its lamp, narrowed by
 *   {@link BeamGrowth}.width.
 */
function setHazeFrame(haze: Object3D, frame: BeamFrame, beam: LampBeam): void {
  // A venue in daylight has no beam: its cone and its motes do not draw, so they cost no GPU time.
  haze.visible = (frame.strengthScale ?? 1) > 0;
  const { stageSide, factor, camera, timeSec, depth } = frame;
  const [width, height] = depth.size;
  const inside = insideHaze(beam, camera.position.toArray());
  const { tip, near, far } = hazeCone(beam);
  const [side1, side2] = coneSides(beam.axis);
  for (const child of haze.children) {
    const materials = shaderMaterials(child);
    const first = materials[0];
    if (!first) {
      continue;
    }
    // The two sides of the cone share their uniforms.
    const u = first.uniforms;
    setUniform(u, 'uNear', camera.near);
    setUniform(u, 'uFar', camera.far);
    const texture = u['uDepth'];
    if (texture) {
      texture.value = depth.texture;
    }
    const resolution = u['uResolution']?.value;
    if (resolution instanceof Vector2) {
      resolution.set(width, height);
    }
    setVector(u, 'uTip', tip);
    setVector(u, 'uAxis', beam.axis);
    setVector(u, 'uSide1', side1);
    setVector(u, 'uSide2', side2);
    const span = u['uSpan']?.value;
    if (span instanceof Vector2) {
      span.set(near, far);
    }
    setUniform(u, 'uTan', Math.tan(beam.halfAngle));
    setUniform(u, 'uSource', BEAM_LOOK.source * beam.length);
    const grow = u['uGrow']?.value;
    const growth = frame.growth;
    if (grow instanceof Vector3) {
      grow.set(growth ? growth.rise * beam.length : 0, growth?.start ?? 0, growth?.plateau ?? 0);
    }
    setUniform(u, 'uCore', growth?.core ?? BEAM_LOOK.core);
    setUniform(u, 'uCap', growth?.cap ?? 0);
    setUniform(u, 'uFloorFade', frame.floorFade ?? 0);
    const scale = frame.strengthScale ?? 1;
    if (child instanceof Mesh) {
      setUniform(u, 'uStrength', (BEAM_LOOK.strength / stageSide) * factor * scale);
      setUniform(u, 'uInside', inside ? 1 : 0);
      setUniform(u, 'uNoise', growth?.noise ?? BEAM_LOOK.noise);
      // A camera in the haze cone sees the back faces. The depth of the scene ends each view ray,
      // so a player in front of a back face does not hide the haze before the player.
      for (const material of materials) {
        material.depthTest = !inside;
      }
      const drift = u['uDrift']?.value;
      if (drift instanceof Vector3) {
        const d = (BEAM_LOOK.drift * timeSec) / BEAM_LOOK.noiseScale;
        drift.set(d * 0.3, d, d * 0.2);
      }
    } else {
      setUniform(u, 'uStrength', BEAM_LOOK.moteStrength * factor * scale);
      setUniform(u, 'uTime', timeSec);
      setUniform(u, 'uPixels', height);
    }
  }
}

/**
 * Writes a point into the vector of a uniform, if the uniform is a vector.
 *
 * @param uniforms The uniforms of the material.
 * @param name The name of the uniform.
 * @param value The point.
 */
function setVector(uniforms: Readonly<Record<string, IUniform>>, name: string, value: Vec3): void {
  const target = uniforms[name]?.value;
  if (target instanceof Vector3) {
    target.set(...value);
  }
}

/**
 * Gives the shader materials of a child of the beam: the two sides of the cone, or the material of
 * the motes.
 *
 * @param child The child.
 * @returns The materials, or none for another object.
 */
function shaderMaterials(child: Object3D): ShaderMaterial[] {
  if (!(child instanceof Mesh || child instanceof Points)) {
    return [];
  }
  const own: readonly Material[] = Array.isArray(child.material)
    ? child.material
    : [child.material];
  return own.filter((material) => material instanceof ShaderMaterial);
}
