import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  LessEqualDepth,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';

import { plankHash, STAGE_CORNER_CUT, STAGE_THICKNESS } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import { hallUnit } from './hall.ts';
import type { QualityTier } from './quality.ts';

/** The maximum number of warm plaza lamppost pools passed into the cobblestone floor shader. */
export const MAX_PLAZA_LAMP_POOLS = 12;

/** The number of snowflakes drawn on each quality tier (design 2.6, 4.5). */
export const SNOW_COUNTS = {
  high: 2000,
  medium: 1150,
  'medium-125': 1000,
  'medium-100': 850,
  low: 450,
} as const satisfies Readonly<Record<QualityTier, number>>;

/** The direction toward the winter moon in the sky dome, normalized in the shader. */
export const MOON_DIRECTION: Vec3 = [0.54, 0.098, -0.835];

/** The vertex shader of the infinite Nordic night sky dome: stays at the far plane at every zoom. */
const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = clip.xyww;
}
`;

/**
 * The fragment shader of the Nordic winter night sky: velvety midnight gradient, crisp stars,
 * luminous winter moon with atmospheric silver halo, subtle northern lights (aurora borealis)
 * curtains high in the sky, and faceted snow-capped Nordic mountain fjord silhouettes along the
 * horizon.
 */
const SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uMoonDir;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Faceted angular ridge profile, echoing low-poly alpine silhouettes around the Nordic fjord.
float mountainRidge(float angle, float freq, float seed) {
  float x = angle * freq + seed;
  float i = floor(x);
  float f = fract(x);
  float h0 = hash21(vec2(i, seed));
  float h1 = hash21(vec2(i + 1.0, seed));
  return mix(h0, h1, f);
}

// Crisp starry layer projected on isotropic spherical coordinates above the horizon.
vec3 starField(vec3 d, float scale, float density, float seed) {
  float lon = atan(d.x, -d.z);
  float lat = asin(clamp(d.y, -1.0, 1.0));
  vec2 uv = vec2(lon * cos(lat), lat) * scale;
  vec2 cell = floor(uv);
  vec2 f = fract(uv) - 0.5;
  float r = hash21(cell + seed);
  if (r < density) {
    return vec3(0.0);
  }
  vec2 offset = (vec2(hash21(cell + seed + 17.3), hash21(cell + seed + 53.7)) - 0.5) * 0.64;
  float dist = length(f - offset);
  float core = smoothstep(0.085, 0.0, dist);
  float twinkle = 0.72 + 0.28 * sin(uTime * (1.2 + 2.6 * fract(r * 31.7)) + r * 62.83);
  float mag = pow(fract(r * 91.3), 2.3);
  vec3 tint = mix(vec3(0.76, 0.90, 1.0), vec3(1.0, 0.92, 0.76), fract(r * 19.1));
  return tint * core * (0.45 + 2.4 * mag) * twinkle;
}

// Ethereal undulating curtains of northern lights arching over the Nordic rooftops and fjord peaks.
vec3 auroraCurtains(vec3 d) {
  float elev = d.y;
  float bandMask = smoothstep(0.024, 0.072, elev) * (1.0 - smoothstep(0.28, 0.56, elev));
  if (bandMask <= 0.001) {
    return vec3(0.0);
  }
  float north = smoothstep(-0.55, 0.25, -d.z);
  float az = atan(d.x, -d.z);
  // Sweeping undulating aurora arcs sweeping gracefully across the northern horizon.
  float arch1 = 0.068 + 0.026 * sin(az * 1.7 + uTime * 0.08 + 0.65 * sin(az * 3.1 - uTime * 0.05));
  float arch2 = 0.112 + 0.030 * cos(az * 2.15 - uTime * 0.06 + 0.5 * sin(az * 1.35 + uTime * 0.04));
  // Sharper luminous bottom edge with tall ethereal vertical rays trailing upward.
  float dy1 = elev - arch1;
  float ribbon1 = exp(-pow(dy1 / (dy1 < 0.0 ? 0.022 : 0.088), 2.0));
  float dy2 = elev - arch2;
  float ribbon2 = exp(-pow(dy2 / (dy2 < 0.0 ? 0.022 : 0.082), 2.0));
  float rays = 0.42 + 0.58 * noise2(vec2(az * 14.0 + uTime * 0.07, elev * 2.4 - uTime * 0.03));
  float fine = 0.58 + 0.42 * noise2(vec2(az * 29.0 - uTime * 0.11, elev * 3.8));
  float curtain = (ribbon1 + 0.72 * ribbon2) * rays * fine * bandMask * north;
  // Luminous Arctic emerald-aqua along the lower rim, fading up into ethereal twilight violet.
  float heightMix = smoothstep(0.07, 0.24, elev);
  vec3 emerald = vec3(0.08, 0.70, 0.50);
  vec3 aqua = vec3(0.09, 0.52, 0.64);
  vec3 violet = vec3(0.28, 0.15, 0.60);
  vec3 color = mix(mix(emerald, aqua, smoothstep(0.04, 0.14, elev)), violet, heightMix);
  return color * curtain * 1.15;
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;

  // Deep velvety Nordic midnight sky gradient.
  vec3 below = vec3(0.003, 0.007, 0.018);
  vec3 horizon = vec3(0.015, 0.035, 0.086);
  vec3 mid = vec3(0.006, 0.016, 0.046);
  vec3 zenith = vec3(0.002, 0.005, 0.016);
  vec3 sky = mix(below, horizon, smoothstep(-0.08, 0.015, y));
  sky = mix(sky, mid, smoothstep(0.015, 0.22, y));
  sky = mix(sky, zenith, smoothstep(0.22, 0.70, y));

  // Luminous winter full moon with subtle crater texture and wide silver-blue atmospheric halo.
  vec3 moonDir = normalize(uMoonDir);
  float moonCos = max(dot(d, moonDir), 0.0);
  float moonHalo = pow(moonCos, 10.0) * 0.07 + pow(moonCos, 76.0) * 0.28;
  sky += vec3(0.56, 0.76, 1.0) * moonHalo;
  float moonDisc = smoothstep(0.9992, 0.99958, moonCos);
  if (moonDisc > 0.001) {
    vec3 moonRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
    vec3 moonUp = cross(moonDir, moonRight);
    vec2 mUv = vec2(dot(d, moonRight), dot(d, moonUp)) * 42.0;
    float maria = 0.82 + 0.18 * noise2(mUv * 2.2 + 3.4);
    sky = mix(sky, vec3(2.55, 2.7, 3.0) * maria, moonDisc);
  }

  // Ethereal aurora curtains and two-scale crisp starfield.
  sky += auroraCurtains(d);
  float starMask = smoothstep(0.016, 0.075, y);
  sky += (starField(d, 34.0, 0.950, 1.0) + starField(d, 68.0, 0.966, 7.0) * 0.65) * starMask;

  // Layered distant snow-capped Nordic fjord mountain ridges tucked cleanly along the horizon.
  float angle = atan(d.x, d.z);
  float farRidge =
    0.014 +
    0.034 * mountainRidge(angle, 3.0, 11.3) +
    0.017 * mountainRidge(angle, 6.8, 27.9);
  float nearRidge =
    0.005 +
    0.016 * mountainRidge(angle, 4.4, 43.1) +
    0.007 * mountainRidge(angle, 9.8, 61.7);

  if (y < farRidge) {
    float snowCap = smoothstep(farRidge - 0.022, farRidge - 0.0025, y);
    float slopeLight = 0.56 + 0.44 * max(dot(normalize(vec3(d.x, 0.22, d.z)), moonDir), 0.0);
    vec3 rock = vec3(0.009, 0.018, 0.042);
    vec3 snow = vec3(0.062, 0.106, 0.192) * slopeLight;
    vec3 farColor = mix(rock, snow, snowCap * 0.9);
    farColor = mix(farColor, horizon * 0.72, 0.20);
    sky = mix(sky, farColor, smoothstep(farRidge, farRidge - 0.0025, y));
  }
  if (y < nearRidge) {
    vec3 pineHill = vec3(0.004, 0.009, 0.022);
    float hillFrost = smoothstep(nearRidge - 0.009, nearRidge, y);
    vec3 nearColor = mix(pineHill, vec3(0.014, 0.028, 0.056), hillFrost * 0.55);
    // Tiny equal-aspect pinprick warm lights from distant hillside cottages on the fjord slope.
    vec2 cabinUv = vec2(angle * 108.0, y * 108.0);
    vec2 cabinCell = floor(cabinUv);
    float r = hash21(cabinCell + 93.1);
    if (r > 0.962 && y > 0.002 && y < nearRidge - 0.004) {
      float dotDist = length(fract(cabinUv) - 0.5);
      nearColor += vec3(1.15, 0.58, 0.18) * smoothstep(0.14, 0.02, dotDist);
    }
    sky = mix(sky, nearColor, smoothstep(nearRidge, nearRidge - 0.002, y));
  }

  gl_FragColor = vec4(sky, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates the infinite Nordic winter night sky dome (design 4.5): stars, moon, subtle northern
 * lights, and snow-capped fjord mountains. It writes no depth and stays at the far plane at every
 * zoom level and in the environment capture.
 *
 * @returns The sky dome mesh.
 */
export function createNightSky(): Mesh {
  const geometry = new SphereGeometry(1, 32, 20);
  const material = new ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uMoonDir: { value: new Vector3(...MOON_DIRECTION).normalize() },
    },
    side: BackSide,
    depthTest: true,
    depthFunc: LessEqualDepth,
    depthWrite: false,
  });
  material.allowOverride = false;
  const mesh = new Mesh(geometry, material);
  mesh.name = 'night-sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

const PLAZA_FLOOR_VERTEX = /* glsl */ `
varying vec2 vFloor;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vFloor = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/**
 * The fragment shader of the snowy Nordic cobblestone plaza ground around the stage: anti-aliased
 * radial stone cobbles, velvety moonlit cobalt-blue snow drifts, crisp snow crystal sparkles,
 * warm honey-amber light spill from the stage and shopfronts, and glowing golden pools beneath
 * each wrought-iron plaza lamppost.
 */
const PLAZA_FLOOR_FRAGMENT = /* glsl */ `
uniform float uHalfSide;
uniform float uCornerCut;
uniform float uUnit;
uniform float uCenterZ;
uniform float uFloorY;
uniform vec3 uMoonDir;
uniform vec3 uLampPools[${MAX_PLAZA_LAMP_POOLS}];
uniform int uLampCount;
varying vec2 vFloor;

float floorHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float floorNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = floorHash(i);
  float b = floorHash(i + vec2(1.0, 0.0));
  float c = floorHash(i + vec2(0.0, 1.0));
  float d = floorHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Signed distance outside the octagonal stage footprint, in meters.
float stageDistance(vec2 p) {
  vec2 q = abs(p);
  float boxD = max(q.x, q.y) - uHalfSide;
  float diagD = (q.x + q.y - (2.0 * uHalfSide - uCornerCut)) * 0.70710678;
  return max(boxD, diagD);
}

void main() {
  vec2 p = vFloor;
  vec2 fromCenter = p - vec2(0.0, uCenterZ);
  float radial = length(fromCenter);
  float angle = atan(fromCenter.x, fromCenter.y);

  // Concentric Nordic civic plaza cobbles with frosty snow nestled softly inside the joints.
  float ringStep = 0.68;
  float ringCoord = radial / ringStep;
  float ringIdx = floor(ringCoord);
  float ringFrac = fract(ringCoord);
  float circumCount = max(14.0, floor(6.28318 * max(radial, 1.0) / 0.84));
  float arcCoord = (angle / 6.28318 + 0.5) * circumCount + mod(ringIdx, 2.0) * 0.5;
  float stoneIdx = floor(arcCoord);
  float stoneFrac = fract(arcCoord);

  float fwR = fwidth(ringCoord);
  float fwA = fwidth(arcCoord);
  float detailFade = 1.0 - smoothstep(0.14, 0.40, max(fwR, fwA));
  float edgeR = min(ringFrac, 1.0 - ringFrac);
  float edgeA = min(stoneFrac, 1.0 - stoneFrac);
  float stoneFace =
    smoothstep(0.03, 0.03 + max(0.09, fwR * 1.5), edgeR) *
    smoothstep(0.03, 0.03 + max(0.09, fwA * 1.5), edgeA);
  stoneFace = mix(0.86, stoneFace, detailFade);
  float stoneTone = floorHash(vec2(stoneIdx, ringIdx));

  // Cool moonlit Nordic granite cobbles with light frosty snow lines in the joints (no dark streaks).
  vec3 cobbleBase = mix(vec3(0.014, 0.026, 0.056), vec3(0.022, 0.038, 0.076), stoneTone);
  vec3 frostJoint = vec3(0.028, 0.052, 0.106);
  vec3 stoneColor = mix(frostJoint, cobbleBase, stoneFace);

  // Subtle decorative circular granite curb border right along the lamppost promenade ring.
  float curbRing = exp(-pow((radial - 0.875 * uUnit) / 0.24, 2.0));
  stoneColor = mix(stoneColor, vec3(0.032, 0.056, 0.112), curbRing * 0.48);

  // Sculpted continuous moonlit snow blankets drifting gently from the houses and stage snowbanks.
  float stageDist = max(stageDistance(p), 0.0);
  float driftNoise =
    floorNoise(p * 0.18 + 3.1) * 0.62 +
    floorNoise(p * 0.52 - 1.7) * 0.28 +
    floorNoise(p * 1.45 + 5.4) * 0.10;
  float outerSnow = smoothstep(0.74 * uUnit, 0.96 * uUnit, radial);
  float nearStageBank = 1.0 - smoothstep(0.15, 1.25, stageDist);
  float snowShare = clamp(
    smoothstep(0.36, 0.78, driftNoise + 0.18) * 0.72 + outerSnow * 0.68 + nearStageBank * 0.65,
    0.0,
    1.0
  );

  // Velvety deep twilight-cobalt snow at night so warm golden lights glow richly over it.
  vec3 snowColor = mix(vec3(0.020, 0.044, 0.100), vec3(0.038, 0.072, 0.158), driftNoise);
  vec3 surface = mix(stoneColor, snowColor, snowShare);

  // Focused warm golden spill hugging the lit orchestra stage perimeter and stage-edge lights.
  float stageReach = 0.135 * uUnit;
  float stageGlow = 1.0 / (1.0 + pow(stageDist / stageReach, 2.2));
  vec3 warmLight = vec3(1.18, 0.56, 0.14) * (0.34 * stageGlow);

  // Warm honey-amber storefront light spilling from the Nordic town windows onto the snow.
  float facadeRing = abs(radial - 1.03 * uUnit);
  float buildingSpill = exp(-pow(facadeRing / (0.165 * uUnit), 2.0));
  float windowWave = 0.60 + 0.40 * sin(angle * 16.0 + 0.5);
  warmLight += vec3(1.22, 0.54, 0.12) * (0.42 * buildingSpill * windowWave);

  // Dramatic glowing amber pools directly beneath each wrought-iron plaza lamppost.
  for (int i = 0; i < ${MAX_PLAZA_LAMP_POOLS}; i++) {
    if (i >= uLampCount) {
      break;
    }
    vec2 dLamp = p - uLampPools[i].xy;
    float rLamp = uLampPools[i].z * 0.86;
    float falloff = 1.0 / (1.0 + dot(dLamp, dLamp) / max(rLamp * rLamp, 0.25));
    warmLight += vec3(1.28, 0.60, 0.14) * (0.78 * falloff * falloff);
  }

  vec3 albedo = mix(vec3(0.17, 0.20, 0.27), vec3(0.45, 0.49, 0.60), snowShare);
  vec3 color = surface + albedo * warmLight;

  // Crisp silvery moonlight sheen on frosted cobbles and tiny crystalline diamond snow glints.
  vec3 worldPos = vec3(p.x, uFloorY, p.y);
  vec3 viewDir = normalize(cameraPosition - worldPos);
  vec3 halfVec = normalize(normalize(uMoonDir) + viewDir);
  float frostSheen = pow(max(halfVec.y, 0.0), 48.0) * (0.04 + 0.06 * (1.0 - snowShare));
  vec2 spUv = p * 18.0;
  vec2 spCell = floor(spUv);
  vec2 spF = fract(spUv) - 0.5;
  float spRand = floorHash(spCell + 41.3);
  vec2 spOff = (vec2(floorHash(spCell + 13.7), floorHash(spCell + 71.1)) - 0.5) * 0.58;
  float spDot = exp(-dot(spF - spOff, spF - spOff) * 120.0);
  float spFlash = smoothstep(0.62, 0.99, sin(spRand * 62.83 + dot(viewDir.xz, vec2(19.0, 27.0))));
  float spFade = 1.0 - smoothstep(0.18, 0.65, max(fwidth(spUv.x), fwidth(spUv.y)));
  float sparkle = step(0.88, spRand) * spDot * spFlash * spFade * snowShare;
  color += vec3(0.50, 0.72, 1.0) * frostSheen + vec3(0.80, 0.92, 1.0) * sparkle * 0.42;

  // Smooth fade at the far edge of the winter ground disk into the midnight horizon.
  float farFade = smoothstep(1.32 * uUnit, 2.15 * uUnit, radial);
  color = mix(color, vec3(0.005, 0.011, 0.028), farFade);

  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates the snowy cobblestone plaza floor beneath and around the stage (design 4.5).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param centerZ The z coordinate of the plaza ring center, in meters.
 * @param lampPools Warm light pool centers and radii `(x, z, radius)` for the plaza lampposts.
 * @returns The floor mesh.
 */
export function createPlazaFloor(
  stageSide: number,
  centerZ: number,
  lampPools: readonly Vec3[],
): Mesh {
  const unit = hallUnit(stageSide);
  const pools: Vector3[] = [];
  for (let i = 0; i < MAX_PLAZA_LAMP_POOLS; i++) {
    const pool = lampPools[i];
    pools.push(pool ? new Vector3(pool[0], pool[1], pool[2]) : new Vector3(0, 0, 1));
  }
  const mesh = new Mesh(
    new CircleGeometry(2.2 * unit, 48),
    new ShaderMaterial({
      vertexShader: PLAZA_FLOOR_VERTEX,
      fragmentShader: PLAZA_FLOOR_FRAGMENT,
      uniforms: {
        uHalfSide: { value: stageSide / 2 },
        uCornerCut: { value: STAGE_CORNER_CUT * stageSide },
        uUnit: { value: unit },
        uCenterZ: { value: centerZ },
        uFloorY: { value: -STAGE_THICKNESS },
        uMoonDir: { value: new Vector3(...MOON_DIRECTION).normalize() },
        uLampPools: { value: pools },
        uLampCount: { value: Math.min(lampPools.length, MAX_PLAZA_LAMP_POOLS) },
      },
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, -STAGE_THICKNESS, centerZ);
  mesh.name = 'plaza-floor';
  return mesh;
}

const SNOW_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float uTime;
uniform float uSpan;
uniform float uHeight;
uniform float uFloorY;
uniform float uCenterZ;
uniform float uPixels;
uniform vec2 uPoolCenter;
uniform float uPoolRadius;
varying vec3 vSnowColor;
varying float vAlpha;
varying float vSpin;

void main() {
  // Stateless continuous vertical fall with gentle swirling Nordic breeze.
  float sizeMix = seed.w;
  float fallSpeed = mix(0.45, 1.05, sizeMix);
  float cycleY = fract(seed.y - (uTime * fallSpeed) / uHeight);
  float y = uFloorY + cycleY * uHeight;

  float breezeX = sin(uTime * 0.42 + seed.z * 25.0 + y * 0.45) * 0.58 + uTime * 0.16;
  float breezeZ = cos(uTime * 0.35 + seed.x * 29.0 + y * 0.38) * 0.5;
  float x = (fract(seed.x + breezeX / (2.0 * uSpan)) - 0.5) * 2.0 * uSpan;
  float z = uCenterZ + (fract(seed.z + breezeZ / (2.0 * uSpan)) - 0.5) * 2.0 * uSpan;

  vec3 worldPos = vec3(x, y, z);
  vec4 view = viewMatrix * vec4(worldPos, 1.0);
  float viewDist = -view.z;
  gl_Position = projectionMatrix * view;

  // Multi-scale snowflakes: crisp delicate specks plus occasional soft foreground bokeh flakes.
  float bokehBoost = step(0.92, sizeMix) * 0.042;
  float flakeMeters = mix(0.032, 0.082, sizeMix * sizeMix) + bokehBoost;
  float px = flakeMeters * projectionMatrix[1][1] * uPixels * 0.5 / max(viewDist, 0.5);
  gl_PointSize = clamp(px, 1.4, 11.5);

  // Fade gently near top/bottom of volume and close to the camera lens so no flake slaps the lens.
  float topFade = smoothstep(0.0, 0.14, 1.0 - cycleY);
  float groundFade = smoothstep(0.0, 0.08, cycleY);
  float nearCamera = smoothstep(1.4, 3.8, viewDist);
  float farCamera = 1.0 - smoothstep(1.65 * uSpan, 2.75 * uSpan, viewDist);
  float sizeDim = clamp(px * 0.58, 0.34, 1.0);
  float bokehSoft = mix(1.0, 0.62, step(0.91, sizeMix));
  vAlpha = topFade * groundFade * nearCamera * farCamera * sizeDim * mix(0.62, 1.08, sizeMix) * bokehSoft;

  // Flakes drifting into the warm stage or town glow shimmer warm gold;
  // flakes high in the midnight air shine crisp silver-blue.
  vec2 toPool = worldPos.xz - uPoolCenter;
  float inStagePool = exp(-dot(toPool, toPool) / max(uPoolRadius * uPoolRadius, 1.0)) *
    (1.0 - smoothstep(2.5, 8.5, y));
  float nearTownGlow = smoothstep(0.72 * uSpan, 1.04 * uSpan, length(worldPos.xz - vec2(0.0, uCenterZ))) *
    (1.0 - smoothstep(1.8, 5.2, y));
  float warmShare = clamp(inStagePool * 0.85 + nearTownGlow * 0.6, 0.0, 1.0);
  vec3 coolSnow = vec3(0.76, 0.88, 1.08);
  vec3 warmSnow = vec3(1.15, 0.92, 0.64);
  vSnowColor = mix(coolSnow, warmSnow, warmShare);
  vSpin = seed.x * 6.2832 + uTime * (seed.w - 0.5) * 1.4;
}
`;

const SNOW_FRAGMENT = /* glsl */ `
varying vec3 vSnowColor;
varying float vAlpha;
varying float vSpin;

void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv) * 2.0;
  // Soft feathered snow bokeh disc with a delicate 6-point crystalline star hint.
  float angle = atan(uv.y, uv.x) + vSpin;
  float crystal = 0.86 + 0.14 * cos(angle * 6.0);
  float disc = exp(-3.4 * r * r) * (1.0 - smoothstep(0.68, 1.0, r)) * crystal;
  gl_FragColor = vec4(vSnowColor * (disc * vAlpha), 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates the volumetric falling snowfield for the Christmas plaza (design 4.5). One draw call
 * renders seeded GPU-animated flakes that catch warm stage and building light near the ground and
 * cool moonlight higher up.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param centerZ The z coordinate of the plaza ring center, in meters.
 * @param tier The initial quality tier.
 * @returns The snow points object.
 */
export function createSnow(stageSide: number, centerZ: number, tier: QualityTier): Points {
  const unit = hallUnit(stageSide);
  const maxCount = Math.max(...Object.values(SNOW_COUNTS));
  const seeds = new Float32Array(maxCount * 4);
  for (let i = 0; i < maxCount; i++) {
    seeds[i * 4] = plankHash(i, 3109);
    seeds[i * 4 + 1] = plankHash(i, 6217);
    seeds[i * 4 + 2] = plankHash(i, 9431);
    seeds[i * 4 + 3] = plankHash(i, 12791);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(maxCount * 3), 3));
  geometry.setAttribute('seed', new BufferAttribute(seeds, 4));
  geometry.setDrawRange(0, SNOW_COUNTS[tier]);
  const material = new ShaderMaterial({
    vertexShader: SNOW_VERTEX,
    fragmentShader: SNOW_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uSpan: { value: 1.18 * unit },
      uHeight: { value: 1.08 * unit },
      uFloorY: { value: -STAGE_THICKNESS },
      uCenterZ: { value: centerZ },
      uPixels: { value: 900 },
      uPoolCenter: { value: new Vector2(0, 0) },
      uPoolRadius: { value: 0.58 * stageSide },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthTest: true,
    depthWrite: false,
  });
  const snow = new Points(geometry, material);
  snow.name = 'snowfall';
  snow.frustumCulled = false;
  snow.renderOrder = 2;
  return snow;
}

/**
 * Sets the number of drawn snowflakes for a quality tier (design 2.6).
 *
 * @param snow The snow points object of {@link createSnow}.
 * @param tier The quality tier.
 */
export function setSnowTier(snow: Points, tier: QualityTier): void {
  snow.geometry.setDrawRange(0, SNOW_COUNTS[tier]);
}
