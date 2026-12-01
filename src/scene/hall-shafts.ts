import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';

import type { Vec3 } from '../models/tuples.ts';

/**
 * The cool shafts of light that fall through the tall windows of the hall (design 4.5, hall). Each
 * shaft is a ribbon that turns to the camera, with a soft edge and a fade along its length. It
 * adds light and writes no depth.
 */
export const SHAFTS = {
  /** The shafts start at every second window, from this bay on, and skip the bays near the back. */
  step: 4,
  /** The angle of the shaft below the horizon, in degrees. */
  slope: 42,
  /** The length of a shaft, as a part of the hall unit. */
  length: 0.75,
  /** The width of a shaft at the window and at its end, as parts of the hall unit. */
  width: [0.03, 0.2],
  /** The linear light of a shaft at the window. */
  color: [0.07, 0.12, 0.2],
} as const;

/** The data of the shafts: the two ends of each ribbon, and its anchor for the cutaway. */
interface ShaftData {
  /** The start and the end of each shaft. */
  readonly ends: readonly (readonly [Vec3, Vec3])[];
}

/**
 * Plans the shafts: one from the center of each chosen window, down and toward the middle of the
 * hall.
 *
 * @param unit The hall unit.
 * @param ring Gives the point of a circle around the ring center for a radius, an angle in radians
 *   from +z toward +x, and a height.
 * @param wallRadius The radius of the wall.
 * @param windowY The height of the middle of the windows.
 * @param segments The number of bays around the hall.
 * @param avoid The angle on each side of the back that has no shaft, in radians.
 * @returns The shafts.
 */
export function planShafts(
  unit: number,
  ring: (radius: number, angle: number, y: number) => Vec3,
  wallRadius: number,
  windowY: number,
  segments: number,
  avoid: number,
): ShaftData {
  const ends: [Vec3, Vec3][] = [];
  const slope = (SHAFTS.slope * Math.PI) / 180;
  for (let bay = 0; bay < segments; bay += SHAFTS.step) {
    const angle = ((bay + 0.5) / segments) * Math.PI * 2;
    if (Math.abs(angle - Math.PI) < avoid) {
      continue;
    }
    const start = ring(wallRadius - 0.1, angle, windowY);
    const length = SHAFTS.length * unit;
    const flat = length * Math.cos(slope);
    // The shaft goes toward the ring center and down.
    ends.push([start, ring(wallRadius - 0.1 - flat, angle, windowY - length * Math.sin(slope))]);
  }
  return { ends };
}

const SHAFT_VERTEX = /* glsl */ `
attribute vec3 other;
attribute vec2 anchor;
attribute vec2 ribbon;
uniform vec2 uCenter;
uniform vec2 uCameraDirection;
uniform float uCutaway;
uniform vec2 uWidth;
varying vec2 vRibbon;
void main() {
  vRibbon = ribbon;
  if (dot(normalize(anchor - uCenter), uCameraDirection) > uCutaway) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 start = position;
  vec3 axis = other - start;
  vec3 point = start + axis * ribbon.y;
  vec3 side = normalize(cross(axis, cameraPosition - point));
  float width = mix(uWidth.x, uWidth.y, ribbon.y);
  point += side * ribbon.x * width;
  gl_Position = projectionMatrix * viewMatrix * vec4(point, 1.0);
}
`;

const SHAFT_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying vec2 vRibbon;
void main() {
  float edge = 1.0 - abs(vRibbon.x);
  float along = (1.0 - vRibbon.y) * smoothstep(0.0, 0.08, vRibbon.y);
  float light = edge * edge * along;
  gl_FragColor = vec4(uColor * light, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates the mesh of the shafts.
 *
 * @param data The shafts.
 * @param unit The hall unit.
 * @param uniforms The uniforms of the cutaway of the hall.
 * @returns The mesh.
 */
export function createShafts(
  data: ShaftData,
  unit: number,
  uniforms: {
    uCenter: { value: Vector2 };
    uCameraDirection: { value: Vector2 };
    uCutaway: { value: number };
  },
): Mesh {
  const count = data.ends.length;
  const positions = new Float32Array(count * 4 * 3);
  const others = new Float32Array(count * 4 * 3);
  const anchors = new Float32Array(count * 4 * 2);
  const ribbons = new Float32Array(count * 4 * 2);
  const index: number[] = [];
  for (const [n, [start, end]] of data.ends.entries()) {
    for (let k = 0; k < 4; k++) {
      const v = n * 4 + k;
      positions.set(start, v * 3);
      others.set(end, v * 3);
      anchors.set([start[0], start[2]], v * 2);
      // Corners: (-1, 0), (1, 0), (1, 1), (-1, 1).
      ribbons.set([k === 0 || k === 3 ? -1 : 1, k < 2 ? 0 : 1], v * 2);
    }
    const b = n * 4;
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('other', new BufferAttribute(others, 3));
  geometry.setAttribute('anchor', new BufferAttribute(anchors, 2));
  geometry.setAttribute('ribbon', new BufferAttribute(ribbons, 2));
  geometry.setIndex(index);
  const material = new ShaderMaterial({
    vertexShader: SHAFT_VERTEX,
    fragmentShader: SHAFT_FRAGMENT,
    uniforms: {
      ...uniforms,
      uWidth: { value: new Vector2(SHAFTS.width[0] * unit, SHAFTS.width[1] * unit) },
      uColor: { value: new Vector3(...SHAFTS.color) },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
  material.allowOverride = false;
  const mesh = new Mesh(geometry, material);
  mesh.name = 'window-shafts';
  mesh.frustumCulled = false;
  return mesh;
}
