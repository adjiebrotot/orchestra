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

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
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
