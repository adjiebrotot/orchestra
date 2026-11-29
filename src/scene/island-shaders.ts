import { SUN, SUN_DIRECTION } from './island-mesh.ts';

/**
 * The shaders of the sunny island (design 4.5, venues). The colors are linear light before the
 * tone mapping of the post effects. AgX takes the saturation from bright colors, so a saturated
 * blue or green has almost no red.
 */

/**
 * Gives a GLSL vector of three numbers.
 *
 * @param v The numbers.
 * @returns The GLSL text.
 */
function vec3Of(v: readonly number[]): string {
  return `vec3(${v.map((x) => x.toFixed(4)).join(', ')})`;
}

/** The GLSL constants of the sun and the sky light, which the ground and the sea share. */
const SUN_GLSL = /* glsl */ `
const vec3 SUN_DIR = ${vec3Of(SUN_DIRECTION)};
const vec3 SUN_LIGHT = ${vec3Of(SUN.light)};
const vec3 SKY_LIGHT = ${vec3Of(SUN.sky)};
const vec3 BOUNCE_LIGHT = ${vec3Of(SUN.bounce)};
`;

/** The GLSL of a hash and of a value noise, which the ground and the sea share. */
const NOISE_GLSL = /* glsl */ `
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
`;

/**
 * The GLSL of the color of the sky in a direction: a deep blue at the zenith, a pale blue haze at
 * the horizon, and a warm glow around the sun. Below the horizon, the far sea in the haze.
 */
const SKY_GLSL = /* glsl */ `
const vec3 ZENITH = vec3(0.004, 0.07, 1.2);
const vec3 UPPER = vec3(0.02, 0.27, 1.5);
const vec3 HORIZON = vec3(0.48, 0.98, 1.85);
const vec3 FAR_SEA = vec3(0.02, 0.26, 0.95);

vec3 skyColor(vec3 d) {
  float h = d.y;
  vec3 color = mix(HORIZON, UPPER, smoothstep(0.0, 0.12, h));
  color = mix(color, ZENITH, smoothstep(0.12, 0.85, h));
  float sun = max(0.0, dot(d, SUN_DIR));
  color += vec3(1.1, 0.85, 0.5) * pow(sun, 10.0) * 0.6 + vec3(0.6, 0.5, 0.35) * pow(sun, 3.0) * 0.25;
  if (h < 0.0) {
    color = mix(HORIZON * 0.9, FAR_SEA, smoothstep(0.0, -0.03, h));
  }
  return color;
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
${SKY_GLSL}
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  vec3 d = normalize(vDirection);
  vec3 color = skyColor(d);
  // The disc of the sun, with a soft glow, above the stage light.
  float sun = dot(d, SUN_DIR);
  color += vec3(30.0, 26.0, 20.0) * smoothstep(0.99955, 0.99975, sun);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The clouds and the far islands: the baked color, with the light of the sky toward the horizon,
// so that a far part melts into the haze.
export const FAR_FRAGMENT = /* glsl */ `
${SUN_GLSL}
${SKY_GLSL}
uniform float uHaze;
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  vec3 d = normalize(vDirection);
  float haze = 1.0 - smoothstep(0.0, 0.18, d.y);
  gl_FragColor = vec4(mix(vColor, skyColor(d), haze * uHaze), 1.0);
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
void main() {
  vColor = color;
  vSurface = surface;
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

// The back of a leaf or of a sail is darker and a little warmer, as a leaf with the sun behind it.
// The thatch and the bamboo draw their patterns in world space (ISLAND_SURFACES of
// island-mesh.ts): a face has the coordinates p, along the face on the ground and up. Far from the
// camera, each pattern fades to its mean, so it does not shimmer.
export const NEAR_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
void main() {
  vec3 color = gl_FrontFacing ? vColor : vColor * vec3(0.62, 0.66, 0.5);
  int kind = int(vSurface + 0.5);
  if (kind > 0) {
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
      color *= mix(1.0, (0.72 + 0.28 * edge) * (0.86 + 0.28 * streak), fade);
    } else {
      // Woven bamboo: upright stalks with a light middle, and a node every half meter.
      float x = p.x / 0.07;
      float fade = 1.0 - smoothstep(0.15, 0.5, px / 0.07);
      float stalk = 1.0 - pow(abs(fract(x) - 0.5) * 2.0, 2.0);
      float node = smoothstep(0.03, 0.0, abs(fract(p.y / 0.5 + hash2(vec2(floor(x), 1.0)) * 0.5) - 0.5) - 0.47);
      float tone = 0.85 + 0.3 * hash2(vec2(floor(x), 7.0));
      color *= mix(1.0, (0.7 + 0.35 * stalk) * tone * (1.0 - 0.3 * node), fade);
    }
  }
  gl_FragColor = vec4(color, 1.0);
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
// facets. The color of a vertex holds the share of the sun that reaches it (r), the soft shade at
// the foot of the stage (g), and a tone (b). The attribute land holds the distance inland, the
// grass, and the rock.
export const GROUND_VERTEX = /* glsl */ `
attribute vec3 land;
varying vec3 vColor;
varying vec3 vLand;
varying vec3 vWorld;
void main() {
  vColor = color;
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
uniform float uTime;
uniform float uWater;
varying vec3 vColor;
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
  // The sand: a warm white with soft patches, fine grains, and low ripples from the wind.
  float spots = noise(p * 0.18) * 0.6 + noise(p * 0.7 + 3.0) * 0.4;
  float grain = mix(0.5, hash2(floor(p * 40.0)), fine);
  float warp = noise(p * 0.3) * 4.0;
  float ripple = sin(dot(p, vec2(0.45, 1.6)) * 2.2 + warp);
  float rippleFade = (1.0 - smoothstep(0.03, 0.12, px)) * smoothstep(1.0, 3.0, vLand.x);
  vec3 sand = mix(vec3(0.7, 0.58, 0.36), vec3(0.78, 0.67, 0.44), spots);
  sand *= 0.93 + 0.1 * grain + 0.045 * ripple * rippleFade;
  // The wet sand near the water is darker, with a thin film of water that comes and goes.
  float lap = 0.35 + 0.3 * sin(uTime * 0.55 + p.x * 0.08 + p.y * 0.05);
  float wet = 1.0 - smoothstep(0.0, 1.1 + lap, vLand.x);
  sand = mix(sand, vec3(0.42, 0.33, 0.2), wet * 0.8);
  // The grass: greens in patches, with a few dry tufts.
  float g = noise(p * 0.5) * 0.6 + noise(p * 2.3) * 0.4;
  vec3 grass = mix(vec3(0.012, 0.11, 0.012), vec3(0.04, 0.2, 0.02), g);
  grass = mix(grass, vec3(0.2, 0.17, 0.05), smoothstep(0.72, 0.9, noise(p * 1.1 + 9.0)) * 0.6);
  vec3 rock = mix(vec3(0.07, 0.065, 0.06), vec3(0.15, 0.13, 0.11), noise(p * 1.7));
  vec3 albedo = mix(sand, grass, vLand.y);
  albedo = mix(albedo, rock, vLand.z);
  float facing = max(0.0, dot(n, SUN_DIR));
  vec3 light = SUN_LIGHT * facing * (0.12 + 0.88 * vColor.r) + SKY_LIGHT * (0.55 + 0.45 * n.y);
  light *= vColor.g;
  // Under the water, the sand fades to the deep color, so the edge of the water is soft.
  vec3 color = albedo * light * (0.94 + 0.12 * vColor.b);
  float under = smoothstep(0.0, -0.35, vWorld.y - uWater);
  color = mix(color, vec3(0.0, 0.5, 0.55), under);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The sea: small low-poly waves that roll in toward the shore and fade far out, so that the far
// sea does not shimmer. Each face takes its light from its own normal: the color of the depth from
// bright turquoise over the sand to deep blue, the reflection of the sky at a grazing view, the
// glints of the sun, the light patterns of the shallows, and the foam at the shore.
export const SEA_VERTEX = /* glsl */ `
attribute float shore;
uniform float uTime;
varying float vShore;
varying vec3 vWorld;
float waveAt(vec2 p, float s) {
  float near = 1.0 - smoothstep(30.0, 140.0, s);
  float swell = sin(dot(p, vec2(0.21, 0.33)) - uTime * 0.9) * 0.11
    + sin(dot(p, vec2(-0.37, 0.18)) - uTime * 1.25 + 1.7) * 0.07
    + sin(dot(p, vec2(0.62, -0.51)) - uTime * 1.7 + 0.4) * 0.04;
  // The waves grow from the shore out over a few meters, so that the shore line stays calm.
  return swell * near * smoothstep(-0.5, 4.0, s);
}
void main() {
  vShore = shore;
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.y += waveAt(world.xz, shore);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

export const SEA_FRAGMENT = /* glsl */ `
${SUN_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
uniform float uTime;
varying float vShore;
varying vec3 vWorld;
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
  // Far from the camera, the facets turn flat, so the far sea does not break into large patches.
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(12.0, 70.0, distance)));
  vec2 p = vWorld.xz;
  float s = vShore + (noise(p * 0.15) - 0.5) * 3.0;
  // The color of the depth: bright over the sand near the shore, then turquoise, then deep blue.
  vec3 shallow = vec3(0.06, 1.25, 1.0);
  vec3 lagoon = vec3(0.0, 0.62, 0.78);
  vec3 open = vec3(0.0, 0.17, 0.62);
  vec3 deep = vec3(0.006, 0.06, 0.36);
  vec3 water = mix(shallow, lagoon, smoothstep(0.0, 7.0, s));
  water = mix(water, open, smoothstep(6.0, 26.0, s));
  water = mix(water, deep, smoothstep(24.0, 90.0, s));
  // The light of the face: the sun and the sky.
  float facing = max(0.0, dot(n, SUN_DIR));
  water *= 0.82 + 0.18 * facing / max(SUN_DIR.y, 0.1);
  // The light patterns of the shallows: bright lines that move over the sand under the water.
  float fade = (1.0 - smoothstep(1.0, 9.0, s)) * (1.0 - smoothstep(10.0, 40.0, distance));
  vec2 q = p * 1.3 + vec2(uTime * 0.12, uTime * 0.09);
  float c1 = abs(sin(q.x + sin(q.y * 1.3 + uTime * 0.4)) * sin(q.y * 1.1 + sin(q.x * 0.9 - uTime * 0.3)));
  float caustic = pow(1.0 - c1, 6.0);
  water += vec3(0.25, 0.55, 0.45) * caustic * fade;
  // The reflection of the sky grows at a grazing view (Fresnel). It reads the sky a little above
  // the horizon, so that the far sea keeps its blue.
  vec3 r = reflect(-view, n);
  r.y = max(abs(r.y), 0.08);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(n, view)), 5.0);
  vec3 color = mix(water, skyColor(normalize(r)), fresnel * 0.6);
  // The glints of the sun on the facets that face it.
  float glint = pow(max(0.0, dot(r, SUN_DIR)), 400.0);
  color += SUN_LIGHT * glint * 6.0;
  // The foam: a white line at the shore that runs up and back, and a faint second line.
  float run = 0.45 + 0.4 * sin(uTime * 0.7 + p.x * 0.11 - p.y * 0.07);
  float edge = noise(p * 2.2 + uTime * 0.2);
  float foam = 1.0 - smoothstep(run * 0.6, run + 0.25, vShore + edge * 0.35);
  float second = smoothstep(0.1, 0.0, abs(vShore - 1.6 - run * 1.6 + edge * 0.5)) * 0.45;
  float lace = smoothstep(0.35, 0.75, noise(p * 3.5 - uTime * 0.3));
  foam = max(foam * (0.7 + 0.3 * lace), second * lace);
  color = mix(color, vec3(2.4, 2.5, 2.5), clamp(foam, 0.0, 1.0) * (1.0 - smoothstep(30.0, 80.0, distance)));
  // The far sea fades to an even blue, and into a thin haze at the horizon.
  color = mix(color, FAR_SEA, smoothstep(80.0, 900.0, distance) * 0.7);
  color = mix(color, HORIZON * 0.9, smoothstep(700.0, 2400.0, distance) * 0.55);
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
