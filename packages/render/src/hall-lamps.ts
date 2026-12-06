import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three';
import type { DataTexture } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { TriangleList } from './hall-mesh.ts';
import { OUTSIDE_FADE } from './hall-shader.ts';
import { NO_SEE, SEE_FRAGMENT_HEAD, SEE_VERTEX_BODY, SEE_VERTEX_HEAD } from './see-through.ts';

/** One lamp of the hall: its center and the radius of its glow, in meters. */
export interface HallLamp {
  /** The center of the lamp. */
  readonly center: Vec3;
  /** The radius of the soft glow around the lamp. */
  readonly glow: number;
  /** True for a lamp that never fades, such as a lamp of a chandelier high under the ceiling. */
  readonly solid?: boolean;
}

/**
 * Adds a lamp: a globe of 32 faces, an octahedron with each face split in four and the new points
 * moved onto the sphere, so that it shows round from each side.
 *
 * @param list The triangles of the lamps.
 * @param center The center.
 * @param radius The radius.
 * @param color The linear color.
 * @param kind The kind of the faces, from `HALL_KIND` of the shell shader.
 */
export function addLamp(
  list: TriangleList,
  center: Vec3,
  radius: number,
  color: Rgb,
  kind = 0,
): void {
  const [x, y, z] = center;
  const top: Vec3 = [0, 1, 0];
  const bottom: Vec3 = [0, -1, 0];
  const ring: Vec3[] = [
    [1, 0, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, 0, -1],
  ];
  const at = (v: Vec3): Vec3 => [x + v[0] * radius, y + v[1] * radius, z + v[2] * radius];
  const middle = (a: Vec3, b: Vec3): Vec3 => {
    const m: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const length = Math.hypot(...m);
    return [m[0] / length, m[1] / length, m[2] / length];
  };
  const face = (a: Vec3, b: Vec3, c: Vec3): void => {
    const ab = middle(a, b);
    const bc = middle(b, c);
    const ca = middle(c, a);
    for (const corners of [
      [a, ab, ca],
      [ab, b, bc],
      [ca, bc, c],
      [ab, bc, ca],
    ] as const) {
      list.add([at(corners[0]), at(corners[1]), at(corners[2])], color, [x, z], kind, [0, 0, 0]);
    }
  };
  for (let i = 0; i < 4; i++) {
    const a = ring[i] ?? top;
    const b = ring[(i + 1) % 4] ?? top;
    face(a, top, b);
    face(a, b, bottom);
  }
}

/**
 * A sconce of the hall (design 4.5, hall): a tulip shade of frosted glass in a brass cup, on a brass
 * arm from the wall or on a brass stem from a rail. The sizes are parts of the height of the shade.
 * The brass is lit by its own lamp, so it has a fixed color that is brighter near the shade.
 */
export const SCONCE = {
  /** The profile of the glass shade: the radius and the height from its middle of each ring, from its foot up. */
  shade: [
    [0.14, -0.5],
    [0.36, -0.36],
    [0.45, -0.12],
    [0.46, 0.18],
    [0.56, 0.5],
  ],
  /** The brightness of the outside of the glass at each ring, as a part of the color of the lamp. */
  glass: [0.9, 0.75, 0.6, 0.5, 0.42],
  /** The brightness of the inside of the glass, which the bulb lights directly. */
  inside: 1.1,
  /** The radius and the height of the brass cup under the shade. */
  cup: { radius: 0.22, height: 0.1 },
  /** The half thickness of the arm, and how far under the cup the arm runs out from the wall. */
  arm: { half: 0.045, drop: 0.5 },
  /** The half width and the depth of the brass rose of an arm on the wall. */
  rose: { half: 0.16, depth: 0.06 },
  /** The half width and the height of the brass foot of a stem on a rail. */
  foot: { half: 0.2, height: 0.1 },
  /** The number of sides of the shade and of the cup. */
  sides: 10,
  /** The linear color of the brass near the shade, and far from it. */
  brass: { near: [0.5, 0.3, 0.1], far: [0.16, 0.095, 0.035] },
  /** The height of the shade, as a part of the size of the lamp. */
  scale: 1.35,
} as const;

/** How a sconce stands: on an arm from a wall, or on a stem from a rail. */
export type SconceMount =
  | {
      /** The unit direction on the plan from the wall into the room. */
      readonly inward: readonly [number, number];
      /** The distance from the wall to the axis of the shade, in meters. */
      readonly reach: number;
    }
  | {
      /** The height of the top of the rail under the stem. */
      readonly foot: number;
    };

/**
 * Adds a ring of quads between two circles around a vertical axis. Each quad faces out, or in.
 *
 * @param list The triangles of the lamps.
 * @param axis The x and the z of the axis.
 * @param low The radius and the height of the lower circle.
 * @param high The radius and the height of the upper circle.
 * @param colors The linear color of the lower and of the upper circle.
 * @param inside True for quads that face the axis.
 */
function addBand(
  list: TriangleList,
  axis: readonly [number, number],
  low: readonly [number, number],
  high: readonly [number, number],
  colors: readonly [Rgb, Rgb],
  inside = false,
): void {
  const sides = SCONCE.sides;
  const point = (ring: readonly [number, number], k: number): Vec3 => {
    const angle = (k / sides) * Math.PI * 2;
    return [axis[0] + ring[0] * Math.cos(angle), ring[1], axis[1] + ring[0] * Math.sin(angle)];
  };
  for (let k = 0; k < sides; k++) {
    const a = point(low, k);
    const b = point(low, k + 1);
    const c = point(high, k + 1);
    const d = point(high, k);
    // The normal of [a, d, c] faces out of the axis; the reverse order faces in.
    const [lowColor, highColor] = colors;
    if (inside) {
      list.add([a, b, c], highColor, axis, 0, [0, 0, 0]);
      list.add([a, c, d], highColor, axis, 0, [0, 0, 0]);
    } else {
      list.add([a, d, c], lowColor, axis, 0, [0, 0, 0]);
      list.add([a, c, b], lowColor, axis, 0, [0, 0, 0]);
    }
  }
}

/**
 * Adds a bar of brass with a square section from one point to another.
 *
 * @param list The triangles of the lamps.
 * @param from The start of the axis of the bar.
 * @param to The end of the axis of the bar.
 * @param half The half thickness.
 * @param color The linear color.
 */
function addBar(list: TriangleList, from: Vec3, to: Vec3, half: number, color: Rgb): void {
  const axis: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(...axis) || 1;
  const along: Vec3 = [axis[0] / length, axis[1] / length, axis[2] / length];
  const helper: Vec3 = Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const cross = (u: Vec3, v: Vec3): Vec3 => [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const side = cross(along, helper);
  const sideLength = Math.hypot(...side) || 1;
  const e1: Vec3 = [side[0] / sideLength, side[1] / sideLength, side[2] / sideLength];
  const e2 = cross(along, e1);
  const corner = (base: Vec3, i: number): Vec3 => {
    const angle = (i + 0.5) * (Math.PI / 2);
    const u = Math.SQRT2 * half * Math.cos(angle);
    const v = Math.SQRT2 * half * Math.sin(angle);
    return [
      base[0] + e1[0] * u + e2[0] * v,
      base[1] + e1[1] * u + e2[1] * v,
      base[2] + e1[2] * u + e2[2] * v,
    ];
  };
  const anchor: [number, number] = [(from[0] + to[0]) / 2, (from[2] + to[2]) / 2];
  for (let i = 0; i < 4; i++) {
    const a = corner(from, i);
    const b = corner(from, i + 1);
    const c = corner(to, i + 1);
    const d = corner(to, i);
    list.add([a, b, c], color, anchor, 0, [0, 0, 0]);
    list.add([a, c, d], color, anchor, 0, [0, 0, 0]);
  }
  for (const [base, flip] of [
    [from, true],
    [to, false],
  ] as const) {
    const [a, b, c, d] = [corner(base, 0), corner(base, 1), corner(base, 2), corner(base, 3)];
    list.add(flip ? [a, c, b] : [a, b, c], color, anchor, 0, [0, 0, 0]);
    list.add(flip ? [a, d, c] : [a, c, d], color, anchor, 0, [0, 0, 0]);
  }
}

/**
 * Adds a sconce (design 4.5, hall): a tulip shade of frosted glass with its middle at the center of
 * the lamp, a brass cup under it, and a brass arm from the wall or a brass stem from a rail. The
 * glass is brightest at its foot, near the bulb, and its inside is brighter than its outside.
 *
 * @param list The triangles of the lamps.
 * @param center The middle of the shade: the center of the glow of the lamp.
 * @param size The size of the lamp, in meters. The shade is {@link SCONCE}.scale times as high.
 * @param mount The wall or the rail that holds the sconce.
 * @param color The linear color of the lamp.
 */
export function addSconce(
  list: TriangleList,
  center: Vec3,
  size: number,
  mount: SconceMount,
  color: Rgb,
): void {
  const h = size * SCONCE.scale;
  const [x, y, z] = center;
  const axis: [number, number] = [x, z];
  const tint = (part: number): Rgb => [color[0] * part, color[1] * part, color[2] * part];
  const rings = SCONCE.shade.map(([radius, height]) => [radius * h, y + height * h] as const);
  for (let i = 0; i + 1 < rings.length; i++) {
    const low = rings[i];
    const high = rings[i + 1];
    if (!low || !high) {
      continue;
    }
    const colors = [tint(SCONCE.glass[i] ?? 0.5), tint(SCONCE.glass[i + 1] ?? 0.5)] as const;
    addBand(list, axis, low, high, colors);
    addBand(list, axis, low, high, [tint(SCONCE.inside), tint(SCONCE.inside)], true);
  }
  const near: Rgb = [...SCONCE.brass.near];
  const far: Rgb = [...SCONCE.brass.far];
  const foot = (SCONCE.shade[0]?.[1] ?? -0.5) * h + y;
  const cupFoot = foot - SCONCE.cup.height * h;
  const cup = SCONCE.cup.radius * h;
  addBand(list, axis, [cup * 0.4, cupFoot], [cup, foot], [near, near]);
  const half = SCONCE.arm.half * h;
  if ('inward' in mount) {
    const [ix, iz] = mount.inward;
    const low = cupFoot - SCONCE.arm.drop * h;
    const wall: Vec3 = [x - ix * mount.reach, low, z - iz * mount.reach];
    addBar(list, wall, [x, low, z], half, far);
    addBar(list, [x, low - half, z], [x, cupFoot, z], half, near);
    const rose = SCONCE.rose;
    addBar(
      list,
      wall,
      [wall[0] + ix * rose.depth * h, low, wall[2] + iz * rose.depth * h],
      rose.half * h,
      far,
    );
  } else {
    addBar(list, [x, mount.foot, z], [x, cupFoot, z], half, far);
    const base = SCONCE.foot;
    addBar(list, [x, mount.foot, z], [x, mount.foot + base.height * h, z], base.half * h, far);
  }
}

// A lamp hangs on its wall, so a camera outside the room beyond the wall of the lamp does not see
// it, as the culled face of the wall. The view fades in over two meters ({@link OUTSIDE_FADE}). A
// see-through lamp also takes the opacity of its bay. The multisample target turns the alpha into
// a cover of the samples, so a lamp needs no discard, which cost the hidden surface removal of the
// tile GPUs of Apple.
const LAMP_VIEW = /* glsl */ `
${OUTSIDE_FADE}
attribute vec2 anchor;
float lampView() {
  return outsideFade(anchor, -1.0, 1.0);
}
`;

const LAMP_VERTEX = /* glsl */ `
${SEE_VERTEX_HEAD}
${LAMP_VIEW}
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormalWorld;
void main() {
  vColor = color;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  ${SEE_VERTEX_BODY}
  vSee *= lampView();
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

// A bright body: a lamp, or the crystal of a chandelier. Crystal is a bright champagne white, with
// more green against its red than the light of a lamp or the brass of a sconce has. Its body is dim, and a facet glints where it mirrors the lit stage toward the camera. A
// small turn of each facet by a hash scatters the glints, so that they sparkle as the camera
// moves, with a faint color of a prism.
const LAMP_FRAGMENT = /* glsl */ `
${SEE_FRAGMENT_HEAD}
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormalWorld;
float crystalHash(vec3 q) {
  return fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
void main() {
  vec3 color = vColor;
  if (vColor.r > 1.0 && vColor.g > 0.75 * vColor.r) {
    vec3 cell = floor(vWorld * 60.0);
    vec3 turn = vec3(crystalHash(cell), crystalHash(cell + 3.1), crystalHash(cell + 7.7)) - 0.5;
    vec3 n = normalize(vNormalWorld + 0.5 * turn);
    vec3 view = normalize(cameraPosition - vWorld);
    vec3 mirror = reflect(-view, n);
    float glint = pow(max(dot(mirror, normalize(-vWorld)), 0.0), 24.0);
    glint += 0.5 * pow(max(dot(mirror, vec3(0.0, -1.0, 0.0)), 0.0), 12.0);
    vec3 prism = 1.0 + 0.35 * (turn.zxy * 2.0);
    color = vColor * 0.4 + vec3(3.2, 2.8, 2.3) * prism * glint;
  }
  gl_FragColor = vec4(color * vSee * vSee, vSee);
  #include <colorspace_fragment>
}
`;

// The glow of a lamp: a disc that faces the camera, with the opacity of its bay as its light. Its
// size is in meters, so a near lamp is a large soft disc.
const GLOW_VERTEX = /* glsl */ `
${SEE_VERTEX_HEAD}
${LAMP_VIEW}
attribute float glow;
uniform float uPixels;
void main() {
  ${SEE_VERTEX_BODY}
  vSee *= lampView();
  vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(2.0 * glow * projectionMatrix[1][1] * uPixels * 0.5 / -view.z, 1.0, 256.0);
  // The disc moves toward the camera by its radius along the view ray, so the wall behind the lamp
  // does not cut it, and the disc keeps its place in the image.
  float distance = length(view.xyz);
  view.xyz *= 1.0 - min(glow, distance - 0.2) / distance;
  gl_Position = projectionMatrix * view;
}
`;

const GLOW_FRAGMENT = /* glsl */ `
${SEE_FRAGMENT_HEAD}
uniform vec3 uColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float light = exp(-6.0 * d * d) * (1.0 - smoothstep(0.8, 1.0, d));
  gl_FragColor = vec4(uColor * light * vSee, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates the glows of the lamps: points that face the camera, with additive light. They write
 * no depth, so the depth passes of the beam and of the depth of field hide them as light effects.
 *
 * @param lamps The lamps.
 * @param room The plan of the room on the floor, for the view of a lamp: the x and z of its
 *   middle, and its half width and half length ({@link RoomPlan}).
 * @param color The light of the middle of a glow, in linear values.
 * @param uSee The uniform of the opacities of the bays.
 * @param bayOf Gives the bay of a point on the floor: its x and its z.
 * @returns The points.
 */
export function createGlows(
  lamps: readonly HallLamp[],
  room: RoomPlan,
  color: Rgb,
  uSee: { value: DataTexture },
  bayOf: (x: number, z: number) => number,
): Points {
  const positions = new Float32Array(lamps.length * 3);
  const bays = new Float32Array(lamps.length);
  const anchors = new Float32Array(lamps.length * 2);
  const glows = new Float32Array(lamps.length);
  for (const [i, lamp] of lamps.entries()) {
    positions.set(lamp.center, i * 3);
    anchors.set([lamp.center[0], lamp.center[2]], i * 2);
    bays[i] = lamp.solid ? NO_SEE : bayOf(lamp.center[0], lamp.center[2]);
    glows[i] = lamp.glow;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('see', new BufferAttribute(bays, 1));
  geometry.setAttribute('anchor', new BufferAttribute(anchors, 2));
  geometry.setAttribute('glow', new BufferAttribute(glows, 1));
  const material = new ShaderMaterial({
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    uniforms: {
      uSee,
      uRoom: { value: new Vector4(...room) },
      uPixels: { value: 900 },
      uColor: { value: new Vector3(...color) },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = new Points(geometry, material);
  points.name = 'lamp-glows';
  return points;
}

/**
 * Creates the material of the lamps: the baked colors, with the opacity of the bay.
 *
 * @param room The plan of the room on the floor, for the view of a lamp: the x and z of its
 *   middle, and its half width and half length ({@link RoomPlan}).
 * @param uSee The uniform of the opacities of the bays.
 * @returns The material. It takes no light.
 */
export function lampMaterial(room: RoomPlan, uSee: { value: DataTexture }): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: LAMP_VERTEX,
    fragmentShader: LAMP_FRAGMENT,
    vertexColors: true,
    uniforms: { uSee, uRoom: { value: new Vector4(...room) } },
  });
  // The depth pass of the post effects keeps this material, so that it also shows the opacity of
  // the bay. The override material of the pass has no such opacity. The color that this material
  // writes into the depth target is not read.
  material.allowOverride = false;
  // The multisample target turns the opacity into the cover of the samples.
  material.alphaToCoverage = true;
  return material;
}

/** The x and z of the middle of the room, and its half width and half length, in meters. */
export type RoomPlan = readonly [number, number, number, number];
