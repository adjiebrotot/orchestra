import { BufferAttribute, BufferGeometry } from 'three';

import type { Vec3 } from '../models/tuples.ts';

/**
 * The contact shade of the Christmas town (design 4.5, venues): a soft dark shade on the ground
 * under each part that stands on it, such as a cottage, a lamp post, or a snowman. The ground has
 * no shadow map, so with no shade the parts seem to float.
 */

/** The values of the contact shade. */
export const SHADE = {
  /** The height of a shade above the ground, in meters, so that the two do not fight for depth. */
  lift: 0.012,
  /** The linear color of the shade: the dark violet of the snow in shade. */
  color: [0.01, 0.008, 0.022],
} as const;

/** The shade of one part on the ground: around a box, or around a point for a round part. */
export interface Shade {
  /** The middle of the part on the ground. */
  readonly at: Vec3;
  /** The half width and the half depth of the box of the part, or zeros for a round shade. */
  readonly half: readonly [number, number];
  /** The turn of the box about the up axis, in radians. */
  readonly turn: number;
  /** How far the shade reaches past the box, in meters: the radius of a round shade. */
  readonly reach: number;
  /** The strength of the shade at the box, from 0 to 1. */
  readonly strength: number;
  /**
   * The anchor of the building of the shade for the cutaway of the square: x, z, and the radius of
   * the footprint. Null for a part that stays in the view.
   */
  readonly anchor: Vec3 | null;
}

/**
 * Gives a round shade under a part that stays in the view.
 *
 * @param at The middle of the part on the ground.
 * @param radius The radius of the shade, in meters.
 * @param strength The strength of the shade at its middle, from 0 to 1.
 * @returns The shade.
 */
export function roundShade(at: Vec3, radius: number, strength: number): Shade {
  return { at, half: [0, 0], turn: 0, reach: radius, strength, anchor: null };
}

/**
 * Makes the geometry of a list of shades: one flat quad for each shade, with the place of each
 * corner in the frame of its box.
 *
 * @param shades The shades.
 * @returns The geometry, with an index.
 */
export function shadeGeometry(shades: readonly Shade[]): BufferGeometry {
  const positions: number[] = [];
  const places: number[] = [];
  const boxes: number[] = [];
  const anchors: number[] = [];
  const index: number[] = [];
  for (const [i, shade] of shades.entries()) {
    const [hx, hz] = shade.half;
    const cos = Math.cos(shade.turn);
    const sin = Math.sin(shade.turn);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const u = sx * (hx + shade.reach);
      const v = sz * (hz + shade.reach);
      positions.push(
        shade.at[0] + u * cos - v * sin,
        shade.at[1] + SHADE.lift,
        shade.at[2] + u * sin + v * cos,
      );
      places.push(u, v);
      boxes.push(hx, hz, shade.reach, shade.strength);
      // A radius below 0 marks a shade with no anchor.
      anchors.push(...(shade.anchor ?? [0, 0, -1]));
    }
    index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('place', new BufferAttribute(new Float32Array(places), 2));
  geometry.setAttribute('box', new BufferAttribute(new Float32Array(boxes), 4));
  geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Gives the vertex shader of the shade. The shade of a building leaves the view with its
 * building.
 *
 * @param cutaway The GLSL code of the cutaway of the square, with the function `cutAway`.
 * @returns The shader.
 */
export function shadeVertex(cutaway: string): string {
  return /* glsl */ `
attribute vec2 place;
attribute vec4 box;
attribute vec3 anchor;
${cutaway}
varying vec2 vPlace;
varying vec4 vBox;
void main() {
  vPlace = place;
  vBox = box;
  if (anchor.z >= 0.0 && cutAway(anchor)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;
}

// The shade is full at the box of the part and fades to nothing at its reach, with a soft curve.
export const SHADE_FRAGMENT = /* glsl */ `
uniform vec3 uShade;
varying vec2 vPlace;
varying vec4 vBox;
void main() {
  vec2 e = abs(vPlace) - vBox.xy;
  float distance = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
  float near = clamp(1.0 - distance / vBox.z, 0.0, 1.0);
  gl_FragColor = vec4(uShade, vBox.w * near * near * (3.0 - 2.0 * near));
  #include <colorspace_fragment>
}
`;
