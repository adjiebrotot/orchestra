import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  LessEqualDepth,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';

import { STAGE_THICKNESS } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import { hallUnit } from './hall.ts';
import type { QualityTier } from './quality.ts';

/** The vertical water level of the coastal sea around the island, in meters. */
export const ISLAND_WATER_Y = -STAGE_THICKNESS - 0.56;

/** The direction toward the late-golden-hour sun sitting low over the coastal horizon. */
export const SUN_DIRECTION: Vec3 = [0.56, 0.135, -0.818];

/** The maximum number of shoreline boulders and jetty pilings passed to the water foam shader. */
export const MAX_ISLAND_REEFS = 18;

/** The radial and angular tessellation of the ocean surface mesh for each quality tier. */
const OCEAN_SEGMENTS = {
  high: [88, 152],
  medium: [70, 116],
  'medium-125': [64, 108],
  'medium-100': [56, 92],
  low: [44, 72],
} as const satisfies Readonly<Record<QualityTier, readonly [number, number]>>;

/**
 * Computes the layout scale of the small island for one stage side, so both a full symphony stage
 * and a tiny chamber quartet sit on an intimate island surrounded closely by sparkling ocean.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The island radial scale unit, in meters.
 */
export function islandUnit(stageSide: number): number {
  return 0.65 * stageSide + 0.35 * hallUnit(stageSide);
}

/**
 * Evaluates the organic asymmetric coastline radius of the small island at one azimuth, in meters.
 * The ocean shader evaluates the exact same harmonic formula so the dry beach, wet shoreline,
 * underwater sandbar, and animated lacy surf foam align to the millimeter.
 *
 * @param angle The azimuth `atan2(x, z)`, in radians.
 * @param unit The island scale unit of {@link islandUnit}, in meters.
 * @returns The coastline radius from the island center, in meters.
 */
export function islandShoreRadius(angle: number, unit: number): number {
  const factor =
    0.88 +
    0.092 * Math.cos(angle - 2.38) +
    0.074 * Math.cos(angle + 2.32) +
    0.048 * Math.cos(2 * angle - 0.45) +
    0.032 * Math.sin(3 * angle + 0.72) +
    0.016 * Math.cos(4 * angle - 1.1);
  return factor * unit;
}

/**
 * Evaluates the smooth seabed and beach height of the island at one horizontal point, in meters.
 * Dry land rises gently from {@link ISLAND_WATER_Y} at the shoreline up to `-STAGE_THICKNESS`
 * around the stage terrace; underwater slopes across a crystal-clear turquoise sandbar shelf into
 * deep sapphire ocean.
 *
 * @param x The world x coordinate, in meters.
 * @param z The world z coordinate, in meters.
 * @param unit The island scale unit of {@link islandUnit}, in meters.
 * @returns The base terrain or seabed elevation, in meters.
 */
export function islandBedHeight(x: number, z: number, unit: number): number {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(x, z);
  const shore = islandShoreRadius(angle, unit);
  const d = (r - shore) / unit;
  if (d <= 0) {
    const t = Math.min(1, Math.max(0, -d / 0.22));
    const smooth = t * t * (3 - 2 * t);
    return ISLAND_WATER_Y + smooth * 0.56;
  }
  const shallow = Math.min(1, d / 0.44);
  const deep = Math.max(0, d - 0.44);
  return ISLAND_WATER_Y - (shallow * shallow * 1.05 + shallow * 0.24 + deep * 4.2);
}

/**
 * Shared GLSL sky, cloud, and golden-hour sunset atmosphere helper used identically by both the
 * infinite coastal sky dome and the Schlick Fresnel reflection pass of the ocean water shader.
 */
const COASTAL_SKY_GLSL = /* glsl */ `
float skyHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float skyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = skyHash(i);
  float b = skyHash(i + vec2(1.0, 0.0));
  float c = skyHash(i + vec2(0.0, 1.0));
  float d = skyHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float skyFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * skyNoise(p);
    p = rot * p * 2.04 + vec2(11.3, 7.1);
    a *= 0.48;
  }
  return v;
}

vec3 sampleCoastalSky(vec3 d, vec3 sunDir, float time, bool includeSunDisc) {
  float y = max(d.y, 0.0);
  float sunDot = max(dot(d, sunDir), 0.0);

  // Deep velvety twilight-azure sky blending seamlessly behind the top-left title, warming into a
  // radiant apricot-gold sunset glow focused behind the lighthouse and sea on the right.
  vec3 zenith = vec3(0.005, 0.018, 0.068);
  vec3 midSky = vec3(0.013, 0.044, 0.132);
  vec3 coolHorizon = vec3(0.030, 0.072, 0.162);
  vec3 warmHorizon = vec3(0.98, 0.40, 0.12);
  float sunBand = pow(sunDot, 4.2);
  vec3 horizon = mix(coolHorizon, warmHorizon, sunBand * 0.94 + 0.04);

  vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.20, y));
  sky = mix(sky, zenith, smoothstep(0.16, 0.58, y));

  // Luminous golden-hour Mie scattering aureole concentrated gracefully around the setting sun.
  float mieWide = pow(sunDot, 9.0) * 0.26;
  float mieTight = pow(sunDot, 52.0) * 0.85;
  sky += vec3(1.30, 0.64, 0.22) * (mieWide + mieTight) * (1.0 - smoothstep(0.28, 0.72, y) * 0.7);

  // Painterly sunlit coastal cumulus clouds with golden-apricot sunlit rims and cobalt shadows.
  if (y > 0.012) {
    vec2 cloudUv = d.xz / (y + 0.25) * 0.88 + vec2(time * 0.0055, -time * 0.0025);
    float n1 = skyFbm(cloudUv * 1.15);
    float n2 = skyFbm(cloudUv * 2.35 + vec2(4.2, -3.1));
    float density = smoothstep(0.50, 0.78, n1 * 0.72 + n2 * 0.36);
    float fadeBand = smoothstep(0.012, 0.11, y) * (1.0 - smoothstep(0.42, 0.74, y));
    float cloudMask = density * fadeBand * 0.72;

    float rimLight = smoothstep(0.46, 0.74, n1) * (0.32 + 0.68 * pow(sunDot, 2.4));
    vec3 cloudShade = mix(vec3(0.045, 0.088, 0.175), vec3(0.28, 0.17, 0.18), pow(sunDot, 2.2));
    vec3 cloudLit = mix(vec3(0.48, 0.45, 0.48), vec3(1.42, 0.74, 0.30), pow(sunDot, 1.8));
    vec3 cloudColor = mix(cloudShade, cloudLit, clamp(rimLight + 0.14, 0.0, 1.0));
    sky = mix(sky, cloudColor, cloudMask);
  }

  if (includeSunDisc) {
    float disc = smoothstep(0.9988, 0.99945, sunDot);
    sky += vec3(4.8, 2.7, 1.15) * disc;
  }
  return sky;
}
`;

const ISLAND_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = clip.xyww;
}
`;

/**
 * The fragment shader of the infinite golden-hour coastal sky dome. Above the horizon it paints
 * the deep azure-to-amber sky, sunlit clouds, and low setting sun; below the horizon it paints
 * matching deep sapphire horizon sea and golden glitter so the 3D ocean blends invisibly to infinity.
 */
const ISLAND_SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
varying vec3 vDir;

${COASTAL_SKY_GLSL}

void main() {
  vec3 d = normalize(vDir);
  vec3 sunDir = normalize(uSunDir);
  vec3 color;

  if (d.y >= 0.0) {
    color = sampleCoastalSky(d, sunDir, uTime, true);
  } else {
    float down = max(-d.y, 0.0005);
    vec3 reflDir = normalize(vec3(d.x, down, d.z));
    vec3 skyRefl = sampleCoastalSky(reflDir, sunDir, uTime, false);
    float fresnel = 0.02 + 0.98 * pow(clamp(1.0 - down, 0.0, 1.0), 5.0);
    vec3 deepSea = vec3(0.004, 0.036, 0.098);
    color = mix(deepSea, skyRefl, fresnel * 0.90);

    vec3 halfVec = normalize(sunDir - d);
    float specWide = pow(max(halfVec.y, 0.0), 32.0) * 0.36;
    float specSpark = pow(max(halfVec.y, 0.0), 240.0) * 1.8;
    color += vec3(1.5, 0.84, 0.32) * (specWide + specSpark) * smoothstep(0.0, 0.055, down);

    vec3 horizonColor = sampleCoastalSky(normalize(vec3(d.x, 0.008, d.z)), sunDir, uTime, false);
    color = mix(horizonColor, color, smoothstep(0.0, 0.048, down));
  }

  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates the infinite golden-hour coastal sky dome for the small island scene (design 4.5). It
 * writes no depth and stays at the far plane at every zoom level and in the environment capture.
 *
 * @returns The sky dome mesh.
 */
export function createIslandSky(): Mesh {
  const geometry = new SphereGeometry(1, 32, 20);
  const material = new ShaderMaterial({
    vertexShader: ISLAND_SKY_VERTEX,
    fragmentShader: ISLAND_SKY_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new Vector3(...SUN_DIRECTION).normalize() },
    },
    side: BackSide,
    depthTest: true,
    depthFunc: LessEqualDepth,
    depthWrite: false,
  });
  material.allowOverride = false;
  const mesh = new Mesh(geometry, material);
  mesh.name = 'island-sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

/**
 * Shared GLSL island coastline and seabed depth function matching {@link islandShoreRadius} and
 * {@link islandBedHeight} verbatim.
 */
const ISLAND_DEPTH_GLSL = /* glsl */ `
float islandShoreR(float angle, float unit) {
  float factor =
    0.88 +
    0.092 * cos(angle - 2.38) +
    0.074 * cos(angle + 2.32) +
    0.048 * cos(2.0 * angle - 0.45) +
    0.032 * sin(3.0 * angle + 0.72) +
    0.016 * cos(4.0 * angle - 1.1);
  return factor * unit;
}

float islandBedY(vec2 p, float unit, float waterY) {
  float r = length(p);
  float angle = atan(p.x, p.y);
  float shore = islandShoreR(angle, unit);
  float d = (r - shore) / unit;
  if (d <= 0.0) {
    float t = clamp(-d / 0.22, 0.0, 1.0);
    float s = t * t * (3.0 - 2.0 * t);
    return waterY + s * 0.56;
  }
  float shallow = min(1.0, d / 0.44);
  float deep = max(0.0, d - 0.44);
  return waterY - (shallow * shallow * 1.05 + shallow * 0.24 + deep * 4.2);
}
`;

/**
 * The vertex shader of the ocean surface: 6 directional Gerstner swells damped gently across the
 * shallow coastal sandbar, producing true 3D rolling waves, analytical wave normals, and crest
 * elevation for backlit emerald-jade subsurface scattering and subtle whitecap hints.
 */
const OCEAN_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uUnit;
uniform float uWaterY;
varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveCrest;
varying float vViewDist;

${ISLAND_DEPTH_GLSL}

void addGerstner(
  vec2 pos,
  vec2 dir,
  float steepness,
  float wavelength,
  float speed,
  float damp,
  inout vec3 offset,
  inout vec3 tangent,
  inout vec3 binormal
) {
  float k = 6.2831853 / wavelength;
  float c = sqrt(9.81 / k) * speed;
  vec2 d = normalize(dir);
  float f = k * (dot(d, pos) - c * uTime);
  float a = (steepness * damp) / k;
  float s = sin(f);
  float co = cos(f);

  offset.x += d.x * (a * co);
  offset.y += a * s;
  offset.z += d.y * (a * co);

  float wa = k * a;
  tangent += vec3(-d.x * d.x * wa * s, d.x * wa * co, -d.x * d.y * wa * s);
  binormal += vec3(-d.x * d.y * wa * s, d.y * wa * co, -d.y * d.y * wa * s);
}

void main() {
  vec4 baseWorld = modelMatrix * vec4(position, 1.0);
  float bedY = islandBedY(baseWorld.xz, uUnit, uWaterY);
  float baseDepth = max(uWaterY - bedY, 0.0);
  float swellDamp = smoothstep(0.04, 1.20, baseDepth);
  float farDamp = 1.0 - smoothstep(4.5 * uUnit, 14.0 * uUnit, length(baseWorld.xz));
  float damp = swellDamp * (0.28 + 0.72 * farDamp);

  vec3 offset = vec3(0.0);
  vec3 tangent = vec3(1.0, 0.0, 0.0);
  vec3 binormal = vec3(0.0, 0.0, 1.0);

  addGerstner(baseWorld.xz, vec2(0.84, 0.54), 0.105, 11.2, 0.62, damp, offset, tangent, binormal);
  addGerstner(baseWorld.xz, vec2(-0.56, 0.83), 0.090, 7.4, 0.66, damp, offset, tangent, binormal);
  addGerstner(baseWorld.xz, vec2(0.32, -0.95), 0.075, 4.9, 0.70, damp, offset, tangent, binormal);
  addGerstner(baseWorld.xz, vec2(-0.91, -0.41), 0.060, 3.4, 0.74, damp, offset, tangent, binormal);
  addGerstner(baseWorld.xz, vec2(0.66, -0.75), 0.048, 2.3, 0.78, damp, offset, tangent, binormal);
  addGerstner(baseWorld.xz, vec2(-0.24, 0.97), 0.038, 1.65, 0.82, damp, offset, tangent, binormal);

  vec3 displaced = baseWorld.xyz + offset;
  vWorldPos = displaced;
  vWaveNormal = normalize(cross(binormal, tangent));
  vWaveCrest = clamp(offset.y * 4.5 + 0.30, 0.0, 1.45);

  vec4 viewPos = viewMatrix * vec4(displaced, 1.0);
  vViewDist = -viewPos.z;
  gl_Position = projectionMatrix * viewPos;
}
`;

/**
 * The fragment shader of the ultra-realistic yet art-style-consistent coastal ocean: 6 directional
 * trochoidal micro-wave octaves with analytical gradients and fwidth filtering for crisp glassy
 * liquid facets, Snell-refracted rippled golden sand, sharp filigree animated underwater sun
 * caustics, jewel-like Beer-Lambert turquoise-to-sapphire depth absorption, backlit emerald-jade
 * wave-crest subsurface scattering, Schlick Fresnel reflections of the golden-hour sky and clouds,
 * dual-lobe HDR GGX liquid-gold sun glitter, and tight organic lacy surf foam hugging the wet
 * beach, coastal boulders, and wooden jetty pilings.
 */
const OCEAN_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uUnit;
uniform float uWaterY;
uniform float uFarDist;
uniform vec3 uSunDir;
uniform vec3 uReefs[${MAX_ISLAND_REEFS}];
uniform int uReefCount;
varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveCrest;
varying float vViewDist;

${COASTAL_SKY_GLSL}
${ISLAND_DEPTH_GLSL}

// Delicate filigree underwater sun caustics shimmering naturally beneath the shallow glass surface.
float causticWeb(vec2 p, float t) {
  vec2 q1 = p * 2.05 + vec2(t * 0.22, -t * 0.17);
  vec2 q2 = p * 2.75 - vec2(t * 0.19, t * 0.24);
  float a = sin(q1.x * 2.4 + cos(q1.y * 2.1 + t * 0.55)) + cos(q1.y * 2.5 - sin(q1.x * 1.9 - t * 0.45));
  float b = sin(q2.x * 2.6 - sin(q2.y * 2.2 - t * 0.62)) + cos(q2.y * 2.3 + cos(q2.x * 2.4 + t * 0.48));
  float f1 = pow(clamp(1.0 - abs(a) * 0.55, 0.0, 1.0), 5.2);
  float f2 = pow(clamp(1.0 - abs(b) * 0.55, 0.0, 1.0), 5.2);
  return clamp(f1 * 0.65 + f2 * 0.55 + f1 * f2 * 0.85, 0.0, 1.25);
}

// Analytical 6-train trochoidal micro-wave normal gradient for crisp glassy liquid water facets.
vec2 liquidWaveGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
  // Each wave has crisp peaked crests (pow-shaped trochoidal steepness) for realistic liquid glints.
  vec2 d1 = vec2(0.86, 0.51);
  float ph1 = dot(p, d1) * 1.85 - t * 1.65;
  g += d1 * cos(ph1) * (0.055 + 0.025 * sin(ph1));

  vec2 d2 = vec2(-0.62, 0.78);
  float ph2 = dot(p, d2) * 2.55 - t * 2.05;
  g += d2 * cos(ph2) * (0.048 + 0.022 * sin(ph2));

  vec2 d3 = vec2(0.41, -0.91);
  float ph3 = dot(p, d3) * 3.70 - t * 2.45;
  g += d3 * cos(ph3) * (0.038 + 0.016 * sin(ph3));

  vec2 d4 = vec2(-0.92, -0.39);
  float ph4 = dot(p, d4) * 5.20 - t * 2.85;
  g += d4 * cos(ph4) * 0.028;

  vec2 d5 = vec2(0.71, -0.70);
  float ph5 = dot(p, d5) * 7.60 - t * 3.35;
  g += d5 * cos(ph5) * 0.020;

  vec2 d6 = vec2(-0.28, 0.96);
  float ph6 = dot(p, d6) * 10.8 - t * 3.90;
  g += d6 * cos(ph6) * 0.013;

  // Gentle organic cross-chop modulation so wave trains never look periodic.
  float warp = skyNoise(p * 0.55 + vec2(t * 0.14, -t * 0.11));
  return g * (0.72 + 0.56 * warp);
}

// Physically-based GGX normal distribution for crisp HDR sun diamonds across the waves.
float ggxDistribution(float NdotH, float alpha) {
  float a2 = alpha * alpha;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / (3.14159265 * denom * denom + 1e-5);
}

void main() {
  vec2 p = vWorldPos.xz;
  float bedY = islandBedY(p, uUnit, uWaterY);

  // Submerged rocky shelves around shoreline boulders and wooden jetty pilings.
  float reefProximity = 0.0;
  for (int i = 0; i < ${MAX_ISLAND_REEFS}; i++) {
    if (i >= uReefCount) {
      break;
    }
    vec2 dr = p - uReefs[i].xy;
    float rr = uReefs[i].z;
    float dist = length(dr);
    float shelf = 1.0 - smoothstep(rr * 0.55, rr * 1.85, dist);
    reefProximity = max(reefProximity, shelf);
    bedY = max(bedY, uWaterY - 0.12 - (1.0 - shelf) * 0.95);
  }

  float rawDepth = vWorldPos.y - bedY;
  if (rawDepth < -0.05) {
    discard;
  }
  float depth = max(rawDepth, 0.0);

  // Distance & fwidth-filtered analytical liquid wave normals (glassy close up, silky at horizon).
  float pixelFootprint = max(fwidth(p.x), fwidth(p.y));
  float detailFade = 1.0 - smoothstep(0.05, 0.44, pixelFootprint);
  vec2 waveG = liquidWaveGrad(p, uTime);
  float waveAmp = (1.02 + 0.42 * smoothstep(0.12, 1.3, depth)) * detailFade;
  vec3 N = normalize(vWaveNormal + vec3(-waveG.x, 0.0, -waveG.y) * waveAmp);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float NdotV = max(dot(N, V), 0.001);

  // 1. Snell-refracted shallow seabed: sunlit golden sand with gentle wave-carved ripples.
  vec2 refractPos = p + N.xz * clamp(depth * 0.36, 0.0, 0.60);
  float sandRipple = sin(length(refractPos) * 5.8 + skyNoise(refractPos * 0.75) * 3.2) * 0.5 + 0.5;
  float sandGrain = skyNoise(refractPos * 2.1);
  vec3 warmSand = mix(vec3(0.35, 0.26, 0.14), vec3(0.50, 0.38, 0.22), sandRipple * 0.45 + sandGrain * 0.55);
  vec3 reefStone = vec3(0.10, 0.15, 0.18);
  vec3 bedAlbedo = mix(warmSand, reefStone, reefProximity * 0.7);

  // Delicate filigree animated sun caustics shimmering beneath the glassy shallow water.
  float caustics = causticWeb(refractPos, uTime);
  float causticFade = smoothstep(0.03, 0.18, depth) * exp(-depth * 1.15) * detailFade;
  vec3 seabedLit =
    bedAlbedo * (0.62 + 0.50 * max(L.y, 0.15)) +
    vec3(0.52, 0.88, 0.78) * caustics * causticFade * 0.62;

  // 2. Jewel-like Beer-Lambert optical absorption: crystal clear sand -> emerald turquoise -> deep sapphire.
  vec3 transmittance = exp(-depth * vec3(1.18, 0.30, 0.15));
  vec3 shallowScatter = vec3(0.007, 0.155, 0.205);
  vec3 midScatter = vec3(0.005, 0.078, 0.148);
  vec3 deepScatter = vec3(0.003, 0.032, 0.092);
  vec3 waterBody = mix(shallowScatter, midScatter, smoothstep(0.22, 1.35, depth));
  waterBody = mix(waterBody, deepScatter, smoothstep(1.35, 3.4, depth));
  vec3 refracted = mix(waterBody, seabedLit, transmittance);

  // 3. Backlit emerald-aquamarine subsurface scattering shining through sunlit wave crests.
  vec3 sssHalf = normalize(-L + N * 0.45);
  float sssView = pow(clamp(dot(V, sssHalf), 0.0, 1.0), 3.4);
  float sssForward = pow(clamp(dot(V, -L), 0.0, 1.0), 2.2);
  float sssCrest = smoothstep(0.16, 1.10, vWaveCrest) * smoothstep(0.18, 1.15, depth);
  vec3 sssGlow = vec3(0.035, 0.48, 0.42) * (sssView * 0.95 + sssForward * 0.22) * sssCrest;
  refracted += sssGlow;

  // 4. Crisp Schlick Fresnel reflection of the golden-hour sky, clouds, and subtle island glow.
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.012);
  vec3 skyRefl = sampleCoastalSky(R, L, uTime, false);
  float nearIsland = exp(-max(length(p) - 0.90 * uUnit, 0.0) / (0.42 * uUnit));
  skyRefl += vec3(0.22, 0.13, 0.05) * nearIsland * (1.0 - smoothstep(0.04, 0.42, R.y)) * 0.35;
  float fresnel = 0.02 + 0.98 * pow(clamp(1.0 - NdotV, 0.0, 1.0), 5.0);
  vec3 color = mix(refracted, skyRefl, fresnel * 0.92);

  // 5. Dual-lobe physically-based GGX liquid-gold sun glitter path (HDR sparkle + silky reflection).
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float NdotL = max(dot(N, L), 0.0);
  float roughSpark = clamp(0.026 + pixelFootprint * 0.14, 0.026, 0.24);
  float roughBroad = clamp(0.16 + pixelFootprint * 0.20, 0.16, 0.40);
  float specSpark = ggxDistribution(NdotH, roughSpark) * (0.15 + 0.85 * fresnel) * NdotL;
  float specBroad = ggxDistribution(NdotH, roughBroad) * (0.04 + 0.50 * fresnel) * NdotL;
  color += vec3(1.85, 1.05, 0.42) * min(specSpark * 0.16, 4.4);
  color += vec3(1.18, 0.64, 0.24) * min(specBroad * 0.15, 0.68);

  // 6. Tight, crisp, organic lacy surf foam right at the wet shoreline, boulders, and jetty pilings.
  float foamNoise1 = skyFbm(p * 2.1 + vec2(uTime * 0.16, -uTime * 0.12));
  float foamNoise2 = skyNoise(p * 6.2 - vec2(uTime * 0.24, uTime * 0.18));
  float foamWeb = smoothstep(0.42, 0.72, foamNoise1 * 0.68 + foamNoise2 * 0.40);

  // Tight rhythmic surf curls kissing the wet sand (leaving the turquoise shallows glass-clear!).
  float swashZone = 1.0 - smoothstep(0.0, 0.26, depth);
  float curl1 = sin(depth * 24.0 - uTime * 2.25 + foamNoise1 * 4.5);
  float swashRibbon = smoothstep(0.45, 0.88, curl1) * swashZone * foamWeb;
  float edgeTongue = (1.0 - smoothstep(0.0, 0.068, depth)) * (0.58 + 0.42 * foamWeb);
  float reefRing =
    smoothstep(0.28, 0.92, reefProximity) *
    (0.32 + 0.68 * smoothstep(0.25, 0.85, sin(uTime * 2.35 + foamNoise1 * 6.0))) *
    foamWeb *
    0.85;
  float crestCap = smoothstep(0.95, 1.28, vWaveCrest) * smoothstep(0.60, 0.84, foamNoise1) * 0.28;
  float foam = clamp(max(max(swashRibbon * 0.82, edgeTongue * 0.92), max(reefRing, crestCap)), 0.0, 0.92);

  vec3 foamColor = mix(vec3(0.58, 0.74, 0.82), vec3(1.10, 0.96, 0.78), 0.42 + 0.58 * NdotL);
  color = mix(color, foamColor, foam);

  // Soft wet-sand contact alpha at the very water's edge + seamless fade into the sky-dome sea.
  float shoreAlpha = smoothstep(-0.015, 0.055, rawDepth);
  float farAlpha = 1.0 - smoothstep(uFarDist * 0.56, uFarDist * 0.90, vViewDist);
  float alpha = shoreAlpha * farAlpha;
  if (alpha < 0.004) {
    discard;
  }

  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

/**
 * Builds the radially-graded polar mesh of the ocean surface: dense rings near the island shore,
 * sandy cove, and wooden jetty for smooth 3D Gerstner waves, expanding cleanly out toward the
 * horizon.
 *
 * @param unit The island scale unit, in meters.
 * @param rings Number of concentric radial rings.
 * @param sectors Number of angular sectors around the island.
 * @returns The ocean buffer geometry lying in the XZ plane at `y = 0`.
 */
function createOceanGeometry(unit: number, rings: number, sectors: number): BufferGeometry {
  const rMin = 0.52 * unit;
  const rMax = 16.0 * unit;
  const vertCount = (rings + 1) * (sectors + 1);
  const positions = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  let vi = 0;
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const radius = rMin + (rMax - rMin) * t ** 2.35;
    for (let s = 0; s <= sectors; s++) {
      const a = (s / sectors) * Math.PI * 2;
      positions[vi * 3] = Math.sin(a) * radius;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = Math.cos(a) * radius;
      vi++;
    }
  }

  const stride = sectors + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sectors; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * Creates the ultra-realistic stylized coastal ocean mesh surrounding the small island
 * (design 4.5).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tier The quality tier, which sets the wave mesh tessellation.
 * @param reefs Shoreline boulders and jetty pilings `(x, z, radius)` for local reef foam.
 * @returns The ocean water mesh.
 */
export function createIslandOcean(
  stageSide: number,
  tier: QualityTier,
  reefs: readonly Vec3[],
): Mesh {
  const unit = islandUnit(stageSide);
  const [rings, sectors] = OCEAN_SEGMENTS[tier];
  const reefUniforms: Vector3[] = [];
  for (let i = 0; i < MAX_ISLAND_REEFS; i++) {
    const reef = reefs[i];
    reefUniforms.push(reef ? new Vector3(reef[0], reef[1], reef[2]) : new Vector3(0, 0, 0.1));
  }
  const geometry = createOceanGeometry(unit, rings, sectors);
  const material = new ShaderMaterial({
    vertexShader: OCEAN_VERTEX,
    fragmentShader: OCEAN_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uUnit: { value: unit },
      uWaterY: { value: ISLAND_WATER_Y },
      uFarDist: { value: 60 },
      uSunDir: { value: new Vector3(...SUN_DIRECTION).normalize() },
      uReefs: { value: reefUniforms },
      uReefCount: { value: Math.min(reefs.length, MAX_ISLAND_REEFS) },
    },
    transparent: true,
    depthWrite: true,
  });
  material.allowOverride = false;
  const mesh = new Mesh(geometry, material);
  mesh.position.y = ISLAND_WATER_Y;
  mesh.name = 'island-ocean';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * Updates the ocean mesh tessellation when the user switches quality tier (design 2.6).
 *
 * @param ocean The ocean mesh of {@link createIslandOcean}.
 * @param stageSide The stage side `S`, in meters.
 * @param tier The new quality tier.
 */
export function setIslandOceanTier(ocean: Mesh, stageSide: number, tier: QualityTier): void {
  const [rings, sectors] = OCEAN_SEGMENTS[tier];
  const next = createOceanGeometry(islandUnit(stageSide), rings, sectors);
  ocean.geometry.dispose();
  ocean.geometry = next;
}

const SEABIRD_VERTEX = /* glsl */ `
attribute vec4 orbit;
attribute float wingWeight;
uniform float uTime;
varying vec3 vColor;
void main() {
  vColor = color;
  float angle = orbit.w + uTime * orbit.z;
  float flapPhase = uTime * (4.6 + orbit.z * 5.0) + orbit.w * 7.0;
  float glide = 0.25 + 0.75 * smoothstep(-0.3, 0.6, sin(uTime * 0.45 + orbit.w * 3.0));
  float wingLift = sin(flapPhase) * 0.16 * wingWeight * glide;

  vec3 local = position;
  local.y += wingLift;

  float bank = 0.22;
  float cb = cos(bank);
  float sb = sin(bank);
  vec3 banked = vec3(local.x * cb - local.y * sb, local.x * sb + local.y * cb, local.z);

  float ca = cos(angle);
  float sa = sin(angle);
  vec3 rotated = vec3(banked.x * ca + banked.z * sa, banked.y, -banked.x * sa + banked.z * ca);
  vec3 center = vec3(sin(angle) * orbit.x, orbit.y + sin(angle * 2.0) * 0.45, cos(angle) * orbit.x);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(center + rotated, 1.0);
}
`;

const SEABIRD_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates a small flock of low-poly white coastal seabirds soaring lazily high over the sunlit sea
 * and horizon (design 4.5). Motion runs statelessly on the GPU from `uTime` and freezes cleanly
 * when reduced motion is on.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The soaring seabirds mesh.
 */
export function createSeabirds(stageSide: number): Mesh {
  const unit = islandUnit(stageSide);
  const birds: readonly (readonly [
    r: number,
    y: number,
    speed: number,
    phase: number,
    size: number,
  ])[] = [
    [1.85 * unit, 7.2, 0.11, 2.7, 0.36],
    [2.05 * unit, 8.0, 0.1, 3.2, 0.34],
    [2.25 * unit, 8.6, 0.095, 3.7, 0.38],
    [1.95 * unit, 7.5, 0.12, 2.2, 0.32],
    [2.38 * unit, 9.2, 0.085, 4.1, 0.36],
  ];

  const positions: number[] = [];
  const colors: number[] = [];
  const orbits: number[] = [];
  const weights: number[] = [];

  const pushTri = (
    a: Vec3,
    b: Vec3,
    c: Vec3,
    wa: number,
    wb: number,
    wc: number,
    col: readonly [number, number, number],
    orb: readonly [number, number, number, number],
  ): void => {
    positions.push(...a, ...b, ...c);
    colors.push(...col, ...col, ...col);
    orbits.push(...orb, ...orb, ...orb);
    weights.push(wa, wb, wc);
  };

  for (const [r, y, speed, phase, s] of birds) {
    const orb: readonly [number, number, number, number] = [r, y, speed, phase];
    const white: readonly [number, number, number] = [0.92, 0.88, 0.8];
    const tip: readonly [number, number, number] = [0.22, 0.24, 0.28];
    const nose: Vec3 = [0, 0, s * 0.65];
    const tail: Vec3 = [0, 0, -s * 0.55];
    const midL: Vec3 = [-s * 0.55, s * 0.08, s * 0.08];
    const midR: Vec3 = [s * 0.55, s * 0.08, s * 0.08];
    const tipL: Vec3 = [-s * 1.15, s * 0.02, -s * 0.22];
    const tipR: Vec3 = [s * 1.15, s * 0.02, -s * 0.22];

    pushTri(nose, midL, tail, 0, 0.55, 0, white, orb);
    pushTri(nose, tail, midL, 0, 0, 0.55, white, orb);
    pushTri(nose, tail, midR, 0, 0, 0.55, white, orb);
    pushTri(nose, midR, tail, 0, 0.55, 0, white, orb);

    pushTri(midL, tipL, tail, 0.55, 1, 0, tip, orb);
    pushTri(midL, tail, tipL, 0.55, 0, 1, tip, orb);
    pushTri(midR, tipR, tail, 0.55, 0, 1, tip, orb);
    pushTri(midR, tipR, tail, 0.55, 1, 0, tip, orb);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('orbit', new BufferAttribute(new Float32Array(orbits), 4));
  geometry.setAttribute('wingWeight', new BufferAttribute(new Float32Array(weights), 1));

  const material = new ShaderMaterial({
    vertexShader: SEABIRD_VERTEX,
    fragmentShader: SEABIRD_FRAGMENT,
    vertexColors: true,
    uniforms: {
      uTime: { value: 0 },
    },
  });
  material.allowOverride = false;
  const mesh = new Mesh(geometry, material);
  mesh.name = 'island-seabirds';
  mesh.frustumCulled = false;
  return mesh;
}
