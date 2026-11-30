import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { Triangles, lightAt, mix, randomOf } from './christmas-town-mesh.ts';
import type { Bake } from './christmas-town-mesh.ts';

/**
 * The land of the Christmas town (design 4.5, venues): the ground of the square and the far
 * land at the far plane, with their shaders.
 */

/**
 * Builds the ground of the square: rings from the stage out, flat, with the baked light of the
 * sky, the stage, the great tree, the lamps, the stalls, and the windows. The colors hold the
 * light alone, and the shader gives the stones and the snow.
 *
 * @param radius The radius of the ground, in meters.
 * @param floor The y of the ground.
 * @param bake The lights of the bake.
 * @returns The geometry, with an index and smooth colors.
 */
export function groundGeometry(radius: number, floor: number, bake: Bake): BufferGeometry {
  const rings = 64;
  const segments = 144;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const random = randomOf(31);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = radius * t * t * 0.92 + radius * 0.08 * t;
    for (let k = 0; k < segments; k++) {
      const a = ((k + (i % 2) * 0.5) / segments) * Math.PI * 2;
      const jitter = i > 0 && i < rings ? (random() - 0.5) * (radius / rings) * 0.6 : 0;
      const x = Math.sin(a) * (r + jitter);
      const z = Math.cos(a) * (r + jitter);
      const light = lightAt(bake, [x, floor, z], [0, 1, 0]);
      positions.push(x, floor, z);
      colors.push(...light);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < segments; k++) {
      const a = i * segments + k;
      const b = i * segments + ((k + 1) % segments);
      const c = (i + 1) * segments + k;
      const d = (i + 1) * segments + ((k + 1) % segments);
      if (i % 2 === 0) {
        index.push(a, c, b, b, c, d);
      } else {
        index.push(a, c, d, a, d, b);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(index);
  return geometry;
}

/** One range of far mountains: its lowest and highest ridge, its seed, and its colors. */
interface FarRange {
  readonly base: number;
  readonly peak: number;
  readonly seed: number;
  readonly color: Rgb;
  readonly snow: Rgb;
}

/**
 * Builds the far land in directions from the camera: two ranges of mountains with snow on their
 * upper faces, and a dark band of far pines on the horizon. The shader puts each point at the far
 * plane, so the land has no parallax and the far plane does not cut it.
 *
 * @returns The geometry, with no index.
 */
export function farGeometry(): BufferGeometry {
  const list = new Triangles();
  const random = randomOf(4242);
  const ranges: readonly FarRange[] = [
    { base: 0.03, peak: 0.13, seed: 3.1, color: [0.03, 0.034, 0.075], snow: [0.11, 0.12, 0.2] },
    { base: 0.012, peak: 0.07, seed: 7.7, color: [0.014, 0.017, 0.04], snow: [0.06, 0.068, 0.12] },
  ];
  const n = 144;
  for (const range of ranges) {
    const heights: number[] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const ridge =
        Math.abs(Math.sin(a * 3 + range.seed)) * 0.5 +
        Math.abs(Math.sin(a * 7.3 + range.seed * 2.1)) * 0.3 +
        Math.abs(Math.sin(a * 17.1 + range.seed * 0.7)) * 0.2;
      heights.push(range.base + (range.peak - range.base) * ridge ** 1.6 * (0.85 + 0.3 * random()));
    }
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      const h0 = heights[k]!;
      const h1 = heights[k + 1]!;
      const top0: Vec3 = [Math.sin(a0), h0, -Math.cos(a0)];
      const top1: Vec3 = [Math.sin(a1), h1, -Math.cos(a1)];
      const low0: Vec3 = [Math.sin(a0), -0.2, -Math.cos(a0)];
      const low1: Vec3 = [Math.sin(a1), -0.2, -Math.cos(a1)];
      const mid0: Vec3 = [top0[0], h0 - 0.025 - 0.02 * random(), top0[2]];
      const mid1: Vec3 = [top1[0], h1 - 0.025 - 0.02 * random(), top1[2]];
      const snowy = h0 + h1 > range.base * 2 + (range.peak - range.base) * 0.7;
      const cap = snowy ? range.snow : mix(range.color, range.snow, 0.3);
      // The left half of each face takes the light of the sunset glow, the right half the shade.
      const lit = mix(cap, range.color, k % 2 === 0 ? 0.15 : 0.55);
      list.add(mid0, top1, top0, lit);
      list.add(mid0, mid1, top1, mix(lit, range.color, 0.3));
      list.add(low0, mid1, mid0, range.color);
      list.add(low0, low1, mid1, range.color);
    }
  }
  // The far pines: a dense band of thin dark triangles on the horizon.
  for (let k = 0; k < 900; k++) {
    const a = random() * Math.PI * 2;
    const w = 0.004 + 0.004 * random();
    const h = 0.012 + 0.03 * random() ** 2;
    const x = Math.sin(a);
    const z = -Math.cos(a);
    const tx = Math.cos(a) * w;
    const tz = Math.sin(a) * w;
    const base = -0.01 + 0.006 * random();
    const tone = mix([0.006, 0.009, 0.018], [0.02, 0.026, 0.05], random() * 0.5);
    list.add([x - tx, base, z - tz], [x + tx, base, z + tz], [x, base + h, z], tone);
    list.add(
      [x - tx, base - 0.2, z - tz],
      [x + tx, base - 0.2, z + tz],
      [x + tx, base, z + tz],
      tone,
    );
    list.add([x - tx, base - 0.2, z - tz], [x + tx, base, z + tz], [x - tx, base, z - tz], tone);
  }
  return list.geometry();
}

export const LAND_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

// The ground of the square: cobblestones in rows with a half offset and snow in their gaps, and
// patches of snow, more toward the edges of the square and less on its trodden middle. Far from
// the camera, the stones fade to their mean, so they do not shimmer. The snow glitters: a few
// cells of a fine grid hold a crystal, which flashes when the view meets its facet.
export const GROUND_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uHalf;
varying vec3 vColor;
varying vec3 vWorld;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 size = vec2(0.24, 0.17);
  float row = floor(p.y / size.y);
  vec2 q = vec2(p.x / size.x + 0.5 * mod(row, 2.0), p.y / size.y);
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  vec2 e = abs(f) - vec2(0.33, 0.29);
  float dist = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.1;
  float aa = fwidth(dist) * 1.5 + 1e-4;
  float stone = 1.0 - smoothstep(-aa, aa, dist);
  float fine = clamp(1.6 - fwidth(q.x) * 3.0, 0.0, 1.0);
  float tone = hash2(id + vec2(row * 7.0, 3.0));
  vec3 rock = mix(vec3(0.16, 0.15, 0.145), vec3(0.3, 0.26, 0.22), tone) * (0.85 + 0.3 * hash2(id * 1.7 + 11.0));
  // A stone is lighter in its middle, as its round top catches the light.
  rock *= 0.8 + 0.35 * (1.0 - smoothstep(0.0, 0.45, length(f)));
  vec3 gap = vec3(0.05, 0.05, 0.06);
  vec3 stones = mix(vec3(0.17, 0.155, 0.14), mix(gap, rock, stone), fine);
  vec3 snow = vec3(0.62, 0.7, 0.86);
  float rim = max(abs(p.x), abs(p.y)) - uHalf;
  float bias = clamp(rim * 0.035, -0.16, 0.3);
  float n = noise(p * 0.35) * 0.55 + noise(p * 1.3) * 0.3 + noise(p * 5.0) * 0.15;
  float cover = smoothstep(0.44, 0.62, n + bias);
  // A dust of snow stays in the joints, and on the stones near a patch.
  stones = mix(stones, snow * 0.8, (1.0 - stone) * 0.35 * fine + cover * 0.25);
  vec3 color = vColor * mix(stones, snow, cover * cover * (3.0 - 2.0 * cover));
  vec3 grid = vWorld * vec3(14.0, 4.0, 14.0);
  vec3 cell = floor(grid);
  float seed = hash(cell);
  float near = 1.0 - smoothstep(10.0, 34.0, length(cameraPosition - vWorld));
  if (seed > 0.93 && near > 0.0 && cover > 0.5) {
    vec3 spot = cell + 0.5 + (vec3(hash(cell + 2.3), 0.0, hash(cell + 4.1)) - 0.5) * 0.7;
    vec2 off = (grid - spot).xz;
    float dot1 = smoothstep(0.12, 0.0, length(off));
    vec3 view = normalize(cameraPosition - vWorld);
    vec3 facet = normalize(vec3(hash(cell + 7.0) - 0.5, 0.9, hash(cell + 9.0) - 0.5));
    float flash = pow(max(0.0, sin(dot(view, facet) * 60.0 + seed * 400.0 + uTime * 0.6)), 24.0);
    float lit = clamp(dot(vColor, vec3(0.3, 0.6, 0.1)) * 3.0, 0.0, 1.0);
    color += vec3(2.6, 2.7, 3.0) * dot1 * flash * near * (0.25 + 0.75 * lit);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;
