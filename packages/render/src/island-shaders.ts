import { ISLAND_BUILDINGS } from './island-buildings.ts';
import { ISLAND_LAND, beachRise } from './island-land.ts';
import { FROND_LEAFLETS, SUN, SUN_DIRECTION } from './island-mesh.ts';
import { ISLAND_WOOD, ISLAND_WOOD_GLSL } from './island-wood.ts';
import { NOISE_SLOPE_GLSL, VALUE_NOISE_GLSL } from './noise-glsl.ts';
import { glslVector } from './stage.ts';
import { SEE_FRAGMENT_HEAD, SEE_VERTEX_BODY, SEE_VERTEX_HEAD } from './see-through.ts';

/**
 * The shaders of the sunny island (design 4.5, venues). The colors are linear light before the
 * tone mapping of the post effects. AgX takes the saturation from bright colors, so a saturated
 * blue or green has almost no red.
 */
export const ISLAND_WATER = {
  /** The largest lift of the water at the shore, in meters: the water runs up the sand and back. */
  swash: 0.1,
  /** The speed of the phase of the swash, in radians each second: one run in about 10 seconds. */
  swashRate: 0.6,
  /**
   * The width of the band of wet sand at the foot of the beach that stays wet in a lull, as a share
   * of the reach of the swash.
   */
  wetFoot: 0.85,
  /** The cover of the thin line of old foam at the top of the last runs of the swash. */
  oldFoam: 0.5,
  /**
   * The distance between two rollers that come in to the shore, in meters. One roller reaches the
   * shore at the start of each run of the swash.
   */
  rollerLength: 5,
  /** The depth of the middle of the lagoon, in meters. */
  lagoon: 4.6,
  /**
   * The reef around the lagoon: the distance of its crest from the shore as a part of the island
   * unit `u`, the width of its flat, and the depth of the water over its crest, in meters.
   */
  reef: { distance: 5, width: 6, depth: 0.7 },
  /** The share of the light that one meter of water takes, for red, green, and blue. */
  absorb: [0.9, 0.15, 0.075],
  /** The color that deep water scatters back, in linear values. */
  scatter: [0.0, 0.2, 0.72],
  /** The color of the open sea far from the shore, in linear values. */
  deep: [0.003, 0.085, 0.5],
} as const;

/**
 * Gives a GLSL number.
 *
 * @param x The number.
 * @returns The GLSL text, with a decimal point.
 */
function floatOf(x: number): string {
  return x.toFixed(5);
}

/** The height of the top of the beach above the still water, in meters. */
const BEACH_HEIGHT = ISLAND_LAND.waterDrop + ISLAND_LAND.beach.top;

/**
 * Calculates the distance that the water runs up the beach at its largest lift.
 *
 * @returns The distance from the still shore, in meters.
 */
function swashReach(): number {
  let low = 0;
  let high = 8;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (BEACH_HEIGHT * beachRise(mid) < ISLAND_WATER.swash) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return (low + high) / 2;
}

/**
 * The GLSL constants of the sun of the island, which all parts share: its direction, its light, the
 * light of the sky, and the wind.
 */
export const SUN_GLSL = /* glsl */ `
const vec3 SUN_DIR = ${glslVector(SUN_DIRECTION)};
const vec3 SUN_LIGHT = ${glslVector(SUN.light)};
const vec3 SKY_LIGHT = ${glslVector(SUN.sky)};
const float SUN_SHADE = ${floatOf(SUN.shade)};
const vec2 SUN_RUN = ${glslVector([SUN_DIRECTION[0] / SUN_DIRECTION[1], SUN_DIRECTION[2] / SUN_DIRECTION[1]])};
const vec2 WIND = vec2(0.35, 0.94);
`;

/**
 * The GLSL of a hash and of a value noise, which the ground, the sea, the near parts, and the deck
 * of the stage share, with `noiseSlope()` for the ripples of the water and the heaps of the sand.
 */
export const NOISE_GLSL = `${VALUE_NOISE_GLSL}${NOISE_SLOPE_GLSL}`;

/**
 * The GLSL of the color of the sky in a direction: a deep blue at the zenith, a thin band of bright
 * haze at the horizon, and a warm glow around the sun. Below the horizon, the far sea.
 */
const SKY_GLSL = /* glsl */ `
const vec3 ZENITH = vec3(0.002, 0.04, 0.82);
const vec3 UPPER = vec3(0.006, 0.15, 1.12);
const vec3 LOWER = vec3(0.025, 0.33, 1.3);
const vec3 HORIZON = vec3(0.86, 1.3, 2.0);
const vec3 FAR_SEA = vec3(0.008, 0.15, 0.74);

vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 color = mix(UPPER, ZENITH, smoothstep(0.25, 0.95, h));
  color = mix(LOWER, color, smoothstep(0.02, 0.3, h));
  color = mix(color, HORIZON, exp(-h * 38.0));
  float sun = max(0.0, dot(d, SUN_DIR));
  color += vec3(1.1, 0.85, 0.5) * pow(sun, 10.0) * 0.6 + vec3(0.6, 0.5, 0.35) * pow(sun, 3.0) * 0.25;
  if (d.y < 0.0) {
    color = mix(HORIZON * 0.92, FAR_SEA, smoothstep(0.0, -0.008, d.y));
  }
  return color;
}
`;

/**
 * The GLSL of the shadow map (`scene/island-shadow.ts`). The uniform uShadowFrame holds the least
 * x and z of the map, one divided by its side, and the height of its plane. A point above or below
 * the plane reads the map where the ray of the sun through the point meets the plane. The shadow
 * of the leaves moves with the wind, as the leaves do.
 */
export const SHADOW_GLSL = /* glsl */ `
uniform sampler2D uShadow;
uniform vec4 uShadowFrame;

// Gives the shadows at a point: of the still low parts (x), of the leaves (y), of the still tall
// parts (z), and the contact shade at the foot of a part (w).
vec4 shadowsAt(vec3 world, float time) {
  vec2 q = world.xz + (uShadowFrame.w - world.y) * SUN_RUN;
  vec4 still = texture2D(uShadow, (q - uShadowFrame.xy) * uShadowFrame.z);
  float phase = noise(q * 0.2) * 6.2832;
  float t = time + phase;
  float gust = 0.6 + 0.4 * sin(time * 0.31 + phase * 0.3);
  float bend = (0.12 * sin(t * 1.25) + 0.05 * sin(t * 2.9 + 1.3)) * gust * 0.6;
  float leaves = texture2D(uShadow, (q - WIND * bend - uShadowFrame.xy) * uShadowFrame.z).g;
  float contact = texture2D(uShadow, (world.xz - uShadowFrame.xy) * uShadowFrame.z).a;
  return vec4(still.r, leaves, still.b, contact);
}

// Gives the share of the sun that reaches a point, from the shadows of all parts.
float sunShare(vec4 shadows) {
  return (1.0 - shadows.x) * (1.0 - shadows.z) * (1.0 - 0.9 * shadows.y);
}
`;

/**
 * The GLSL of the sand, which the ground and the bed of the sea share. `sandNoise()` gives two
 * soft noises at a point, and the color and the tilt of the sand use them again.
 */
const SAND_GLSL = /* glsl */ `
const vec3 SAND_DARK = vec3(0.42, 0.315, 0.185);
const vec3 SAND_LIGHT = vec3(0.56, 0.44, 0.275);
const vec3 DAMP_SAND = vec3(0.73, 0.71, 0.67);
const vec3 WET_SAND = vec3(0.45, 0.405, 0.34);

// Gives the two soft noises of the sand: patches of some meters (x), and of about one meter (y).
vec2 sandNoise(vec2 p) {
  return vec2(noise(p * 0.18), noise(p * 0.7 + 3.0));
}

// Gives a smooth noise that repeats each period cells, with no seam: the cell numbers wrap, so
// the hash stays exact far from the origin.
float tileNoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, period);
  vec2 b = mod(i + 1.0, period);
  return mix(mix(hash2(a), hash2(vec2(b.x, a.y)), f.x), mix(hash2(vec2(a.x, b.y)), hash2(b), f.x), f.y);
}

// Gives the color of dry sand: golden coral sand with soft patches, a mottle of some centimeters,
// and fine grains near the camera. The grains are smooth noises of two sizes, so no block of one
// grain shows when the camera is close. They fade where a grain is smaller than a pixel.
vec3 sandColor(vec2 p, float px, vec2 soft) {
  float spots = soft.x * 0.6 + soft.y * 0.4;
  float mottle = mix(0.5, noise(p * 31.0), 1.0 - smoothstep(0.012, 0.06, px));
  float grain = 0.5;
  if (px < 0.012) {
    float fine = tileNoise(p * 380.0, 256.0) * 0.45 + tileNoise(p * 131.0 + 5.0, 256.0) * 0.35 + tileNoise(p * 47.0 + 9.0, 256.0) * 0.2;
    grain = mix(0.5, fine, 1.0 - smoothstep(0.003, 0.012, px));
  }
  return mix(SAND_DARK, SAND_LIGHT, spots) * (0.82 + 0.12 * mottle + 0.24 * grain);
}

// Gives the tilt of the sand: ripples of the wind a quarter of a meter apart, in patches, low
// heaps of loose sand, and long soft waves two meters apart. Far from the camera, each pattern
// fades.
vec2 sandTilt(vec2 p, float px, vec2 soft) {
  float warp = soft.x * 9.0 + soft.y * 2.5;
  float patches = smoothstep(0.3, 0.62, soft.x * 0.5 + noise(p * 0.33 + 9.0) * 0.5);
  vec2 across = vec2(0.27, 0.96);
  vec2 tilt = across * cos(dot(p, across) * 24.0 + warp) * 0.16 * (0.2 + 0.8 * patches) * (1.0 - smoothstep(0.02, 0.08, px));
  vec2 along = vec2(-0.5, 0.86);
  tilt += along * cos(dot(p, along) * 3.1 + warp * 0.4) * 0.07 * (1.0 - smoothstep(0.15, 0.6, px));
  if (px < 0.3) {
    tilt += (noiseSlope(p * 2.1).xy * 0.11 + noiseSlope(p * 6.3 + 11.0).xy * 0.06) * (1.0 - smoothstep(0.08, 0.3, px));
  }
  return tilt;
}
`;

/**
 * The GLSL of the shore: the distance to the shore (`shoreDistance()` of `scene/island-land.ts`),
 * the height of the beach at a distance from the still shore (`beachRise()`), the swash, its
 * foam, and the net of light on the bed. The ground and the sea calculate the swash at a point
 * with the same rules, so the edge of the water is the same line on both.
 */
const SHORE_GLSL = /* glsl */ `
const float BEACH_HEIGHT = ${floatOf(BEACH_HEIGHT)};
const float SWASH = ${floatOf(ISLAND_WATER.swash)};
const float SWASH_RATE = ${floatOf(ISLAND_WATER.swashRate)};
const float SWASH_REACH = ${floatOf(swashReach())};
const float WET_FOOT = ${floatOf(ISLAND_WATER.wetFoot)};
const float OLD_FOAM = ${floatOf(ISLAND_WATER.oldFoam)};
const float ROLLER_LENGTH = ${floatOf(ISLAND_WATER.rollerLength)};
const float BED_SLOPE = ${floatOf(ISLAND_LAND.seabed.slope)};
const vec3 ABSORB = ${glslVector(ISLAND_WATER.absorb)};
const vec3 FOAM = vec3(2.5, 2.6, 2.6);
// The share of the sky that a film of water on the sand shows at a grazing view, and the share
// that the shallows show. The shallows keep it weaker, so that the bed shows through them.
const float SHEEN = 0.5;
const float SHALLOW_SHEEN = 0.42;

uniform vec4 uIsle;
uniform vec4 uPoint;
uniform vec3 uSpit;

float smoothMin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// Gives the signed distance from a point to the shore, negative on the land: the rule of
// shoreDistance() of scene/island-land.ts. The uniform uIsle holds the middle of the island (x, z)
// and its radii, uPoint holds the rocky point (x, z, radius) and the island unit divided by 9, and
// uSpit holds the root of the spit (x, z) and its half width. The distance at a vertex is exact,
// and a face of the ground or of the sea is too large to give it between its corners.
float shoreAt(vec2 q) {
  vec2 d = q - uIsle.xy;
  float r = max(length(d), 1e-4);
  vec2 u = d / r;
  float phi = atan(d.x, d.y);
  float edge = inversesqrt(u.x * u.x / (uIsle.z * uIsle.z) + u.y * u.y / (uIsle.w * uIsle.w));
  float wave = uPoint.w * (0.45 * sin(3.0 * phi + 0.7) + 0.3 * sin(5.0 * phi + 2.1) + 0.18 * sin(11.0 * phi));
  float back = max(0.0, -u.y);
  back *= back;
  float ellipse = r - edge - wave * (1.0 - 0.8 * back * back);
  vec2 e = q - uPoint.xy;
  float point = length(e) - uPoint.z - 0.4 * uPoint.w * sin(atan(e.x, e.y) * 4.0);
  vec2 axis = uPoint.xy - uSpit.xy;
  vec2 f = q - uSpit.xy;
  float t = clamp(dot(f, axis) / dot(axis, axis), 0.0, 1.0);
  float spit = length(f - axis * t) - uSpit.z * (1.0 - 0.35 * sin(3.14159 * t));
  return smoothMin(smoothMin(ellipse, spit, 4.0 * uPoint.w), point, 3.0 * uPoint.w);
}

float beachHeight(float inland) {
  float reach = inland * (inland + ${floatOf(ISLAND_LAND.beach.flat[0])}) / (inland + ${floatOf(ISLAND_LAND.beach.flat[1])});
  return BEACH_HEIGHT * (1.0 - exp(-reach / ${floatOf(ISLAND_LAND.beach.run)}));
}

// Gives the swash of a phase: the lift of the water (x), the share of its rise (y: 1 while the water
// runs up), the largest lift of this run (z), and the phase (w). The water runs up fast and goes back
// slowly. The runs come in sets: some big runs, then some small ones.
vec4 swashOf(float phase) {
  float set = 0.5 + 0.5 * sin(phase * 0.2 + 1.0 + 0.8 * sin(phase * 0.071));
  float peak = SWASH * (0.34 + 0.66 * set * set * (3.0 - 2.0 * set)) * (0.92 + 0.08 * sin(phase * 1.9));
  float turn = phase + 0.6 * sin(phase);
  return vec4(peak * (0.5 + 0.5 * sin(turn)), smoothstep(-0.35, 0.35, cos(turn)), peak, phase);
}

// Gives the phase of the swash at a point: it changes along the shore, so the water comes in lobes.
float swashBase(vec2 p) {
  return p.x * 0.09 - p.y * 0.06 + 2.2 * noise(p * 0.21);
}

// Gives the swash at a point of the shore.
vec4 swash(vec2 p, float time) {
  return swashOf(time * SWASH_RATE + swashBase(p));
}

// Gives the highest lift of the water at a point in the last runs. The sand stays wet to this
// height, and it dries slowly.
float swashMemory(vec2 p, float time) {
  float base = swashBase(p) + time * SWASH_RATE;
  float high = 0.0;
  for (int i = 0; i < 5; i++) {
    float lag = float(i);
    high = max(high, swashOf(base - lag * 1.55).x * (1.0 - 0.13 * lag));
  }
  return high;
}

// Gives one layer of the web of caustics: thin bright lines that cross and merge, which repeat
// each unit of the coordinate. Four turns of a sum of waves bend the lines.
float causticWeb(vec2 uv, float t) {
  vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
  vec2 i = p;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - 3.5 / float(n + 1));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / 0.006), p.y / (cos(i.y + tt) / 0.006)));
  }
  c = 1.17 - pow(c / 4.0, 1.4);
  return pow(abs(c), 8.0);
}

// Gives the web of bright lines that the ripples throw on the bed of the sea: two layers of
// different size and direction that move against each other, so that no tile shows.
float lightNet(vec2 q, float t) {
  float a = causticWeb(q * 0.44, t * 0.9);
  float b = causticWeb(mat2(0.8, 0.6, -0.6, 0.8) * q * 0.31 + 3.3, t * 0.7 + 11.0);
  return min(a * 0.8 + b * 0.55, 2.0);
}

// Gives the net of light on the bed under water of a depth. The net is weak in a thin film and in
// deep water.
float bedNet(vec2 bed, float depth, float time) {
  return lightNet(bed * 1.9, time * 0.55) * exp(-depth * 0.3) * smoothstep(0.02, 0.4, depth);
}

// Gives the distance to the nearest line of the lace of the foam, in units of the noise: thin
// lines around open cells, which drift slowly. The two nets of lines turn against each other, so
// that the lace does not show the grid of the noise.
float foamLine(vec2 p, float time) {
  vec2 q = p + 0.45 * vec2(noise(p * 1.4 + time * 0.05), noise(p * 1.4 + 7.3 - time * 0.04));
  float a = abs(noise(mat2(0.866, 0.5, -0.5, 0.866) * q * 7.0 + vec2(time * 0.04, 0.0)) - 0.5);
  float b = abs(noise(mat2(0.391, -0.921, 0.921, 0.391) * q * 16.0 + 3.7 - vec2(0.0, time * 0.05)) - 0.5);
  return min(a, b * 1.5);
}

// Gives the cover of the lace for a width of its lines and a width of their soft edge. A wide
// line closes the cells. Where a cell is smaller than a pixel, the lace turns into an even veil.
float foamLace(float line, float width, float soft, float px) {
  float lace = 1.0 - smoothstep(width, width + soft + px * 7.0, line);
  return mix(lace, clamp((width + soft * 0.5) * 3.0, 0.0, 1.0), smoothstep(0.05, 0.2, px));
}

// Gives the foam of the swash from the depth of the film of water on the sand: a bright line at
// the front of the water while it runs up, and behind it a lace that gets thin and open. The foam
// stays on the sand and fades while the water goes back.
float swashFoam(float line, float film, float rise, float px) {
  float edge = 0.0015 + px * 0.07;
  float wet = smoothstep(-edge, 0.0, film);
  float behind = clamp(film / 0.04, 0.0, 1.0);
  float front = 1.0 - smoothstep(0.001, 0.003 + edge, film);
  float lace = foamLace(line, mix(0.05, 0.004, pow(behind, 0.4)), 0.015, px) * (1.0 - behind);
  return wet * clamp(front * (0.2 + 0.8 * rise) + lace * (0.35 + 0.5 * rise), 0.0, 1.0);
}
`;

/**
 * The GLSL of the waves of the sea, which its vertex shader and its fragment shader share. The
 * vertex shader lifts the faces, and the fragment shader takes the slope for the light.
 */
const WAVES_GLSL = /* glsl */ `
// Gives the swell at a point: its slope (x, y) and its height (z). Five waves of other directions
// and lengths add up. The small ones have sharp crests and wide troughs, as the waves of the wind.
// The swell grows from the shore out over a few meters, so that the shore line stays calm, and it
// fades far out.
vec3 swellAt(vec2 p, float s, float time) {
  vec2 k1 = vec2(0.21, 0.33);
  vec2 k2 = vec2(-0.37, 0.18);
  vec2 k3 = vec2(0.62, -0.51);
  vec2 k4 = vec2(-0.14, -0.5);
  vec2 k5 = vec2(0.9, 0.35);
  float a1 = dot(p, k1) - time * 0.9;
  float a2 = dot(p, k2) - time * 1.25 + 1.7;
  float a3 = dot(p, k3) - time * 1.7 + 0.4;
  float a4 = dot(p, k4) - time * 1.0 + 5.1;
  float a5 = dot(p, k5) - time * 1.5 + 2.3;
  float e2 = exp(sin(a2) - 1.0);
  float e3 = exp(sin(a3) - 1.0);
  float e4 = exp(sin(a4) - 1.0);
  float e5 = exp(sin(a5) - 1.0);
  vec2 slope = k1 * cos(a1) * 0.11 + k2 * cos(a2) * e2 * 0.07 + k3 * cos(a3) * e3 * 0.04 + k4 * cos(a4) * e4 * 0.045 + k5 * cos(a5) * e5 * 0.026;
  float height = sin(a1) * 0.11 + e2 * 0.07 + e3 * 0.04 + e4 * 0.045 + e5 * 0.026 - 0.0844;
  return vec3(slope, height) * (1.0 - smoothstep(30.0, 140.0, s)) * smoothstep(-0.5, 4.0, s);
}

// Gives a roller at a distance from the shore: its height (x), its slope along the distance (y),
// and its crest (z: 1 at the top). The rollers are low waves with a narrow crest, which come in
// along the shore and grow before the sand. The phase of the swash moves them, so one roller
// reaches the shore at the start of each run.
vec3 rollerAt(float s, float phase, float peak) {
  float angle = 6.2832 * s / ROLLER_LENGTH + phase + 2.64;
  float crest = 0.5 + 0.5 * sin(angle);
  float size = (0.025 + 0.07 * peak / SWASH) * smoothstep(0.2, 2.0, s) * (1.0 - smoothstep(6.0, 15.0, s));
  return vec3(crest * crest * size, crest * cos(angle) * size * 6.2832 / ROLLER_LENGTH, crest);
}
`;

/**
 * The GLSL of the leaf patterns: the same rules as `frondCover()`, `bladeCover()`, and
 * `bananaCover()` of `scene/island-mesh.ts`, so that the shadow of a leaf has its outline. Each
 * function gives a positive value inside the leaf.
 */
const LEAF_GLSL = /* glsl */ `
float wave(float x) {
  return 1.0 - abs(fract(x) * 2.0 - 1.0);
}

float frondCover(vec2 uv, out float leaflet) {
  float a = abs(uv.x);
  float s = uv.y * ${floatOf(FROND_LEAFLETS)} - a * 2.6;
  float id = floor(s);
  float w = abs(s - id - 0.5) * 2.0;
  float size = 0.7 + 0.3 * wave(id * 0.37);
  float taper = 1.0 - a / size;
  leaflet = id + (uv.x > 0.0 ? 0.5 : 0.0);
  return max(0.06 - a, 0.92 * sqrt(max(taper, 0.0)) - w - (taper < 0.0 ? 1.0 : 0.0));
}

float bladeCover(vec2 uv) {
  float outline = pow(max(sin(3.14159 * pow(clamp(uv.y, 0.0, 1.0), 0.7)), 0.0), 0.75);
  return outline - abs(uv.x);
}

float bananaCover(vec2 uv, out float vein) {
  float a = abs(uv.x);
  float t = clamp(uv.y, 0.0, 1.0);
  float outline = pow(max(sin(3.14159 * pow(0.05 + 0.93 * t, 0.85)), 0.0), 0.4);
  float s = t * 13.0 + a * 1.4 + (uv.x > 0.0 ? 0.37 : 0.0);
  float id = floor(s);
  float w = abs(s - id - 0.5) * 2.0;
  float depth = 0.25 + 0.75 * wave(id * 0.41 + (uv.x > 0.0 ? 0.3 : 0.0));
  float tear = min(a - depth * outline, w - 0.86);
  vein = w;
  return min(outline - a, -tear);
}

float broadCover(vec2 uv) {
  float outline = pow(max(sin(3.14159 * pow(clamp(uv.y, 0.0, 1.0), 0.55)), 0.0), 0.6);
  return outline - abs(uv.x);
}
`;

// The sky and the far clouds stand at the far plane: the view turns the direction, with no move,
// and the depth of each point is 1. They draw first, with no depth test and no depth write. The
// clouds turn slowly about the vertical axis (uDrift, radians each second).
export const FAR_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uDrift;
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  float a = uTime * uDrift;
  vec3 p = vec3(position.x * cos(a) - position.z * sin(a), position.y, position.x * sin(a) + position.z * cos(a));
  vDirection = p;
  #ifdef USE_COLOR
  vColor = color;
  #else
  vColor = vec3(0.0);
  #endif
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * p * 100.0, 1.0);
  gl_Position = clip.xyww;
}
`;

export const SKY_FRAGMENT = /* glsl */ `
${SUN_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
uniform float uTime;
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  vec3 d = normalize(vDirection);
  vec3 color = skyColor(d);
  // Thin high clouds: long streaks of ice that drift slowly, most of them at a middle height.
  if (d.y > 0.02) {
    vec2 q = d.xz / (d.y + 0.25) * 2.2 + vec2(uTime * 0.004, 0.0);
    float streaks = noise(q * vec2(0.9, 3.4)) * 0.55 + noise(q * vec2(2.1, 7.5) + 4.0) * 0.3 + noise(q * vec2(5.0, 16.0)) * 0.15;
    float veil = smoothstep(0.5, 0.82, streaks) * smoothstep(0.35, 0.7, noise(q * 0.35 + 9.0));
    color = mix(color, vec3(2.3, 2.5, 2.8), veil * 0.4 * smoothstep(0.02, 0.2, d.y));
  }
  // The disc of the sun, with a soft glow, above the stage light.
  float sun = dot(d, SUN_DIR);
  color += vec3(30.0, 26.0, 20.0) * smoothstep(0.99955, 0.99975, sun);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The clouds and the far islands: the baked color, with the light of the sky toward the horizon,
// so that a far part melts into the haze. The mist over the far sea covers the lowest part, up to
// the height uMist.
export const FAR_FRAGMENT = /* glsl */ `
${SUN_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
uniform float uHaze;
uniform float uMist;
uniform float uDetail;
uniform vec4 uPeaks;
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  vec3 d = normalize(vDirection);
  vec3 base = vColor;
  if (uDetail > 0.0) {
    // The jungle of a far island: streaks of ridges and gullies down its slopes, and the mottle
    // of the crowns of the trees. The detail fades when a cell is smaller than a pixel.
    float turn = atan(d.x, -d.z);
    float cell = max(fwidth(turn), fwidth(d.y));
    // The ridges run down from the top as spokes. Each pixel reads the nearer of the two tops.
    vec2 top = abs(turn - uPeaks.x) < abs(turn - uPeaks.z) ? uPeaks.xy : uPeaks.zw;
    vec2 off = vec2(turn - top.x, max(top.y - d.y, 0.0) * 5.0);
    float spoke = atan(off.x, off.y + 1e-4);
    float run = length(off);
    float ridge = noise(vec2(spoke * 26.0, run * 40.0)) * 0.55 + noise(vec2(spoke * 70.0, run * 120.0) + 5.0) * 0.45;
    float crown = noise(vec2(turn * 1300.0, d.y * 1300.0) + 7.0);
    float light = 1.0 + ((ridge - 0.5) * 0.7 * (1.0 - smoothstep(0.3, 0.7, cell * 400.0)) + (crown - 0.5) * 0.5 * (1.0 - smoothstep(0.3, 0.7, cell * 1300.0))) * uDetail;
    base = vColor * light + vec3(0.03, 0.05, 0.0) * smoothstep(0.55, 0.85, ridge) * uDetail;
  }
  float haze = 1.0 - smoothstep(0.0, 0.2, d.y);
  vec3 color = mix(base, skyColor(d), haze * uHaze);
  // The mist over the far sea covers the foot of a far part.
  color = mix(color, HORIZON, (1.0 - smoothstep(0.0, uMist, d.y)) * 0.85);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The near parts: the plants, the buildings, the rocks, and the boats on the beach. The wind bends
// each part by the weight of its sway, with a gust and a flutter of its own phase. A point past the
// far plane stays at the far plane, so the far parts are not cut.
export const NEAR_VERTEX = /* glsl */ `
${SEE_VERTEX_HEAD}
attribute vec2 sway;
attribute float surface;
uniform float uTime;
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
varying vec2 vUv;
void main() {
  vColor = color;
  vSurface = surface;
  vUv = uv;
  ${SEE_VERTEX_BODY}
  vec3 p = position;
  if (sway.x > 0.0) {
    float t = uTime + sway.y * 6.2832;
    float gust = 0.6 + 0.4 * sin(uTime * 0.31 + sway.y * 2.0);
    vec2 wind = vec2(0.35, 0.94);
    float bend = (0.1 + 0.12 * sin(t * 1.25) + 0.05 * sin(t * 2.9 + 1.3)) * gust;
    p.xz += wind * bend * sway.x;
    p.y += 0.07 * sin(t * 2.2 + 0.8) * sway.x * gust - 0.03 * sway.x;
  }
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

// Each kind of surface draws its pattern (ISLAND_SURFACES of island-mesh.ts). The thatch, the
// bamboo, the rock, the paint, and the timber draw it in world space: a face has the coordinates p,
// along the face on the ground and up. A leaf, a trunk, and the top of a plank draw it in their uv. Far from
// the camera, each pattern fades to its mean, so it does not shimmer. The alpha of a leaf holds its
// cover, for the alpha to coverage of the multisample target. The back of a leaf lets the light of
// the sun through, and the back of a sail is darker and a little warmer.
export const NEAR_FRAGMENT = /* glsl */ `
${SEE_FRAGMENT_HEAD}
${SUN_GLSL}
${NOISE_GLSL}
${ISLAND_WOOD_GLSL}
${SHADOW_GLSL}
${LEAF_GLSL}
uniform float uTime;
uniform float uWater;
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
varying vec2 vUv;
// The width of a board of a face of planks, and the distance from one joist to the next.
const float PLANK_WIDTH = ${floatOf(ISLAND_BUILDINGS.pier.plank)};
const float PLANK_JOIST = ${floatOf(ISLAND_WOOD.joist)};
// The baked light of a face that looks up, and the share of it that stays in a full shadow.
const vec3 LIGHT_UP = SUN_LIGHT * SUN_DIR.y + SKY_LIGHT;
const vec3 SHADE_UP = (SUN_LIGHT * SUN_DIR.y * SUN_SHADE + SKY_LIGHT) / LIGHT_UP;
void main() {
  int kind = int(vSurface + 0.5);
  vec3 color = vColor;
  float alpha = 1.0;
  // The weathered wood of the kinds 7, 11, 12, and 10: its inputs, set in the branches below.
  int woodKind = 0;
  vec3 woodBase = vec3(0.0);
  vec2 woodAt = vec2(0.0);
  vec2 woodNailAt = vec2(0.0);
  float woodEdge = 0.0;
  float woodId = 0.0;
  if ((kind >= 3 && kind <= 5) || kind == 13) {
    // A leaf: its outline, its veins, and the light through its back.
    float a = abs(vUv.x);
    float cover;
    float tone = 1.0;
    if (kind == 3) {
      float leaflet;
      cover = frondCover(vUv, leaflet);
      float shade = 0.82 + 0.3 * hash2(vec2(leaflet, 3.0));
      float rib = smoothstep(0.1, 0.03, a);
      tone = mix(shade * (0.8 + 0.25 * a), 1.25, rib);
      color = mix(color, color * vec3(1.5, 1.25, 0.6), rib * 0.6);
    } else if (kind == 4) {
      cover = bladeCover(vUv);
      float rib = smoothstep(0.14, 0.04, a);
      tone = (vUv.x > 0.0 ? 1.06 : 0.86) * (0.8 + 0.3 * vUv.y) + 0.22 * rib;
    } else if (kind == 5) {
      float vein;
      cover = bananaCover(vUv, vein);
      float rib = smoothstep(0.09, 0.03, a);
      tone = (vUv.x > 0.0 ? 1.05 : 0.9) * (0.9 + 0.12 * vein);
      color = mix(color, color * vec3(1.5, 1.4, 0.7), rib);
    } else {
      // A broad leaf: a light midrib, thin side veins that run to the tip, a sheen along the
      // middle, and a darker edge, as a leaf that curves down at its sides.
      cover = broadCover(vUv);
      float rib = smoothstep(0.07, 0.02, a);
      float s = vUv.y * 9.0 - a * 1.7;
      float vein = smoothstep(0.82, 0.97, 1.0 - abs(fract(s) - 0.5) * 2.0) * smoothstep(0.08, 0.2, a);
      float fade = 1.0 - smoothstep(0.04, 0.12, fwidth(s));
      tone = (0.78 + 0.34 * (1.0 - a * a)) * (vUv.x > 0.0 ? 1.04 : 0.94) + 0.1 * vein * fade;
      color = mix(color, color * vec3(1.45, 1.35, 0.75), rib * 0.8);
    }
    float edge = fwidth(vUv.x) * 1.5 + fwidth(vUv.y) * (kind == 3 ? ${floatOf(FROND_LEAFLETS * 2)} : 2.0) + 1e-4;
    alpha = clamp(cover / edge + 0.5, 0.0, 1.0);
    if (alpha < 0.04) {
      discard;
    }
    color *= tone;
    if (!gl_FrontFacing) {
      color *= vec3(0.9, 1.0, 0.42);
    }
  } else {
    if (!gl_FrontFacing) {
      color *= vec3(0.62, 0.66, 0.5);
    }
    if (kind == 6) {
      // The trunk of a palm: a dark scar of an old frond each 0.17 m, and fibers along the trunk.
      float px = fwidth(vUv.y) + 1e-5;
      float fade = 1.0 - smoothstep(0.03, 0.12, px);
      float ring = vUv.y / 0.17 + 0.25 * sin(vUv.x * 6.2832);
      float scar = smoothstep(0.7, 0.95, wave(ring));
      float band = 0.9 + 0.2 * hash2(vec2(floor(ring + 0.5), 5.0));
      float fiber = noise(vec2(vUv.x * 70.0, vUv.y * 2.5));
      color *= mix(1.0, band * (1.0 - 0.4 * scar) * (0.88 + 0.24 * fiber), fade);
    } else if (kind == 7 || kind == 11) {
      // The top of planks: each board of the face is weathered wood with two nails at each joist,
      // and it takes the shadows of the shadow map. The wood takes the base color, with no light,
      // as the boards of the deck of the stage.
      float board = floor(vUv.y);
      float part = vUv.y - board;
      float across = (vUv.y - 32.0 * floor(vUv.y / 32.0)) * PLANK_WIDTH;
      woodKind = 1;
      woodBase = color / LIGHT_UP;
      woodAt = vec2(vUv.x, across);
      woodEdge = min(part, 1.0 - part) * PLANK_WIDTH;
      woodId = hash2(vec2(board, 3.0));
      woodNailAt = vec2((fract(vUv.x / PLANK_JOIST) - 0.5) * PLANK_JOIST, (abs(part - 0.5) - 0.3) * PLANK_WIDTH);
    } else if (kind > 0) {
      vec3 slopes = cross(dFdx(vWorld), dFdy(vWorld));
      float area = length(slopes);
      vec3 normal = area > 1e-12 ? slopes / area : vec3(0.0, 1.0, 0.0);
      vec2 side = vec2(-normal.z, normal.x);
      float across = length(side);
      side = across > 1e-3 ? side / across : vec2(1.0, 0.0);
      vec2 p = vec2(dot(vWorld.xz, side), vWorld.y);
      float px = max(fwidth(p.x), fwidth(p.y)) + 1e-5;
      if (kind == 1) {
        // Thatch: rows of straw that overlap, each darker at its lower edge, with fine streaks.
        float rise = sqrt(max(1.0 - normal.y * normal.y, 0.05));
        float y = p.y / rise / 0.2;
        float fade = 1.0 - smoothstep(0.08, 0.3, px / 0.2);
        float row = fract(y);
        float edge = smoothstep(0.0, 0.25, row) * (0.75 + 0.25 * smoothstep(0.6, 1.0, row));
        float streak = noise(vec2(p.x * 28.0, floor(y) * 3.1)) * 0.5 + noise(vec2(p.x * 9.0, floor(y))) * 0.5;
        float mottle = 0.85 + 0.3 * noise(p * vec2(1.3, 2.1));
        color *= mix(1.0, (0.5 + 0.5 * edge) * (0.76 + 0.48 * streak) * mottle, fade);
      } else if (kind == 2) {
        // Woven bamboo: upright stalks with a light middle, and a node every half meter.
        float x = p.x / 0.07;
        float fade = 1.0 - smoothstep(0.15, 0.5, px / 0.07);
        float stalk = 1.0 - pow(abs(fract(x) - 0.5) * 2.0, 2.0);
        float node = smoothstep(0.03, 0.0, abs(fract(p.y / 0.5 + hash2(vec2(floor(x), 1.0)) * 0.5) - 0.5) - 0.47);
        float tone = 0.85 + 0.3 * hash2(vec2(floor(x), 7.0));
        color *= mix(1.0, (0.7 + 0.35 * stalk) * tone * (1.0 - 0.3 * node), fade);
      } else if (kind == 8) {
        // Rock: speckles, a few cracks, and a dark wet band with algae near the water.
        float fade = 1.0 - smoothstep(0.02, 0.15, px);
        float speck = noise(vWorld.xz * 9.0 + vWorld.y * 7.0) * 0.6 + noise(vWorld.xz * 31.0 - vWorld.y * 23.0) * 0.4;
        float crack = smoothstep(0.06, 0.0, abs(noise(vWorld.xz * 2.3 + vWorld.y * 1.7) - 0.5));
        color *= mix(1.0, (0.78 + 0.44 * speck) * (1.0 - 0.35 * crack), fade);
        float wet = 1.0 - smoothstep(uWater + 0.08, uWater + 0.34, vWorld.y + 0.06 * noise(vWorld.xz * 4.0));
        color = mix(color, color * vec3(0.4, 0.5, 0.36), wet);
        // Moss in patches on the faces that look up, and warm dust of sand at the foot.
        float clump = noise(vWorld.xz * 3.1 + vWorld.y * 2.0) * 0.65 + noise(vWorld.xz * 11.0 - vWorld.y * 5.0) * 0.35;
        float moss = smoothstep(0.5, 0.85, normal.y) * smoothstep(0.5, 0.66, clump) * (1.0 - wet) * smoothstep(uWater + 0.25, uWater + 0.5, vWorld.y);
        color = mix(color, color * vec3(0.62, 1.15, 0.42) + vec3(0.004, 0.02, 0.0), moss * 0.4);
      } else if (kind == 9) {
        // Old paint: faint streaks of rain down the wall.
        float fade = 1.0 - smoothstep(0.02, 0.12, px);
        float streak = noise(vec2(p.x * 7.0, p.y * 0.6)) * 0.6 + noise(vec2(p.x * 23.0, p.y * 1.7)) * 0.4;
        color *= mix(1.0, 0.86 + 0.2 * streak, fade);
      } else if (kind == 12) {
        // Timber that lies: the grain along the face.
        woodKind = 2;
        woodBase = color;
        woodAt = p;
        woodEdge = 1.0;
        woodId = 0.61;
      } else if (kind == 10) {
        // Timber that stands: the grain along the height, and a dark wet foot with algae near the
        // water.
        woodKind = 3;
        woodBase = color;
        woodAt = p.yx;
        woodEdge = 1.0;
        woodId = 0.37;
      }
    }
  }
  if (woodKind > 0) {
    // One call of the wood for all kinds, so that the compiler makes one copy of it.
    color = weatheredWood(woodBase, woodAt, woodEdge, woodId);
    if (woodKind == 1) {
      color *= LIGHT_UP;
      color = woodNail(color, woodNailAt);
      vec4 shadows = shadowsAt(vWorld, uTime);
      float share = (1.0 - shadows.z) * (1.0 - 0.9 * shadows.y);
      if (vSurface > 10.5) {
        share *= 1.0 - shadows.x;
      }
      color *= mix(SHADE_UP, vec3(1.0), share);
    } else if (woodKind == 3) {
      float wet = 1.0 - smoothstep(uWater + 0.06, uWater + 0.3, vWorld.y);
      color = mix(color, color * vec3(0.38, 0.5, 0.36), wet);
    }
  }
  gl_FragColor = vec4(color, alpha * vSee);
  #include <colorspace_fragment>
}
`;

// The boats and the gulls: the baked color, with the back of a sail or a wing darker.
export const FLAT_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  vec3 color = gl_FrontFacing ? vColor : vColor * vec3(0.62, 0.66, 0.5);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The boats on the sea: each rocks on the waves about its own pivot (attribute pivot: x, y, z, and
// the phase).
export const FLOAT_VERTEX = /* glsl */ `
attribute vec4 pivot;
uniform float uTime;
varying vec3 vColor;
void main() {
  vColor = color;
  float t = uTime * 1.1 + pivot.w * 6.2832;
  float roll = 0.045 * sin(t);
  float pitch = 0.03 * sin(t * 0.8 + 1.3);
  vec3 p = position - pivot.xyz;
  p = vec3(p.x * cos(roll) - p.y * sin(roll), p.x * sin(roll) + p.y * cos(roll), p.z);
  p = vec3(p.x, p.y * cos(pitch) - p.z * sin(pitch), p.y * sin(pitch) + p.z * cos(pitch));
  p += pivot.xyz + vec3(0.0, 0.06 * sin(t * 0.9 + 0.4), 0.0);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

// The ground: the light of each face from its own normal, so the dunes and the rocks show their
// facets. The attribute land holds the distance inland, the grass, and the rock. The shadow map
// gives the shadows of the sun and the contact shade.
export const GROUND_VERTEX = /* glsl */ `
attribute vec3 land;
varying vec3 vLand;
varying vec3 vWorld;
void main() {
  vLand = land;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

export const GROUND_FRAGMENT = /* glsl */ `
${SUN_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${SHADOW_GLSL}
${SAND_GLSL}
${SHORE_GLSL}
uniform float uTime;
varying vec3 vLand;
varying vec3 vWorld;
void main() {
  vec3 slopes = cross(dFdx(vWorld), dFdy(vWorld));
  float area = length(slopes);
  vec3 n = area > 1e-12 ? slopes / area : vec3(0.0, 1.0, 0.0);
  if (n.y < 0.0) {
    n = -n;
  }
  vec2 p = vWorld.xz;
  float px = max(fwidth(p.x), fwidth(p.y)) + 1e-5;
  float fine = 1.0 - smoothstep(0.02, 0.08, px);
  // Near the water, the exact distance from the shore gives smooth lines of the swash.
  float inland = vLand.x;
  if (inland < SWASH_REACH + 3.0) {
    inland = -shoreAt(p);
  }
  vec3 view = normalize(cameraPosition - vWorld);
  // The sand: wet and dark where the water runs up, damp above it, and dry with ripples inland.
  vec2 soft = sandNoise(p);
  vec3 dry = sandColor(p, px, soft);
  vec3 sand = dry;
  float wet = 0.0;
  float damp = 0.0;
  float gloss = 0.0;
  float foam = 0.0;
  float film = 0.0;
  vec2 cell = floor(p * 16.0);
  float speck = hash2(cell);
  float spot = smoothstep(0.16, 0.07, length((fract(p * 16.0) - 0.5 - 0.3 * (vec2(hash2(cell + 3.0), hash2(cell + 7.0)) - 0.5)) * vec2(1.0, 1.0 + hash2(cell + 11.0)))) * fine;
  if (inland < 7.0) {
    // The line of the last high water bends in arcs. Below it, the sand stays wet and dark, and
    // the wet sand goes over to the dry sand through a damp band.
    float reach = SWASH_REACH + (soft.y - 0.5) * 0.5 + (noise(p * 2.3 + 4.0) - 0.5) * 0.14;
    // The foot of the beach stays wet. Above it, the sand is wet to the height that the last runs
    // reached, and it dries slowly.
    float ground = inland > 0.0 ? beachHeight(inland) : inland * BED_SLOPE;
    float soak = swashMemory(p, uTime);
    wet = max(1.0 - smoothstep(reach * WET_FOOT - 0.35, reach * WET_FOOT + 0.35, inland), 1.0 - smoothstep(soak - 0.012, soak + 0.006, ground));
    damp = 1.0 - smoothstep(reach - 0.2, reach + 2.4, inland);
    sand = mix(dry * mix(vec3(1.0), DAMP_SAND, damp), dry * WET_SAND, wet);
    // Fine lines that the water left on the damp sand, each a little paler than the sand between
    // them: a long soft arc along the shore, each some centimeters apart.
    float marks = smoothstep(0.55, 1.0, sin(inland * 34.0 + 5.0 * noise(p * 1.3) + 1.6 * sin(p.x * 0.7 + p.y * 0.4)));
    sand *= 1.0 + 0.1 * marks * damp * (1.0 - wet) * (1.0 - smoothstep(0.05, 0.2, px));
    // Dry weed in a thin broken band above the wet sand, and a few shells.
    float tide = inland - reach - 1.1 - (noise(p * 0.22) - 0.5) * 1.4;
    float weed = smoothstep(0.3, 0.0, abs(tide)) * smoothstep(0.45, 0.7, noise(p * 3.3)) * fine;
    sand = mix(sand, vec3(0.1, 0.08, 0.035), weed * 0.7);
    sand = mix(sand, vec3(0.66, 0.6, 0.5), step(0.995, speck) * spot * smoothstep(1.6, 0.2, abs(tide)));
    if (inland < SWASH_REACH + 1.2) {
      // The swash: a film of water on the sand, with foam at its front. A face of the ground can
      // stand above the faces of the sea, so the ground draws the film with the rules of the
      // shallows of the sea. The sand that the water leaves keeps a gloss for a moment.
      vec4 run = swash(p, uTime);
      float height = inland > 0.0 ? beachHeight(inland) : inland * BED_SLOPE;
      film = run.x - height;
      float fresh = (1.0 - smoothstep(0.0, 0.045, -film)) * mix(0.15, 1.0, 1.0 - run.y) * (1.0 - smoothstep(run.z - 0.012, run.z + 0.004, height));
      gloss = max(smoothstep(-0.002, 0.002, film), fresh);
      sand = mix(sand, dry * mix(WET_SAND, vec3(1.25), smoothstep(0.0, 0.7, film)), gloss);
      if (film > -0.03 && film < 0.04) {
        foam = swashFoam(foamLine(p, uTime), film, run.y, px);
      }
    }
    // A thin soft line of old foam lies at the top of the last runs, where the water left it. Far
    // from the camera, its lace turns into a faint veil.
    float rim = 1.0 - smoothstep(0.0, 0.004 + px * 0.04, abs(ground - soak));
    foam = max(foam, rim * foamLace(foamLine(p * 1.3 + 5.0, uTime), 0.03, 0.02, px) * OLD_FOAM);
  }
  sand = mix(sand, vec3(0.14, 0.12, 0.1), step(speck, 0.002) * spot);
  vec3 albedo = sand;
  float sandy = 1.0;
  if (vLand.y > 0.02) {
    // The grass: thin at its edge, where the sand shows between the tufts, greens in patches, a
    // few dry blades, and small flowers.
    float cover = smoothstep(0.4, 0.75, vLand.y * (0.75 + 0.5 * noise(p * 0.35 + 2.0)) + (noise(p * 0.9) - 0.5) * 0.45 + (noise(vec2(p.x + p.y, p.x - p.y) * 3.9) - 0.5) * 0.5 * fine);
    float g = noise(p * 0.5) * 0.6 + noise(p * 2.3) * 0.4;
    float blades = mix(0.5, noise(p * vec2(34.0, 9.0)) * 0.5 + noise(p * vec2(11.0, 41.0)) * 0.5, fine);
    vec3 grass = mix(vec3(0.016, 0.05, 0.012), vec3(0.05, 0.1, 0.02), g) * (0.6 + 0.8 * blades);
    grass = mix(grass, vec3(0.15, 0.12, 0.045), smoothstep(0.5, 0.85, noise(p * 1.1 + 9.0)) * 0.65);
    grass = mix(grass, vec3(0.8, 0.75, 0.5), step(0.994, speck) * spot);
    cover *= 0.9;
    albedo = mix(sand, grass, cover);
    sandy = 1.0 - cover;
  }
  if (vLand.z > 0.002) {
    vec3 rock = mix(vec3(0.07, 0.065, 0.06), vec3(0.15, 0.13, 0.11), noise(p * 1.7)) * (0.8 + 0.4 * noise(p * 11.0));
    albedo = mix(albedo, rock, vLand.z);
    sandy *= 1.0 - vLand.z;
  }
  // The light: the sun on the ripples of the sand, with the shadows, and the sky. Dry sand has no
  // gloss.
  vec2 tilt = sandTilt(p, px, soft) * sandy * (1.0 - damp);
  vec3 ripples = normalize(n + vec3(-tilt.x, 0.0, -tilt.y));
  vec4 shadows = shadowsAt(vWorld, uTime);
  float share = sunShare(shadows);
  float sunny = SUN_SHADE + (1.0 - SUN_SHADE) * share;
  vec3 sun = SUN_LIGHT * max(0.0, dot(ripples, SUN_DIR)) * sunny;
  float shallow = smoothstep(0.0, 0.3, film);
  if (film > 0.02) {
    // The net of light of the ripples on the sand under the film.
    sun *= 1.0 + 4.0 * bedNet(p, film, uTime) * (1.0 - smoothstep(14.0, 55.0, length(cameraPosition - vWorld))) * (1.0 - smoothstep(0.1, 0.4, px));
  }
  vec3 light = sun + SKY_LIGHT * (0.4 + 0.42 * n.y) * mix(vec3(1.0), vec3(0.8, 0.93, 1.25), (1.0 - share) * sandy);
  light *= 1.0 - 0.55 * shadows.w;
  vec3 color = albedo * light * exp(-max(film, 0.0) * ABSORB);
  // The wet sand is a mirror at a grazing view: it shows the sky and a glint of the sun. The sand
  // under the film of the swash shows the most.
  float shine = clamp(wet * 0.3 + gloss * 0.7, 0.0, 1.0) * (1.0 - vLand.z);
  if (shine > 0.0) {
    vec3 r = reflect(-view, normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.8)));
    r.y = max(r.y, mix(0.04, 0.14, shallow));
    r = normalize(r);
    float fresnel = 0.03 + 0.97 * pow(1.0 - max(0.0, view.y), 5.0);
    // Wet sand mirrors a hazy sky, with less blue than the sky has.
    vec3 mirror = skyColor(r);
    mirror = mix(mirror, vec3(dot(mirror, vec3(0.3, 0.5, 0.2))) * vec3(1.0, 0.95, 0.88), 0.7);
    // A film as thin as the edge of the swash shows the sand through it, so it mirrors less.
    float thin = mix(1.0, 0.4 + 0.6 * smoothstep(0.0, 0.1, film), smoothstep(-0.03, 0.0, film));
    color = mix(color, mirror * mix(vec3(1.0, 0.95, 0.85), vec3(1.0), shallow), shine * fresnel * thin * mix(SHEEN, SHALLOW_SHEEN, shallow));
    color += SUN_LIGHT * pow(max(0.0, dot(r, SUN_DIR)), 180.0) * shine * sunny * 1.5;
  }
  color = mix(color, FOAM * (0.45 + 0.55 * share), foam);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The sea: a swell that fades far out, so that the far sea does not shimmer, and low rollers that
// come in to the shore. At the shore, the water runs up the sand and back. The fragment shader
// takes the slope of the waves and of fine ripples for the light. The water is clear: the sand, the
// coral, and the net of light of the bed show through it, and the water takes their red light
// first with the depth. The lagoon is shallow and turquoise as far as the reef, and the sea is deep
// blue past it. On top lie the reflection of the sky at a grazing view, the glints of the sun, and
// the foam: a lace at the edge of the swash, a line on the roller that breaks at the sand, breakers
// on the reef, and rings around the posts and the rocks.
export const SEA_VERTEX = /* glsl */ `
attribute float shore;
uniform float uTime;
varying float vShore;
varying vec3 vWorld;
${NOISE_GLSL}
${SHORE_GLSL}
${WAVES_GLSL}
void main() {
  vShore = shore;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec4 run = swash(world.xz, uTime);
  world.y += swellAt(world.xz, shore, uTime).z + rollerAt(max(shore, 0.0), run.w, run.z).x + run.x * (1.0 - smoothstep(0.5, 5.0, shore));
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

export const SEA_FRAGMENT = /* glsl */ `
${SUN_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${SHADOW_GLSL}
${SAND_GLSL}
${SHORE_GLSL}
${WAVES_GLSL}
uniform float uTime;
uniform float uWater;
uniform float uReef;
varying float vShore;
varying vec3 vWorld;
const vec3 SCATTER = ${glslVector(ISLAND_WATER.scatter)};
const vec3 DEEP = ${glslVector(ISLAND_WATER.deep)};
const float LAGOON = ${floatOf(ISLAND_WATER.lagoon)};
const float REEF_WIDTH = ${floatOf(ISLAND_WATER.reef.width)};
const float REEF_DEPTH = ${floatOf(ISLAND_WATER.reef.depth)};

void main() {
  vec3 view = cameraPosition - vWorld;
  float distance = length(view);
  view /= max(distance, 1e-4);
  vec2 p = vWorld.xz;
  float px = max(fwidth(p.x), fwidth(p.y)) + 1e-5;
  // The direction away from the shore, from the slope of the distance to the shore on the screen.
  vec2 dx = dFdx(p);
  vec2 dy = dFdy(p);
  vec2 away = vec2(dy.y * dFdx(vShore) - dx.y * dFdy(vShore), dx.x * dFdy(vShore) - dy.x * dFdx(vShore)) * sign(dx.x * dy.y - dx.y * dy.x);
  away /= max(length(away), 1e-9);

  // The film of water on the beach: the swash at this point less the height of the sand, from
  // the exact distance to the shore. The ground draws the same film, so the sea ends where the
  // film ends, and the edge of the water does not follow the faces of the sea.
  float shore = vShore;
  if (vShore < 3.0) {
    shore = mix(shoreAt(p), vShore, smoothstep(1.5, 3.0, vShore));
  }
  float lift = vWorld.y - uWater;
  vec4 run = vec4(0.0);
  if (shore < 16.0) {
    run = swash(p, uTime);
    lift = mix(lift, run.x, 1.0 - smoothstep(0.0, 0.6, shore));
  }
  float film = lift - beachHeight(max(-shore, 0.0));
  if (shore < 0.0 && film < 0.0) {
    discard;
  }

  // The depth of the water: the film on the beach, then the bed of the lagoon, which rises to the
  // crest of the reef and falls steeply past it. A soft noise bends the lines of the depth and the line of the reef, so the
  // colors do not follow the shore as plain rings. The reef has passes.
  float offshore = max(shore, 0.0);
  float s = max(offshore + (noise(p * 0.15) - 0.5) * 3.2 * smoothstep(0.5, 6.0, offshore), 0.0);
  float crestAt = uReef + (noise(p * 0.03 + 3.0) - 0.5) * 12.0 + (noise(p * 0.13 + 8.0) - 0.5) * 3.0;
  float pass = smoothstep(0.6, 0.72, noise(p * 0.017 + 21.0));
  float past = s - crestAt;
  float ridge = exp(-past * past / (REEF_WIDTH * REEF_WIDTH));
  float lagoon = LAGOON * (1.0 - exp(-s * BED_SLOPE / LAGOON)) + 0.035 * s;
  float crestDepth = mix(REEF_DEPTH, LAGOON + 0.035 * crestAt, pass);
  float bedDepth = past < 0.0 ? mix(lagoon, crestDepth, ridge) : crestDepth + past * 0.7 * (1.0 + past * 0.08);
  float depth = shore < 0.0 ? film : max(lift, 0.0) + bedDepth;
  float shallow = smoothstep(0.0, 0.3, depth);

  // The slope of the water: the swell, the rollers, and fine ripples of the wind. The ripples fade
  // where a ripple is smaller than a pixel, and in the thin water at the sand.
  vec3 swell = swellAt(p, shore, uTime);
  vec2 slope = swell.xy;
  float crest = 0.0;
  if (shore < 16.0) {
    vec3 roller = rollerAt(offshore, run.w, run.z);
    slope += away * roller.y;
    crest = roller.z;
  }
  slope *= 1.0 - smoothstep(40.0, 160.0, distance);
  vec2 rip = noiseSlope(p * 1.3 + uTime * vec2(0.19, 0.11)).xy * 0.07 * (1.0 - smoothstep(0.2, 1.2, px));
  // Chop of the wind in long patches, which stays visible farther out than the fine ripples.
  rip += noiseSlope(p * vec2(0.42, 0.3) + uTime * vec2(-0.09, 0.05)).xy * 0.045 * (1.0 - smoothstep(2.0, 9.0, px)) * (1.0 - smoothstep(120.0, 400.0, distance));
  if (px < 0.25) {
    rip += noiseSlope(p * 3.7 - uTime * vec2(0.23, 0.31) + 3.1).xy * 0.06 * (1.0 - smoothstep(0.06, 0.25, px));
    if (px < 0.08) {
      rip += noiseSlope(p * 9.1 + uTime * vec2(0.45, -0.38)).xy * 0.04 * (1.0 - smoothstep(0.02, 0.08, px));
    }
  }
  rip *= smoothstep(0.1, 0.5, depth);
  vec3 n = normalize(vec3(-slope.x - rip.x, 1.0, -slope.y - rip.y));

  // The shadows fall on the bed, so the shade of the pier and of the huts lies on the floor of the
  // lagoon. The water scatters the light, so a shadow in it is lighter than a shadow on the sand.
  // The shadow map ends near the island.
  vec4 shadows = vec4(0.0);
  if (offshore < 70.0) {
    shadows = shadowsAt(vec3(p.x, vWorld.y - min(depth, 2.5), p.y), uTime);
  }
  float share = sunShare(shadows);
  float shade = mix(SUN_SHADE, 0.42, shallow);
  float sunny = shade + (1.0 - shade) * share;
  // The shadows of the clouds drift over the open sea.
  float cloud = 1.0 - 0.3 * smoothstep(0.52, 0.74, noise(p * 0.011 + uTime * 0.004)) * smoothstep(14.0, 50.0, offshore);

  // The water takes the red light first, and the deep water scatters blue light back.
  vec3 water = SCATTER * (1.0 - exp(-depth * 0.085)) * (0.4 + 0.6 * sunny);
  if (depth < 30.0) {
    // The bed: wet sand with ripples, and dark coral and sea grass away from the shore, the most
    // on the reef. The ripples of the water bend the view of the bed.
    vec2 bed = p - n.xz * depth * 0.8;
    vec2 soft = sandNoise(bed);
    vec3 sand = sandColor(bed, px + depth * 0.02, soft) * mix(WET_SAND, vec3(1.25), smoothstep(0.0, 0.7, depth));
    if (s > 2.5) {
      float coral = noise(bed * 0.1 + 7.0) * 0.55 + noise(bed * 0.41) * 0.3 + noise(bed * 1.3 + 2.0) * 0.15;
      float cover = smoothstep(0.57, 0.64, coral + 0.26 * ridge * (1.0 - pass)) * smoothstep(3.0, 7.0, s);
      sand = mix(sand, mix(vec3(0.04, 0.075, 0.045), vec3(0.11, 0.09, 0.05), soft.y), cover * mix(0.8, 0.93, ridge));
    }
    vec2 bedTilt = vec2(0.3, 0.95) * cos(dot(bed, vec2(0.3, 0.95)) * 9.0 + soft.y * 5.0) * 0.12 * (1.0 - smoothstep(0.05, 0.3, px));
    float pattern = 0.0;
    if (distance < 55.0 && depth < 8.0 && px < 0.4) {
      pattern = bedNet(bed + rip, depth, uTime) * (1.0 - smoothstep(14.0, 55.0, distance)) * (1.0 - smoothstep(0.1, 0.4, px));
    }
    vec3 bedLight = SUN_LIGHT * (SUN_DIR.y + dot(bedTilt, SUN_DIR.xz)) * sunny * (mix(1.0, 0.9, shallow) + 4.0 * pattern) + SKY_LIGHT * mix(0.82, 1.0, shallow);
    water += sand * bedLight * exp(-depth * ABSORB);
  }
  water = mix(water, DEEP * (0.5 + 0.5 * sunny), smoothstep(5.0, 130.0, past));
  // The crests of the waves let the light of the sun through when the view looks toward the sun:
  // a pale turquoise glow in the top of the wave, in water that is deeper than the shallows.
  float through = pow(max(0.0, dot(-view, SUN_DIR)), 3.0);
  float crestGlow = smoothstep(0.02, 0.17, swell.z) * through * smoothstep(0.6, 2.5, depth);
  water += vec3(0.02, 0.32, 0.3) * crestGlow * sunny * 0.55;
  // The light of the slope of the waves: the sun and the sky.
  water *= (0.82 + 0.18 * max(0.0, dot(n, SUN_DIR)) / max(SUN_DIR.y, 0.1)) * cloud;

  // The reflection of the sky grows at a grazing view (Fresnel). It reads the sky a little above
  // the horizon, so that the far sea keeps its blue. The shallows keep it weaker, so that the bed
  // shows through them. The thin water at the sand has the reflection of the wet sand.
  vec3 r = reflect(-view, n);
  r.y = max(abs(r.y), mix(0.04, 0.14, shallow));
  r = normalize(r);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(n, view)), 5.0);
  float mirror = fresnel * mix(SHEEN, mix(SHALLOW_SHEEN, 0.55, smoothstep(3.0, 50.0, s)), shallow) * (0.25 + 0.75 * smoothstep(0.0, 0.14, depth));
  // A thin film on the sand mirrors a hazy sky, as the wet sand does.
  vec3 sky = skyColor(r);
  sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.5, 0.2))) * vec3(1.0, 0.95, 0.88), 0.8 * (1.0 - shallow));
  vec3 color = mix(water, sky * mix(vec3(1.0, 0.95, 0.85), vec3(1.0), shallow) * cloud, mirror);
  // The far sea goes over to a deep even blue before the glints, so that it stays deep blue up to
  // the horizon, and the glints and the lanes of wind still show on it.
  color = mix(color, FAR_SEA, smoothstep(60.0, 330.0, distance) * 0.6);
  // The glints of the sun on the ripples that face it, with a soft glow around them. Near the
  // camera, small facets of the water break the glints into points that flash.
  float sunward = max(0.0, dot(r, SUN_DIR));
  float glow = pow(sunward, 24.0);
  float glint = pow(sunward, 320.0);
  if (glow > 0.01 && px < 0.07) {
    vec2 id = floor(p * 30.0);
    float tick = floor(uTime * 3.0 + hash2(id) * 3.0);
    vec2 facet = vec2(hash2(id + tick * 0.37), hash2(id + 17.0 + tick * 0.61)) - 0.5;
    vec3 spark = reflect(-view, normalize(n + vec3(facet.x, 0.0, facet.y) * 0.28));
    glint = mix(glint, glint * 0.3 + pow(max(0.0, dot(spark, SUN_DIR)), 900.0) * 3.5, 1.0 - smoothstep(0.025, 0.07, px));
  }
  color += SUN_LIGHT * (glint * 8.0 + glow * 0.1) * sunny * cloud;
  // Sparkles: points of sun light on the wavelets of the lagoon, each for a moment. A point has
  // the size of about one pixel, and more points flash where the wind ruffles the water.
  if (distance < 90.0 && offshore > 1.0) {
    vec2 grid = p * 2.6;
    vec2 id = floor(grid);
    float chance = hash2(id);
    float flash = smoothstep(0.93, 1.0, sin(uTime * (1.5 + chance * 2.0) + chance * 40.0));
    float radius = clamp(px * 2.0, 0.012, 0.11);
    float point = smoothstep(radius, radius * 0.3, length(fract(grid) - 0.5 - 0.4 * (vec2(hash2(id + 5.0), hash2(id + 9.0)) - 0.5)));
    float ruffle = 0.3 + 0.7 * smoothstep(0.35, 0.7, noise(p * 0.09 + uTime * 0.02));
    color += SUN_LIGHT * point * flash * step(0.78, chance) * ruffle * 2.4 * sunny * cloud * smoothstep(1.0, 5.0, offshore) * (1.0 - smoothstep(40.0, 90.0, distance));
  }
  // Far sparkles on the open sea past the lagoon: the cells are larger, so that a point stays
  // near the size of a pixel, and the points flash less often far out. The deep blue thus
  // glitters up to the far plane.
  if (distance > 30.0 && distance < 420.0 && offshore > 8.0) {
    vec2 grid = p * 0.6;
    vec2 id = floor(grid);
    float chance = hash2(id + 41.0);
    float flash = smoothstep(0.9, 1.0, sin(uTime * (1.1 + chance * 1.7) + chance * 53.0));
    float radius = clamp(px * 0.9, 0.03, 0.3);
    float point = smoothstep(radius, radius * 0.25, length(fract(grid) - 0.5 - 0.5 * (vec2(hash2(id + 6.0), hash2(id + 13.0)) - 0.5)));
    float fade = smoothstep(30.0, 70.0, distance) * (1.0 - smoothstep(220.0, 420.0, distance));
    color += SUN_LIGHT * point * flash * step(0.8, chance) * 2.0 * sunny * cloud * fade;
  }
  // Lanes of wind on the open sea: short bright streaks that come and go.
  if (offshore > 18.0 && distance < 700.0) {
    float lanes = smoothstep(0.78, 0.9, noise(p * vec2(0.3, 1.0) + vec2(uTime * 0.16, uTime * 0.05))) * smoothstep(0.45, 0.75, noise(p * 0.06 - uTime * 0.012));
    color += vec3(0.3, 0.4, 0.46) * lanes * smoothstep(18.0, 60.0, offshore) * (1.0 - smoothstep(250.0, 700.0, distance)) * cloud;
  }

  // The foam.
  float foam = 0.0;
  if (distance < 260.0) {
    // At the shore: the lace of the swash, a line on the roller that breaks before the sand, thin
    // old foam that drifts in the shallows, and a ring around each post and rock.
    bool ring = shadows.w > 0.16 && shore > -0.2;
    float line = shore < 5.0 || ring ? foamLine(p, uTime) : 0.5;
    if (shore < 5.0) {
      if (depth < 0.04) {
        foam = swashFoam(line, depth, run.y, px);
      }
      float broken = smoothstep(0.3, 0.5, noise(p * 0.45 + uTime * 0.03));
      float spill = smoothstep(0.74, 0.97, crest) * smoothstep(0.1, 0.6, offshore) * (1.0 - smoothstep(1.2, 2.8, offshore)) * broken;
      float big = run.z / SWASH;
      foam = max(foam, spill * foamLace(line, 0.006 + 0.014 * big, 0.2, px) * (0.25 + 0.3 * big));
      float old = (1.0 - broken) * smoothstep(0.2, 1.0, offshore) * (1.0 - smoothstep(2.0, 5.0, offshore));
      foam = max(foam, old * foamLace(line, 0.004, 0.02, px) * 0.2);
    }
    if (ring) {
      foam = max(foam, smoothstep(0.16, 0.5, shadows.w) * (0.15 + 0.6 * foamLace(line, 0.04, 0.1, px)));
    }
    foam *= 1.0 - smoothstep(60.0, 160.0, distance);
    if (abs(past) < 14.0 && pass < 1.0) {
      // On the reef: each wave of the open sea breaks at the crest and runs over the flat as a
      // line of foam that gets thin. Each part of the reef has its own time, and some waves pass
      // a part with no break. A thin wash of white water stays at the crest.
      float wave = uTime * 0.085 + noise(p * 0.045 + 31.0) * 2.3;
      float beat = fract(wave);
      float behind = -2.0 + beat * 9.0 + past;
      float front = smoothstep(-0.35, 0.0, behind) * exp(-max(behind, 0.0) / mix(0.8, 3.5, beat));
      float life = (1.0 - beat) * smoothstep(0.0, 0.1, beat);
      float streaks = 0.3 + 0.7 * smoothstep(0.32, 0.6, noise(p * 0.6 + uTime * 0.05) * 0.6 + noise(p * 1.7 - uTime * 0.04) * 0.4);
      float strength = smoothstep(0.25, 0.5, noise(p * 0.08 + 13.0 + floor(wave) * 7.0));
      float over = (1.0 - pass) * (1.0 - smoothstep(REEF_DEPTH + 0.3, REEF_DEPTH + 2.5, bedDepth));
      float wash = exp(-(past + 0.5) * (past + 0.5) / 5.0) * 0.75 * streaks;
      float breaker = max(front * life * strength * mix(1.0, streaks, smoothstep(0.0, 1.5, behind)), wash) * over;
      foam = max(foam, breaker * (1.0 - smoothstep(120.0, 260.0, distance)));
    }
  }
  color = mix(color, FOAM * (0.45 + 0.55 * share), clamp(foam, 0.0, 1.0));

  // Past the far plane of a near camera, the sea fades into the thin bright haze at the horizon.
  color = mix(color, HORIZON * 0.92, smoothstep(500.0, 2400.0, distance) * 0.7);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The gulls: each glides on its own circle high over the island and beats its wings now and then.
// The attribute gull holds the middle of its circle (x, z), its radius, and its phase. The position
// holds the corner in the frame of the bird: across, up, and along its path.
export const GULL_VERTEX = /* glsl */ `
attribute vec4 gull;
attribute float height;
uniform float uTime;
varying vec3 vColor;
void main() {
  vColor = color;
  float speed = 0.16 + 0.05 * fract(gull.w * 7.1);
  float a = uTime * speed * (fract(gull.w * 3.3) > 0.5 ? 1.0 : -1.0) + gull.w * 6.2832;
  vec3 center = vec3(gull.x + sin(a) * gull.z, height + sin(uTime * 0.37 + gull.w * 9.0) * 0.8, gull.y + cos(a) * gull.z);
  float dir = fract(gull.w * 3.3) > 0.5 ? 1.0 : -1.0;
  vec3 along = normalize(vec3(cos(a), 0.0, -sin(a)) * dir);
  vec3 across = vec3(along.z, 0.0, -along.x);
  // The wings beat in bursts and glide between them. The tips (|x| near 1) move the most.
  float beat = sin(uTime * 9.0 + gull.w * 40.0) * smoothstep(0.3, 0.8, sin(uTime * 0.5 + gull.w * 12.0));
  vec3 p = position;
  float tip = abs(p.x);
  p.y += (beat * 0.35 + 0.12) * tip * tip;
  vec3 bank = vec3(0.0, 1.0, 0.0) + across * 0.25 * dir;
  vec3 world = center + across * p.x + normalize(bank) * p.y + along * p.z;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(world, 1.0);
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;
