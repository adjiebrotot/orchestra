import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DataTexture,
  LinearFilter,
  Mesh,
  RedFormat,
  ShaderMaterial,
  SrcColorFactor,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor,
} from 'three';
import type { Matrix4, Object3D } from 'three';

import { keyLightPlace } from '@pawchestra/core/models/beam.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';

/** Gives the height of the ground of a venue at a place, in meters. */
export type GroundSampler = (x: number, z: number) => number;

/**
 * The light that gives the shadows of the stage dressing in a venue (design 4.5, backdrop): the
 * same light as the shadows of the venue itself.
 */
export interface ShadeLight {
  /** The unit direction from a surface toward the light. */
  readonly direction: Vec3;
  /** The color factor of a full shadow, in linear values. */
  readonly tint: Vec3;
  /** The radius of the soft edge of a shadow, in meters. */
  readonly blur: number;
  /**
   * The heights of a part above the ground where its shadow starts to fade and where it is gone,
   * in meters, or `null` for no fade. A part high in a hall gets only a soft light from many
   * lamps, so it casts no clear shadow.
   */
  readonly fade: readonly [number, number] | null;
}

/** The shadows of a venue: its light, and its ground, or `null` for the ground of the anchors. */
export interface VenueShade {
  readonly light: ShadeLight;
  readonly ground: GroundSampler | null;
}

/**
 * Gives the unit direction toward the key light (`keyLightPlace()`), so the shadows of the
 * dressing fall as the shadows of the players.
 */
export function keyShadeDirection(): Vec3 {
  const [x, y, z] = keyLightPlace(1);
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/**
 * The shadows of the dressing in a hall: soft shadows of the key light that fade on the high
 * parts, because the lamps of the hall light the dressing from many sides.
 */
export const HALL_SHADE: ShadeLight = {
  direction: keyShadeDirection(),
  tint: [0.5, 0.48, 0.46],
  blur: 0.12,
  fade: [2.5, 6],
};

const VENUE_SHADES = new WeakMap<Object3D, VenueShade>();

/**
 * Sets the shadows of a venue, for the dressing that the venue holds.
 *
 * @param venue The group of the venue.
 * @param shade The light and the ground of the shadows.
 */
export function setVenueShade(venue: Object3D, shade: VenueShade): void {
  VENUE_SHADES.set(venue, shade);
}

/**
 * Gives the shadows of the venue that holds an object.
 *
 * @param holder The group that holds the dressing, or `null`.
 * @returns The shadows of the venue, or `null` for a venue that sets none.
 */
export function venueShade(holder: Object3D | null): VenueShade | null {
  for (let at = holder; at; at = at.parent) {
    const shade = VENUE_SHADES.get(at);
    if (shade) {
      return shade;
    }
  }
  return null;
}

/** The values of the shadow map of the dressing. */
export const DRESSING_SHADE = {
  /** The side of a texel, in meters, and the least and the most texels on a side of the map. */
  texel: 0.05,
  sizes: [64, 900],
  /** The ground around the shadows that the map also covers, in meters. */
  margin: 0.6,
  /** The side of a cell of the mesh on the ground, in meters. */
  cell: 0.35,
  /**
   * The height of the mesh above the ground, and the distance that it moves toward the camera,
   * in meters, so that the mesh and the ground do not fight for depth.
   */
  lift: 0.015,
  bias: 0.15,
  /**
   * The contact shade under a part near the ground: the largest height of the part above the
   * ground, in meters, and its strength from 0 to 1.
   */
  contact: [0.3, 0.55],
  /** The time between two new shadows of the moving cloths, in seconds. */
  refreshSec: 0.2,
} as const;

/** A part that casts a shadow: its geometry, its matrix in the axes of the dressing, its foot. */
export interface ShadeCaster {
  readonly geometry: BufferGeometry;
  readonly matrix: Matrix4;
  /** The height of the ground under the part. */
  readonly floor: number;
}

/** The square of the ground that the map covers. */
interface ShadeFrame {
  readonly x: number;
  readonly z: number;
  readonly span: number;
  readonly size: number;
  /** The height of the plane of the map. */
  readonly y: number;
}

/**
 * Each corner moves toward the camera along its line of sight by `uBias`. The corner stays on the
 * same pixel, and the mesh stays in front of a coarse ground mesh whose flat faces run a little
 * above the true ground.
 */
const SHADE_VERTEX = /* glsl */ `
uniform float uBias;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  view.xyz -= normalize(view.xyz) * min(uBias, 0.5 * length(view.xyz));
  gl_Position = projectionMatrix * view;
}
`;

/**
 * The mesh multiplies the color under it by the tint of the shadow, with the blend
 * `dst * src`, so the shadow darkens each venue as its own shadows do.
 */
const SHADE_FRAGMENT = /* glsl */ `
uniform sampler2D uShade;
uniform vec4 uFrame;
uniform vec2 uRun;
uniform vec3 uTint;
varying vec3 vLocal;
void main() {
  vec2 q = vLocal.xz + (uFrame.w - vLocal.y) * uRun;
  vec2 uv = (q - uFrame.xy) * uFrame.z;
  float s = texture2D(uShade, uv).r;
  vec2 edge = min(uv, 1.0 - uv);
  s *= smoothstep(0.0, 0.02, min(edge.x, edge.y));
  gl_FragColor = vec4(mix(vec3(1.0), uTint, s), 1.0);
}
`;

const CORNERS = [new Vector3()] as const;

/** A box of texels of a map: the least and the largest column and row. */
type TexelBox = [x0: number, y0: number, x1: number, y1: number];

const NO_BOX: TexelBox = [Infinity, Infinity, -Infinity, -Infinity];

/**
 * The shadows of the stage dressing on the ground of a venue (design 4.5, backdrop). A map holds
 * the shadow of each part along the light of the venue. A mesh on the ground darkens the ground
 * in the shadows. The still parts draw into the map one time, and the moving cloths draw again
 * after each {@link DRESSING_SHADE}.refreshSec.
 */
export class DressingShade {
  /** The mesh on the ground. */
  readonly mesh: Mesh;
  readonly #light: ShadeLight;
  readonly #frame: ShadeFrame;
  /** The shadows of the still parts, with their soft edges. */
  readonly #still: Uint8Array;
  /** The shadows of the cloths, with their soft edges, in {@link DressingShade.#box}. */
  readonly #cloth: Uint8Array;
  /** The map of the texture: the darker of the two maps. */
  readonly #plane: Uint8Array;
  readonly #blurLine: Float32Array;
  readonly #texture: DataTexture;
  readonly #moving: readonly ShadeCaster[];
  /** The radius of one blur, in texels. */
  readonly #radius: number;
  /** The texels of the last shadows of the cloths. */
  #box: TexelBox = [...NO_BOX];
  /** For each corner of a part: its shadow and its foot in texels, and its height. */
  #cornerScratch = new Float32Array(0);
  #refreshed = Number.NEGATIVE_INFINITY;

  /**
   * @param light The light of the venue.
   * @param ground The height of the ground, under and around the dressing.
   * @param still The parts that do not move.
   * @param moving The cloths.
   */
  constructor(
    light: ShadeLight,
    ground: GroundSampler,
    still: readonly ShadeCaster[],
    moving: readonly ShadeCaster[],
  ) {
    this.#light = light;
    this.#moving = moving;
    this.#frame = shadeFrame(light, [...still, ...moving]);
    const { size } = this.#frame;
    this.#still = new Uint8Array(size * size);
    this.#cloth = new Uint8Array(size * size);
    this.#plane = new Uint8Array(size * size);
    this.#blurLine = new Float32Array(size);
    this.#radius = Math.round(light.blur / (this.#frame.span / size));
    const all: TexelBox = [0, 0, size - 1, size - 1];
    for (const caster of still) {
      this.#cast(this.#still, caster, [...NO_BOX]);
    }
    this.#blur(this.#still, all);
    this.#plane.set(this.#still);
    this.#texture = new DataTexture(this.#plane, size, size, RedFormat);
    this.#texture.magFilter = LinearFilter;
    this.#texture.minFilter = LinearFilter;
    this.refresh(0);

    const { x, z, span, y } = this.#frame;
    const [lx, ly, lz] = light.direction;
    const material = new ShaderMaterial({
      vertexShader: SHADE_VERTEX,
      fragmentShader: SHADE_FRAGMENT,
      uniforms: {
        uShade: { value: this.#texture },
        uFrame: { value: new Vector4(x, z, 1 / span, y) },
        uRun: { value: new Vector2(lx / ly, lz / ly) },
        uTint: { value: new Vector3(...light.tint) },
        uBias: { value: DRESSING_SHADE.bias },
      },
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    material.allowOverride = false;
    this.mesh = new Mesh(groundMesh(this.#frame, ground), material);
    this.mesh.name = 'dressing-shade';
    // The shadow draws first of the clear parts, right after the ground of the venue.
    this.mesh.renderOrder = -14;
  }

  /**
   * Draws the shadows of the moving cloths again, at most one time in each
   * `DRESSING_SHADE.refreshSec`.
   *
   * @param timeSec The time of the moving effects, in seconds.
   */
  refresh(timeSec: number): void {
    if (Math.abs(timeSec - this.#refreshed) < DRESSING_SHADE.refreshSec) {
      return;
    }
    this.#refreshed = timeSec;
    const size = this.#frame.size;
    const last = this.#box;
    fillBox(this.#cloth, size, last, 0);
    const box: TexelBox = [...NO_BOX];
    for (const caster of this.#moving) {
      this.#cast(this.#cloth, caster, box);
    }
    // Two blurs reach twice the radius past the drawn texels.
    const reach = 2 * this.#radius + 1;
    const grown: TexelBox = [
      Math.max(0, box[0] - reach),
      Math.max(0, box[1] - reach),
      Math.min(size - 1, box[2] + reach),
      Math.min(size - 1, box[3] + reach),
    ];
    this.#blur(this.#cloth, grown);
    const both: TexelBox = [
      Math.min(last[0], grown[0]),
      Math.min(last[1], grown[1]),
      Math.max(last[2], grown[2]),
      Math.max(last[3], grown[3]),
    ];
    for (let y = Math.max(0, both[1]); y <= Math.min(size - 1, both[3]); y++) {
      for (let x = Math.max(0, both[0]); x <= Math.min(size - 1, both[2]); x++) {
        const at = y * size + x;
        this.#plane[at] = Math.max(this.#still[at] ?? 0, this.#cloth[at] ?? 0);
      }
    }
    this.#box = grown;
    this.#texture.needsUpdate = true;
  }

  /** True when the moving cloths need new shadows at each refresh. */
  get moves(): boolean {
    return this.#moving.length > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    if (this.mesh.material instanceof ShaderMaterial) {
      this.mesh.material.dispose();
    }
    this.#texture.dispose();
  }

  /**
   * Draws the shadow of a part into a map, and its contact shade near the ground.
   *
   * @param plane The map.
   * @param caster The part.
   * @param box The box of the drawn texels, which grows to hold the new texels.
   */
  #cast(plane: Uint8Array, caster: ShadeCaster, box: TexelBox): void {
    const { x, z, span, size, y: planeY } = this.#frame;
    const [lx, ly, lz] = this.#light.direction;
    const runX = lx / ly;
    const runZ = lz / ly;
    const texels = size / span;
    const fade = this.#light.fade;
    const [contactHeight, contactShare] = DRESSING_SHADE.contact;
    const position = caster.geometry.getAttribute('position');
    const index = caster.geometry.index;

    // Each corner moves to the map one time: its shadow, its foot, and its height.
    const corners = this.#corners(position.count);
    const corner = CORNERS[0];
    for (let i = 0; i < position.count; i++) {
      corner.fromBufferAttribute(position, i).applyMatrix4(caster.matrix);
      const rise = corner.y - planeY;
      corners[i * 5] = (corner.x - rise * runX - x) * texels;
      corners[i * 5 + 1] = (corner.z - rise * runZ - z) * texels;
      corners[i * 5 + 2] = (corner.x - x) * texels;
      corners[i * 5 + 3] = (corner.z - z) * texels;
      corners[i * 5 + 4] = corner.y - caster.floor;
    }

    const count = index ? index.count : position.count;
    const shadow: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
    const foot: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
    for (let t = 0; t + 2 < count; t += 3) {
      let lowest = Infinity;
      let middle = 0;
      for (let k = 0; k < 3; k++) {
        const at = (index ? index.getX(t + k) : t + k) * 5;
        shadow[k * 2] = corners[at] ?? 0;
        shadow[k * 2 + 1] = corners[at + 1] ?? 0;
        foot[k * 2] = corners[at + 2] ?? 0;
        foot[k * 2 + 1] = corners[at + 3] ?? 0;
        const height = corners[at + 4] ?? 0;
        lowest = Math.min(lowest, height);
        middle += height / 3;
      }
      const strength = fade ? 1 - smoothstep(fade[0], fade[1], middle) : 1;
      if (strength > 0) {
        fillTriangle(plane, size, shadow, Math.round(255 * strength));
        growBox(box, shadow);
      }
      if (lowest < contactHeight) {
        fillTriangle(plane, size, foot, Math.round(255 * contactShare));
        growBox(box, foot);
      }
    }
  }

  /** Gives the scratch array of the corners of a part, with room for a count of corners. */
  #corners(count: number): Float32Array {
    if (this.#cornerScratch.length < count * 5) {
      this.#cornerScratch = new Float32Array(count * 5);
    }
    return this.#cornerScratch;
  }

  /**
   * Blurs a box of a map two times with a box filter of {@link DressingShade.#radius}, along the
   * rows and then along the columns. The texels outside the box count as their nearest texel in
   * the box.
   */
  #blur(plane: Uint8Array, box: TexelBox): void {
    const radius = this.#radius;
    if (radius <= 0 || box[2] < box[0] || box[3] < box[1]) {
      return;
    }
    const size = this.#frame.size;
    const line = this.#blurLine;
    const width = radius * 2 + 1;
    const [x0, y0, x1, y1] = box;
    for (let pass = 0; pass < 4; pass++) {
      const along = pass % 2 === 0;
      const [from, to] = along ? [x0, x1] : [y0, y1];
      const [first, last] = along ? [y0, y1] : [x0, x1];
      const step = along ? 1 : size;
      const count = to - from + 1;
      for (let other = first; other <= last; other++) {
        const start = along ? other * size + from : from * size + other;
        for (let i = 0; i < count; i++) {
          line[i] = plane[start + i * step] ?? 0;
        }
        let sum = 0;
        for (let i = -radius; i <= radius; i++) {
          sum += line[Math.min(count - 1, Math.max(0, i))] ?? 0;
        }
        for (let i = 0; i < count; i++) {
          plane[start + i * step] = sum / width;
          sum +=
            (line[Math.min(count - 1, i + radius + 1)] ?? 0) - (line[Math.max(0, i - radius)] ?? 0);
        }
      }
    }
  }
}

/** Grows a box of texels to hold a triangle. `p` holds the three corners in texels. */
function growBox(
  box: TexelBox,
  p: readonly [number, number, number, number, number, number],
): void {
  box[0] = Math.min(box[0], Math.floor(Math.min(p[0], p[2], p[4])));
  box[1] = Math.min(box[1], Math.floor(Math.min(p[1], p[3], p[5])));
  box[2] = Math.max(box[2], Math.ceil(Math.max(p[0], p[2], p[4])));
  box[3] = Math.max(box[3], Math.ceil(Math.max(p[1], p[3], p[5])));
}

/** Sets each texel of a box of a map, inside the map, to a value. */
function fillBox(plane: Uint8Array, size: number, box: TexelBox, value: number): void {
  const x0 = Math.max(0, box[0]);
  const x1 = Math.min(size - 1, box[2]);
  for (let y = Math.max(0, box[1]); y <= Math.min(size - 1, box[3]); y++) {
    plane.fill(value, y * size + x0, y * size + x1 + 1);
  }
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Gives the square of the ground that holds the shadows of all parts, at the height of the
 * lowest foot.
 */
function shadeFrame(light: ShadeLight, casters: readonly ShadeCaster[]): ShadeFrame {
  const [lx, ly, lz] = light.direction;
  const planeY = Math.min(0, ...casters.map((caster) => caster.floor));
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  const corner = new Vector3();
  for (const caster of casters) {
    const position = caster.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      corner.fromBufferAttribute(position, i).applyMatrix4(caster.matrix);
      const rise = corner.y - planeY;
      for (const [px, pz] of [
        [corner.x, corner.z],
        [corner.x - (rise * lx) / ly, corner.z - (rise * lz) / ly],
      ] as const) {
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        z0 = Math.min(z0, pz);
        z1 = Math.max(z1, pz);
      }
    }
  }
  if (!Number.isFinite(x0)) {
    return { x: 0, z: 0, span: 1, size: DRESSING_SHADE.sizes[0], y: planeY };
  }
  const margin = DRESSING_SHADE.margin + light.blur * 2;
  const span = Math.max(x1 - x0, z1 - z0) + margin * 2;
  const [least, most] = DRESSING_SHADE.sizes;
  const size = Math.min(most, Math.max(least, Math.ceil(span / DRESSING_SHADE.texel)));
  return {
    x: (x0 + x1) / 2 - span / 2,
    z: (z0 + z1) / 2 - span / 2,
    span,
    size,
    y: planeY,
  };
}

/** Makes a grid on the ground over the square of the map, a little above the ground. */
function groundMesh(frame: ShadeFrame, ground: GroundSampler): BufferGeometry {
  const cells = Math.max(1, Math.min(160, Math.ceil(frame.span / DRESSING_SHADE.cell)));
  const step = frame.span / cells;
  const positions: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= cells; j++) {
    for (let i = 0; i <= cells; i++) {
      const x = frame.x + i * step;
      const z = frame.z + j * step;
      positions.push(x, ground(x, z) + DRESSING_SHADE.lift, z);
    }
  }
  const row = cells + 1;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * row + i;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Fills a triangle of a map with a value. A texel keeps the larger of its value and the new one.
 * `p` holds the three corners in texels.
 */
function fillTriangle(
  plane: Uint8Array,
  size: number,
  p: readonly [number, number, number, number, number, number],
  value: number,
): void {
  const [ax, ay, bx, by, cx, cy] = p;
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const x1 = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const y1 = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
  if (Math.abs(area) < 2) {
    // A thin face, such as the side of a pole, leaves a line.
    traceEdges(plane, size, p, value);
    if (Math.abs(area) < 1e-6) {
      return;
    }
  }
  const scale = 1 / area;
  // A small margin closes the seam between two triangles of one surface.
  const margin = -0.02;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * scale;
      const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * scale;
      if (w0 < margin || w1 < margin || 1 - w0 - w1 < margin) {
        continue;
      }
      const at = y * size + x;
      if ((plane[at] ?? 0) < value) {
        plane[at] = value;
      }
    }
  }
}

/** Marks the edges of a triangle, so that a thin part, such as a pole, leaves a line. */
function traceEdges(
  plane: Uint8Array,
  size: number,
  p: readonly [number, number, number, number, number, number],
  value: number,
): void {
  for (let k = 0; k < 3; k++) {
    const ax = p[k * 2] ?? 0;
    const ay = p[k * 2 + 1] ?? 0;
    const bx = p[((k + 1) % 3) * 2] ?? 0;
    const by = p[((k + 1) % 3) * 2 + 1] ?? 0;
    const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))) + 1;
    for (let i = 0; i <= steps; i++) {
      const x = Math.floor(ax + ((bx - ax) * i) / steps);
      const y = Math.floor(ay + ((by - ay) * i) / steps);
      if (x >= 0 && x < size && y >= 0 && y < size) {
        const at = y * size + x;
        if ((plane[at] ?? 0) < value) {
          plane[at] = value;
        }
      }
    }
  }
}
