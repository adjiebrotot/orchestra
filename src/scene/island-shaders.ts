import { ISLAND_LAND, beachRise } from './island-land.ts';
import { FROND_LEAFLETS, SUN, SUN_DIRECTION } from './island-mesh.ts';
import { ISLAND_WOOD_GLSL } from './island-wood.ts';

/**
 * The shaders of the sunny island (design 4.5, venues). The colors are linear light before the
 * tone mapping of the post effects. AgX takes the saturation from bright colors, so a saturated
 * blue or green has almost no red.
 */
export const ISLAND_WATER = {
  /** The largest lift of the water at the shore, in meters: the water runs up the sand and back. */
  swash: 0.1,
  /** The distance between two rollers that come in to the shore, in meters. */
  rollerLength: 3.6,
  /** The number of rollers that reach the shore each second. */
  rollerRate: 0.16,
  /** The share of the light that one meter of water takes, for red, green, and blue. */
  absorb: [0.82, 0.13, 0.07],
  /** The color that deep water scatters back, in linear values. */
  scatter: [0.0, 0.2, 0.72],
  /** The color of the open sea far from the shore, in linear values. */
  deep: [0.003, 0.085, 0.5],
} as const;

/**
 * Gives a GLSL vector of the numbers.
 *
 * @param v The numbers: two, three, or four.
 * @returns The GLSL text.
 */
function vecOf(v: readonly number[]): string {
  return `vec${v.length}(${v.map((x) => x.toFixed(4)).join(', ')})`;
}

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

/** The GLSL constants of the sun, the sky light, and the wind, which all parts share. */
const SUN_GLSL = /* glsl */ `
const vec3 SUN_DIR = ${vecOf(SUN_DIRECTION)};
const vec3 SUN_LIGHT = ${vecOf(SUN.light)};
const vec3 SKY_LIGHT = ${vecOf(SUN.sky)};
const vec3 BOUNCE_LIGHT = ${vecOf(SUN.bounce)};
const float SUN_SHADE = ${floatOf(SUN.shade)};
const vec2 SUN_RUN = ${vecOf([SUN_DIRECTION[0] / SUN_DIRECTION[1], SUN_DIRECTION[2] / SUN_DIRECTION[1]])};
const vec2 WIND = vec2(0.35, 0.94);
`;

/**
 * The GLSL of a hash and of a value noise, which the ground, the sea, the near parts, and the deck
 * of the stage share. `noiseSlope()` also gives the slope of a noise with a smooth second
 * derivative, for the ripples of the water and the heaps of the sand.
 */
export const NOISE_GLSL = /* glsl */ `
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

// Gives the slope of a noise (x, y) and its value (z).
vec3 noiseSlope(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash2(i);
  float b = hash2(i + vec2(1.0, 0.0)) - a;
  float c = hash2(i + vec2(0.0, 1.0)) - a;
  float d = hash2(i + vec2(1.0, 1.0)) - a - b - c;
  return vec3(du * vec2(b + d * u.y, c + d * u.x), a + b * u.x + c * u.y + d * u.x * u.y);
}
`;

/**
 * The GLSL of the color of the sky in a direction: a deep blue at the zenith, a pale haze with
 * light in the air at the horizon, and a warm glow around the sun. Below the horizon, the far sea
 * in the haze.
 */
const SKY_GLSL = /* glsl */ `
const vec3 ZENITH = vec3(0.003, 0.05, 0.92);
const vec3 UPPER = vec3(0.012, 0.2, 1.42);
const vec3 LOWER = vec3(0.16, 0.62, 1.9);
const vec3 HORIZON = vec3(0.86, 1.3, 2.0);
const vec3 FAR_SEA = vec3(0.012, 0.2, 0.86);

vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 color = mix(UPPER, ZENITH, smoothstep(0.25, 0.95, h));
  color = mix(LOWER, color, smoothstep(0.02, 0.3, h));
  color = mix(color, HORIZON, exp(-h * 16.0));
  float sun = max(0.0, dot(d, SUN_DIR));
  color += vec3(1.1, 0.85, 0.5) * pow(sun, 10.0) * 0.6 + vec3(0.6, 0.5, 0.35) * pow(sun, 3.0) * 0.25;
  if (d.y < 0.0) {
    color = mix(HORIZON * 0.92, FAR_SEA, smoothstep(0.0, -0.03, d.y));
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
const SHADOW_GLSL = /* glsl */ `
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
const vec3 SAND_DARK = vec3(0.43, 0.345, 0.225);
const vec3 SAND_LIGHT = vec3(0.58, 0.485, 0.335);
const vec3 DAMP_SAND = vec3(0.73, 0.71, 0.67);
const vec3 WET_SAND = vec3(0.45, 0.405, 0.34);

// Gives the two soft noises of the sand: patches of some meters (x), and of about one meter (y).
vec2 sandNoise(vec2 p) {
  return vec2(noise(p * 0.18), noise(p * 0.7 + 3.0));
}

// Gives the color of dry sand: pale coral sand with soft patches, a mottle of some centimeters,
// and fine grains near the camera. The grains repeat each 2 m, so that the hash stays exact.
vec3 sandColor(vec2 p, float px, vec2 soft) {
  float spots = soft.x * 0.6 + soft.y * 0.4;
  float mottle = mix(0.5, noise(p * 31.0), 1.0 - smoothstep(0.012, 0.06, px));
  float grain = 0.5;
  if (px < 0.012) {
    vec2 q = fract(p * 0.5) * 2.0;
    grain = mix(0.5, hash2(floor(q * 260.0)) * 0.6 + hash2(floor(q * 97.0) + 0.5) * 0.4, 1.0 - smoothstep(0.003, 0.012, px));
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
 * The GLSL of the shore: the height of the beach at a distance from the still shore
 * (`beachRise()` of `scene/island-land.ts`), and the lift of the water that runs up the sand.
 */
const SHORE_GLSL = /* glsl */ `
const float BEACH_HEIGHT = ${floatOf(BEACH_HEIGHT)};
const float SWASH = ${floatOf(ISLAND_WATER.swash)};
const float SWASH_REACH = ${floatOf(swashReach())};

float beachHeight(float inland) {
  float reach = inland * (inland + ${floatOf(ISLAND_LAND.beach.flat[0])}) / (inland + ${floatOf(ISLAND_LAND.beach.flat[1])});
  return BEACH_HEIGHT * (1.0 - exp(-reach / ${floatOf(ISLAND_LAND.beach.run)}));
}

// Gives the lift of the water at the shore: it runs up fast and goes back slowly.
float uprush(vec2 p, float time) {
  float phase = time * 0.6 + p.x * 0.09 - p.y * 0.06;
  return SWASH * (0.5 + 0.5 * sin(phase + 0.6 * sin(phase)));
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
${SKY_GLSL}
uniform float uHaze;
uniform float uMist;
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  vec3 d = normalize(vDirection);
  float haze = 1.0 - smoothstep(0.0, 0.2, d.y);
  vec3 color = mix(vColor, skyColor(d), haze * uHaze);
  // The mist over the far sea covers the foot of a far part.
  color = mix(color, HORIZON, (1.0 - smoothstep(0.0, uMist, d.y)) * 0.85);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The cutaway: a part between the camera and the stage, or with the camera in or near its
// footprint, leaves the view, as the cutaway of the Christmas town. Its anchor holds the middle of
// the part on the ground (x, z) and the radius of its footprint. A negative radius keeps the part.
const CUTAWAY = /* glsl */ `
uniform vec2 uCamera;
uniform float uCutaway;
bool cutAway(vec3 anchor) {
  if (anchor.z < 0.0) {
    return false;
  }
  float reach = length(anchor.xy);
  float distance = length(uCamera);
  bool behind = reach + 1.0 < distance && dot(anchor.xy / max(reach, 1e-3), uCamera / max(distance, 1e-3)) > uCutaway;
  bool inside = length(uCamera - anchor.xy) < anchor.z + 0.8;
  return behind || inside;
}
`;

// The near parts: the plants, the buildings, the rocks, and the boats on the beach. The wind bends
// each part by the weight of its sway, with a gust and a flutter of its own phase. A point past the
// far plane stays at the far plane, so the far parts are not cut.
export const NEAR_VERTEX = /* glsl */ `
attribute vec2 sway;
attribute vec3 anchor;
attribute float surface;
uniform float uTime;
${CUTAWAY}
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
varying vec2 vUv;
void main() {
  vColor = color;
  vSurface = surface;
  vUv = uv;
  if (cutAway(anchor)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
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
// bamboo, the rock, the paint, and the wood draw it in world space: a face has the coordinates p,
// along the face on the ground and up. A leaf, a trunk, and a plank draw it in their uv. Far from
// the camera, each pattern fades to its mean, so it does not shimmer. The alpha of a leaf holds its
// cover, for the alpha to coverage of the multisample target. The back of a leaf lets the light of
// the sun through, and the back of a sail is darker and a little warmer.
export const NEAR_FRAGMENT = /* glsl */ `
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
// The share of the light of a face that looks up that stays in a full shadow.
const vec3 SHADE_UP = (SUN_LIGHT * SUN_DIR.y * SUN_SHADE + SKY_LIGHT) / (SUN_LIGHT * SUN_DIR.y + SKY_LIGHT);
void main() {
  int kind = int(vSurface + 0.5);
  vec3 color = vColor;
  float alpha = 1.0;
  if (kind >= 3 && kind <= 5) {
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
    } else {
      float vein;
      cover = bananaCover(vUv, vein);
      float rib = smoothstep(0.09, 0.03, a);
      tone = (vUv.x > 0.0 ? 1.05 : 0.9) * (0.9 + 0.12 * vein);
      color = mix(color, color * vec3(1.5, 1.4, 0.7), rib);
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
      // A plank: the grain along it, and the shadows of the shadow map.
      color *= plankTone(vUv);
      vec4 shadows = shadowsAt(vWorld, uTime);
      float share = (1.0 - shadows.z) * (1.0 - 0.9 * shadows.y);
      if (kind == 11) {
        share *= 1.0 - shadows.x;
      }
      color *= mix(SHADE_UP, vec3(1.0), share);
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
      } else if (kind == 9) {
        // Old paint: faint streaks of rain down the wall.
        float fade = 1.0 - smoothstep(0.02, 0.12, px);
        float streak = noise(vec2(p.x * 7.0, p.y * 0.6)) * 0.6 + noise(vec2(p.x * 23.0, p.y * 1.7)) * 0.4;
        color *= mix(1.0, 0.86 + 0.2 * streak, fade);
      } else if (kind == 10) {
        // Weathered wood: fibers along the height, and a dark wet foot with algae near the water.
        color *= postTone(p);
        float wet = 1.0 - smoothstep(uWater + 0.06, uWater + 0.3, vWorld.y);
        color = mix(color, color * vec3(0.38, 0.5, 0.36), wet);
      }
    }
  }
  gl_FragColor = vec4(color, alpha);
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
uniform float uWater;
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
  float inland = vLand.x;
  vec3 view = normalize(cameraPosition - vWorld);
  // The sand: wet and dark where the water runs up, damp above it, and dry with ripples inland.
  vec2 soft = sandNoise(p);
  vec3 dry = sandColor(p, px, soft);
  vec3 sand = dry;
  float wet = 0.0;
  float damp = 0.0;
  vec2 cell = floor(p * 16.0);
  float speck = hash2(cell);
  float spot = smoothstep(0.16, 0.07, length((fract(p * 16.0) - 0.5 - 0.3 * (vec2(hash2(cell + 3.0), hash2(cell + 7.0)) - 0.5)) * vec2(1.0, 1.0 + hash2(cell + 11.0)))) * fine;
  if (inland < 7.0) {
    float reach = SWASH_REACH + (noise(p * 0.5) - 0.5) * 0.3;
    wet = 1.0 - smoothstep(reach - 0.1, reach + 0.25, inland);
    damp = 1.0 - smoothstep(reach, reach + 1.8, inland);
    sand = mix(dry * mix(vec3(1.0), DAMP_SAND, damp), dry * WET_SAND, wet);
    // The line of the last high water: dry weed in a thin broken band, and a few shells.
    float tide = inland - reach - 1.1 - (noise(p * 0.22) - 0.5) * 1.4;
    float weed = smoothstep(0.3, 0.0, abs(tide)) * smoothstep(0.45, 0.7, noise(p * 3.3)) * fine;
    sand = mix(sand, vec3(0.1, 0.08, 0.035), weed * 0.7);
    sand = mix(sand, vec3(0.66, 0.6, 0.5), step(0.995, speck) * spot * smoothstep(1.6, 0.2, abs(tide)));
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
  float sunny = SUN_SHADE + (1.0 - SUN_SHADE) * sunShare(shadows);
  vec3 light = SUN_LIGHT * max(0.0, dot(ripples, SUN_DIR)) * sunny + SKY_LIGHT * (0.4 + 0.42 * n.y);
  light *= 1.0 - 0.55 * shadows.w;
  vec3 color = albedo * light;
  // The wet sand is a mirror at a grazing view: it shows the sky and a glint of the sun.
  vec3 r = reflect(-view, normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.8)));
  r.y = max(r.y, 0.04);
  float fresnel = 0.03 + 0.97 * pow(1.0 - max(0.0, view.y), 5.0);
  color = mix(color, skyColor(normalize(r)) * vec3(1.0, 0.95, 0.85), wet * fresnel * 0.36 * (1.0 - vLand.z));
  color += SUN_LIGHT * pow(max(0.0, dot(normalize(r), SUN_DIR)), 180.0) * wet * sunny * 1.5;
  // Under the water, the sand fades to the color of the shallows, so the edge of the water is soft.
  float under = smoothstep(0.0, -0.35, vWorld.y - uWater);
  color = mix(color, vec3(0.0, 0.5, 0.55), under);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The sea: small low-poly waves that roll in toward the shore and fade far out, so that the far
// sea does not shimmer. At the shore, the water runs up the sand and back. Each face takes its
// light from its own normal. The water is clear: the sand, the dark reef patches, and the light
// patterns of the bed show through it, and the water takes their red light first with the depth,
// so the color goes from pale aqua over turquoise to deep blue. On top lie the reflection of the
// sky at a grazing view, the glints of the sun, the shadows of the shadow map, and the foam: a
// lace at the edge of the water, lines on the rollers, and rings around the posts and the rocks.
export const SEA_VERTEX = /* glsl */ `
attribute float shore;
uniform float uTime;
varying float vShore;
varying vec3 vWorld;
${SHORE_GLSL}
float waveAt(vec2 p, float s) {
  float near = 1.0 - smoothstep(30.0, 140.0, s);
  float swell = sin(dot(p, vec2(0.21, 0.33)) - uTime * 0.9) * 0.11
    + sin(dot(p, vec2(-0.37, 0.18)) - uTime * 1.25 + 1.7) * 0.07
    + sin(dot(p, vec2(0.62, -0.51)) - uTime * 1.7 + 0.4) * 0.04;
  // The rollers: low waves along the shore that come in and fade at the sand.
  float roller = sin(6.2832 * (s / ${floatOf(ISLAND_WATER.rollerLength)} + uTime * ${floatOf(ISLAND_WATER.rollerRate)}));
  float rollers = roller * 0.045 * smoothstep(0.8, 3.0, s) * (1.0 - smoothstep(9.0, 16.0, s));
  // The swell grows from the shore out over a few meters, so that the shore line stays calm.
  return swell * near * smoothstep(-0.5, 4.0, s) + rollers;
}
void main() {
  vShore = shore;
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.y += waveAt(world.xz, shore) + uprush(world.xz, uTime) * (1.0 - smoothstep(0.5, 5.0, shore));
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
uniform float uTime;
uniform float uWater;
varying float vShore;
varying vec3 vWorld;
const vec3 ABSORB = ${vecOf(ISLAND_WATER.absorb)};
const vec3 SCATTER = ${vecOf(ISLAND_WATER.scatter)};
const vec3 DEEP = ${vecOf(ISLAND_WATER.deep)};
const vec3 FOAM = vec3(2.5, 2.6, 2.6);

// Gives the net of bright lines that the waves throw on the bed of the sea.
float lightNet(vec2 q, float t) {
  vec2 w = q + 0.55 * vec2(sin(q.y * 1.7 + t), sin(q.x * 1.9 - t * 0.8));
  return pow(1.0 - abs(sin(w.x) * sin(w.y)), 6.0);
}

void main() {
  vec3 slopes = cross(dFdx(vWorld), dFdy(vWorld));
  float area = length(slopes);
  vec3 n = area > 1e-12 ? slopes / area : vec3(0.0, 1.0, 0.0);
  if (n.y < 0.0) {
    n = -n;
  }
  vec3 view = cameraPosition - vWorld;
  float distance = length(view);
  view /= max(distance, 1e-4);
  vec2 p = vWorld.xz;
  float px = max(fwidth(p.x), fwidth(p.y)) + 1e-5;
  // Far from the camera, the facets turn flat, so the far sea does not break into large patches.
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(12.0, 70.0, distance)));
  // Fine ripples of the wind on each facet. They fade where a ripple is smaller than a pixel.
  float fine = 1.0 - smoothstep(0.04, 0.3, px);
  vec2 slope = vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 2.3 + uTime * 1.7)
    + vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 3.7 - uTime * 2.1 + 1.0)
    + vec2(0.2, -0.98) * cos(dot(p, vec2(0.2, -0.98)) * 6.1 + uTime * 2.9);
  vec3 ripples = normalize(n + vec3(-slope.x, 0.0, -slope.y) * 0.045 * fine);

  // The depth of the water: a thin film on the beach, then the slope of the bed. A soft noise
  // bends the lines of the depth, so the colors do not follow the shore as plain rings.
  float lift = vWorld.y - uWater;
  float film = lift - beachHeight(max(-vShore, 0.0));
  float offshore = max(vShore, 0.0);
  float s = offshore + (noise(p * 0.15) - 0.5) * 3.2 * smoothstep(0.5, 6.0, offshore);
  float depth = vShore < 0.0 ? max(film, 0.0) : max(lift, 0.0) + 0.3 * max(s, 0.0) * (1.0 + max(s, 0.0) / 40.0);

  // The water scatters the light, so a shadow on it is lighter than a shadow on the sand. The
  // shadow map ends near the island.
  vec4 shadows = vec4(0.0);
  if (offshore < 70.0) {
    shadows = shadowsAt(vWorld, uTime);
  }
  float sunny = 0.42 + 0.58 * sunShare(shadows);
  // The shadows of the clouds drift over the open sea.
  float cloud = 1.0 - 0.3 * smoothstep(0.52, 0.74, noise(p * 0.011 + uTime * 0.004)) * smoothstep(14.0, 50.0, offshore);

  // The water takes the red light first, and the deep water scatters blue light back.
  vec3 water = SCATTER * (1.0 - exp(-depth * 0.085)) * (0.4 + 0.6 * sunny);
  if (s < 45.0) {
    // The bed: wet sand with ripples, and dark patches of reef and sea grass away from the shore.
    vec2 bed = p + ripples.xz * depth * 0.8;
    vec3 sand = sandColor(bed, px, sandNoise(bed)) * mix(WET_SAND, vec3(1.25), smoothstep(0.0, 0.7, depth));
    float reef = smoothstep(0.46, 0.6, noise(bed * 0.1 + 7.0) * 0.65 + noise(bed * 0.41) * 0.35) * smoothstep(3.0, 7.0, s);
    sand = mix(sand, vec3(0.035, 0.07, 0.04), reef * 0.88);
    vec2 bedTilt = vec2(0.3, 0.95) * cos(dot(bed, vec2(0.3, 0.95)) * 9.0 + noise(bed * 0.4) * 5.0) * 0.12 * (1.0 - smoothstep(0.05, 0.3, px));
    float near = 1.0 - smoothstep(12.0, 45.0, distance);
    float net = lightNet(bed * 1.5 + vec2(uTime * 0.13, uTime * 0.1), uTime * 0.7) * 0.65 + lightNet(bed * 2.6 + 5.0, uTime * 0.9) * 0.35;
    float pattern = net * exp(-depth * 0.28) * smoothstep(0.03, 0.5, depth) * near;
    vec3 bedLight = SUN_LIGHT * (SUN_DIR.y + dot(bedTilt, SUN_DIR.xz)) * sunny * (0.9 + 1.2 * pattern) + SKY_LIGHT;
    water += sand * bedLight * exp(-depth * ABSORB);
  }
  water = mix(water, DEEP * (0.5 + 0.5 * sunny), smoothstep(45.0, 170.0, s));
  // The light of the face: the sun and the sky.
  float facing = max(0.0, dot(n, SUN_DIR));
  water *= (0.82 + 0.18 * facing / max(SUN_DIR.y, 0.1)) * cloud;

  // The reflection of the sky grows at a grazing view (Fresnel). It reads the sky a little above
  // the horizon, so that the far sea keeps its blue. The shallows keep it weak, so that the bed
  // shows through them.
  vec3 r = reflect(-view, ripples);
  r.y = max(abs(r.y), 0.14);
  r = normalize(r);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(ripples, view)), 5.0);
  float mirror = fresnel * mix(0.28, 0.55, smoothstep(3.0, 50.0, s)) * smoothstep(0.0, 0.2, depth);
  vec3 color = mix(water, skyColor(r) * cloud, mirror);
  // The glints of the sun on the ripples that face it.
  float glint = pow(max(0.0, dot(r, SUN_DIR)), 260.0);
  color += SUN_LIGHT * glint * 7.0 * sunny * cloud;
  // Sparkles: small points of sun light on the wavelets of the lagoon, each for a moment.
  if (distance < 90.0 && offshore > 1.0) {
    vec2 grid = p * 2.6;
    vec2 id = floor(grid);
    float chance = hash2(id);
    float flash = smoothstep(0.93, 1.0, sin(uTime * (1.5 + chance * 2.0) + chance * 40.0));
    float point = smoothstep(0.22, 0.0, length(fract(grid) - 0.5 - 0.25 * (vec2(hash2(id + 5.0), hash2(id + 9.0)) - 0.5)));
    color += SUN_LIGHT * point * flash * step(0.68, chance) * 2.2 * sunny * cloud * smoothstep(1.0, 5.0, offshore) * (1.0 - smoothstep(40.0, 90.0, distance));
  }
  // Lanes of wind on the open sea: short bright streaks that come and go.
  if (offshore > 18.0 && distance < 700.0) {
    float lanes = smoothstep(0.78, 0.9, noise(p * vec2(0.3, 1.0) + vec2(uTime * 0.16, uTime * 0.05))) * smoothstep(0.45, 0.75, noise(p * 0.06 - uTime * 0.012));
    color += vec3(0.3, 0.4, 0.46) * lanes * smoothstep(18.0, 60.0, offshore) * (1.0 - smoothstep(250.0, 700.0, distance)) * cloud;
  }

  // The foam: a lace at the thin edge of the water, lines on the rollers that break near the
  // shore, and a ring around each post and rock in the water.
  if (vShore < 14.0 && distance < 110.0) {
    float lace = smoothstep(0.3, 0.7, noise(p * 3.6 - uTime * 0.25) * 0.6 + noise(p * 9.0 + uTime * 0.4) * 0.4);
    float thin = (1.0 - smoothstep(0.0, 0.014, film)) * step(vShore, 0.6) * (0.45 + 0.55 * lace);
    float trail = (1.0 - smoothstep(0.01, 0.06, film)) * step(vShore, 0.6) * lace * lace * 0.65;
    float phase = vShore / ${floatOf(ISLAND_WATER.rollerLength)} + uTime * ${floatOf(ISLAND_WATER.rollerRate)};
    float crest = smoothstep(0.085, 0.0, abs(fract(phase) - 0.2));
    float broken = smoothstep(0.38, 0.58, noise(p * 0.45 + uTime * 0.03));
    float roller = crest * broken * (0.35 + 0.65 * lace) * smoothstep(0.2, 1.0, vShore) * (1.0 - smoothstep(4.5, 10.0, vShore));
    float ring = smoothstep(0.16, 0.5, shadows.w) * (0.35 + 0.65 * lace) * step(-0.2, vShore);
    float foam = clamp(max(max(thin, trail), max(roller, ring)), 0.0, 1.0);
    color = mix(color, FOAM * (0.4 + 0.6 * sunny), foam * (1.0 - smoothstep(40.0, 110.0, distance)));
  }

  // The far sea fades to an even blue, and into the bright haze at the horizon.
  color = mix(color, FAR_SEA, smoothstep(80.0, 900.0, distance) * 0.7);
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
