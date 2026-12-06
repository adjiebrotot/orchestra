import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';

import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { glslFloat } from './christmas-town-snow.ts';

/**
 * The grain of the snow of the Christmas town (design 4.5, venues): small soft lumps that the
 * shaders add to the slope of the snow, so that the snow shows relief where the light rakes it.
 * One small texture of the slope and the height of the lumps tiles over the snow at two sizes.
 * The code makes the texture at the build of the town, so the first download has no image for it.
 */
export const GRAIN = {
  /** The side of the texture, in texels. */
  size: 128,
  /**
   * The layers of the lumps of the texture: the cells of each layer in the side of the texture,
   * and its weight. Each layer is smooth noise that tiles.
   */
  layers: [
    [4, 0.5],
    [8, 0.3],
    [16, 0.15],
    [32, 0.05],
  ],
  /** The tiles in each meter of the fine size and of the broad size of the grain. */
  tiles: [0.27, 0.105],
  /**
   * The largest slope of the grain at the fine size and at the broad size, as a height for each
   * meter. The slope adds to the slope of the height of the ground, which the light of a place
   * reads.
   */
  slope: [0.12, 0.14],
  /** The change of the tone of the snow with the height of the grain, from the mean. */
  tone: 0.18,
  /**
   * The factor of the shade of the grain on a face that is not the ground: the shade is one minus
   * this factor times the slope of the grain toward the light. It is the factor of the slope of
   * the ground snow (`GROUND.form`).
   */
  form: 3,
  /** The distances in meters at which the grain starts to fade and at which it is gone. */
  fade: [10, 32],
} as const satisfies {
  size: number;
  layers: readonly (readonly [number, number])[];
  tiles: readonly [number, number];
  slope: readonly [number, number];
  tone: number;
  form: number;
  fade: readonly [number, number];
};

/**
 * Makes one layer of smooth noise that tiles: the values of a grid of `cells` by `cells` points,
 * mixed with a smooth curve.
 *
 * @param size The side of the layer, in texels.
 * @param cells The cells of the grid in the side of the layer.
 * @param random The seeded random source.
 * @returns The layer, row by row, with values from 0 to 1.
 */
function noiseLayer(size: number, cells: number, random: () => number): Float32Array {
  const grid = new Float32Array(cells * cells);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = random();
  }
  const layer = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * cells;
    const j0 = Math.floor(v);
    const j1 = (j0 + 1) % cells;
    const fy = v - j0;
    const wy = fy * fy * (3 - 2 * fy);
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells;
      const i0 = Math.floor(u);
      const i1 = (i0 + 1) % cells;
      const fx = u - i0;
      const wx = fx * fx * (3 - 2 * fx);
      const top = grid[j0 * cells + i0]! * (1 - wx) + grid[j0 * cells + i1]! * wx;
      const bottom = grid[j1 * cells + i0]! * (1 - wx) + grid[j1 * cells + i1]! * wx;
      layer[y * size + x] = top * (1 - wy) + bottom * wy;
    }
  }
  return layer;
}

/** The texture of the grain, which the first call makes and the next calls share. */
let grainTexture: DataTexture | null = null;

/**
 * Gives the texture of the snow grain: the slope of the lumps in the channels red (along the
 * texture x) and green (along the texture y), and their height in the channel blue. Each channel
 * holds its value from 0 to 1 around 0.5. The slope uses the full range of the channel, and the
 * shader scales it with {@link GRAIN}.slope. The texture tiles, and it has mipmaps, so that the
 * grain fades to flat snow with the distance.
 *
 * @returns The texture. It lives as long as the page, and a lost context uploads it again.
 */
export function snowGrainTexture(): DataTexture {
  if (grainTexture) {
    return grainTexture;
  }
  const { size, layers } = GRAIN;
  const random = mulberry32(4417);
  const height = new Float32Array(size * size);
  for (const [cells, weight] of layers) {
    const layer = noiseLayer(size, cells, random);
    for (let i = 0; i < layer.length; i++) {
      height[i] = height[i]! + (layer[i]! - 0.5) * weight;
    }
  }
  let steepest = 1e-6;
  let low = Infinity;
  let high = -Infinity;
  const slopes = new Float32Array(size * size * 2);
  for (let y = 0; y < size; y++) {
    const above = ((y + size - 1) % size) * size;
    const row = y * size;
    const below = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const left = (x + size - 1) % size;
      const right = (x + 1) % size;
      const dx = (height[row + right]! - height[row + left]!) / 2;
      const dy = (height[below + x]! - height[above + x]!) / 2;
      slopes[(row + x) * 2] = dx;
      slopes[(row + x) * 2 + 1] = dy;
      steepest = Math.max(steepest, Math.abs(dx), Math.abs(dy));
      low = Math.min(low, height[row + x]!);
      high = Math.max(high, height[row + x]!);
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = Math.round(127.5 + (127.5 * slopes[i * 2]!) / steepest);
    data[i * 4 + 1] = Math.round(127.5 + (127.5 * slopes[i * 2 + 1]!) / steepest);
    data[i * 4 + 2] = Math.round((255 * (height[i]! - low)) / (high - low));
    data[i * 4 + 3] = 255;
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  grainTexture = texture;
  return texture;
}

/**
 * The GLSL of the snow grain. `grainAt()` gives the slope of the grain (xy) and its height from
 * the mean (z) at a place of a plane. The second size is turned by about 37 degrees, so that the
 * repeat of the texture does not show. The slope turns back to the axes of the plane.
 */
export const GRAIN_GLSL = /* glsl */ `
uniform sampler2D uGrain;

// The grain at a place of a plane, with the change of the place over one pixel in x and in y. A
// shader that reads the grain in a branch passes the change that it took out of the branch.
vec3 grainAtGradient(vec2 q, vec2 dx, vec2 dy) {
  vec3 fine = textureGrad(uGrain, q * ${glslFloat(GRAIN.tiles[0])}, dx * ${glslFloat(GRAIN.tiles[0])}, dy * ${glslFloat(GRAIN.tiles[0])}).rgb;
  vec2 turned = vec2(q.x * 0.8 - q.y * 0.6, q.x * 0.6 + q.y * 0.8);
  vec2 turnedX = vec2(dx.x * 0.8 - dx.y * 0.6, dx.x * 0.6 + dx.y * 0.8);
  vec2 turnedY = vec2(dy.x * 0.8 - dy.y * 0.6, dy.x * 0.6 + dy.y * 0.8);
  vec3 broad = textureGrad(uGrain, turned * ${glslFloat(GRAIN.tiles[1])} + 0.37, turnedX * ${glslFloat(GRAIN.tiles[1])}, turnedY * ${glslFloat(GRAIN.tiles[1])}).rgb;
  vec2 broadSlope = broad.rg * 2.0 - 1.0;
  broadSlope = vec2(broadSlope.x * 0.8 + broadSlope.y * 0.6, broadSlope.y * 0.8 - broadSlope.x * 0.6);
  vec2 slope = (fine.rg * 2.0 - 1.0) * ${glslFloat(GRAIN.slope[0])} + broadSlope * ${glslFloat(GRAIN.slope[1])};
  return vec3(slope, (fine.b - 0.5) * 0.6 + (broad.b - 0.5) * 0.4);
}

vec3 grainAt(vec2 q) {
  return grainAtGradient(q, dFdx(q), dFdy(q));
}

// The shade of the grain on a face of snow that is not the ground: a heap, a bank, the rim of
// the stage, a snowman, or a roof. A face that points up takes the grain on the plane of the
// floor, and a side face takes it on a plane that stands. The result is the factor of the color:
// the lumps toward the light are light, and the lumps away from it are in a cold shade.
vec3 grainShade(vec3 world, vec3 normal, vec3 toLight) {
  float up = smoothstep(0.35, 0.8, abs(normal.y));
  vec3 top = grainAt(world.xz);
  vec3 slope = vec3(top.x, 0.0, top.y);
  float tone = top.z;
  if (up < 0.95) {
    bool alongX = abs(normal.x) > abs(normal.z);
    vec3 side = alongX ? grainAt(world.zy) : grainAt(world.xy);
    vec3 sideSlope = alongX ? vec3(0.0, side.y, side.x) : vec3(side.x, side.y, 0.0);
    slope = mix(sideSlope, slope, up);
    tone = mix(side.z, tone, up);
  }
  float fade = 1.0 - smoothstep(${glslFloat(GRAIN.fade[0])}, ${glslFloat(GRAIN.fade[1])}, length(cameraPosition - world));
  float form = clamp(1.0 - ${glslFloat(GRAIN.form)} * dot(slope, toLight) * fade, 0.62, 1.45);
  vec3 shade = vec3(form);
  shade *= mix(vec3(1.0), vec3(0.8, 0.9, 1.3), clamp(1.6 * (1.0 - form), 0.0, 1.0));
  shade *= mix(vec3(1.0), vec3(1.08, 1.0, 0.9), clamp(2.0 * (form - 1.0), 0.0, 1.0));
  return shade * (1.0 + ${glslFloat(GRAIN.tone)} * tone * fade);
}
`;

/**
 * The GLSL of the glints of the snow: tiny ice crystals that flash when the view meets their
 * facets. Two grids of directions hold the crystals, a coarse one and a fine one. Near a lamp or a
 * window the crystals are warm, they flash faster, and more of them show, so that the snow
 * twinkles where the light falls on it, with no move of the camera. The glints fade with the
 * distance, so that they do not shimmer far away. `snowGlints()` gives the color to add.
 */
export const GLINT_GLSL = /* glsl */ `
uniform float uTime;

float glintHash(vec2 i) {
  i = mod(i, 289.0);
  float a = mod((i.x * 34.0 + 1.0) * i.x, 289.0) + i.y;
  return mod((a * 34.0 + 1.0) * a, 289.0) / 289.0;
}

// One grid of crystals on a plane: a share of its cells holds a crystal, with a facet of its own.
vec3 glintLayer(vec2 p, vec3 view, float cells, float share, float size, float lamp, float lit) {
  vec2 grid = p * cells;
  vec2 cell = floor(grid);
  float seed = glintHash(cell * 1.37 + cells);
  if (seed < 1.0 - share * (1.0 + 2.0 * lamp)) {
    return vec3(0.0);
  }
  vec2 spot = cell + 0.5 + (vec2(glintHash(cell + 2.0), glintHash(cell + 5.0)) - 0.5) * 0.6;
  float dot1 = smoothstep(size, 0.0, length(grid - spot));
  vec3 facet = normalize(vec3(glintHash(cell + 7.0) - 0.5, 0.9, glintHash(cell + 9.0) - 0.5));
  float flash = pow(max(0.0, sin(dot(view, facet) * 60.0 + seed * 400.0 + uTime * (0.6 + 2.0 * lamp * (0.5 + seed)))), 24.0);
  vec3 tint = mix(vec3(1.5, 1.55, 1.75), vec3(2.8, 1.9, 1.1), clamp(lamp * 1.5, 0.0, 1.0));
  return tint * dot1 * flash * (0.25 + 0.75 * lit + 1.2 * lamp);
}

// The glints at a place of a flat plane, to add to the color. The light of the place is lit, from
// 0 to 1, the share of the lamps in it is lamp, and near fades the glints with the distance.
vec3 snowGlints(vec2 p, vec3 view, float lit, float lamp, float near) {
  if (near <= 0.0) {
    return vec3(0.0);
  }
  vec3 sum = glintLayer(p, view, 16.0, 0.045, 0.14, lamp, lit);
  sum += glintLayer(p + 3.7, view, 41.0, 0.035, 0.2, lamp, lit) * 0.6 * smoothstep(0.0, 1.0, near * near);
  return sum * near;
}
`;
