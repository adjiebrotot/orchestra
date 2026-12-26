import { ShaderChunk } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';

import { GRAINS, GRAIN_REACH, GRAIN_STEP } from '@pawchestra/core/models/grain.ts';
import type { Grain } from '@pawchestra/core/models/grain.ts';

/** The pattern of a wood, as a solid through the part. The lengths are in meters. */
interface WoodLook {
  /** The distance between two growth rings. */
  readonly ring: number;
  /** The distance from the part to the middle of the tree. A long distance gives straight lines. */
  readonly pith: number;
  /** The wander of a ring from its circle. */
  readonly wander: number;
  /** The depth of the dark line of a ring, as an exponent on the color. */
  readonly rings: number;
  /** The depth of the fibers and the pores. */
  readonly fibers: number;
  /** The depth of the slow change of the tone. */
  readonly tone: number;
  /** The distance between two flames, the bright bands across the grain of a figured maple. */
  readonly flame: number;
  /** The depth of the flames. 0 is a plain wood. */
  readonly flames: number;
}

/**
 * The patterns of the woods (design 4.5, materials). The rings are wider than on a real part, so
 * that they read at the size of the players on the stage.
 */
export const WOOD_LOOK = {
  spruce: {
    ring: 0.0034,
    pith: 0.9,
    wander: 0.003,
    rings: 0.2,
    fibers: 0.16,
    tone: 0.3,
    flame: 0.02,
    flames: 0.03,
  },
  maple: {
    ring: 0.03,
    pith: 0.3,
    wander: 0.02,
    rings: 0.1,
    fibers: 0.14,
    tone: 0.22,
    flame: 0.014,
    flames: 0.16,
  },
  ebony: {
    ring: 0.01,
    pith: 0.2,
    wander: 0.01,
    rings: 0.07,
    fibers: 0.12,
    tone: 0.08,
    flame: 0.02,
    flames: 0,
  },
  beech: {
    ring: 0.016,
    pith: 0.13,
    wander: 0.03,
    rings: 0.3,
    fibers: 0.26,
    tone: 0.2,
    flame: 0.05,
    flames: 0.04,
  },
  rosewood: {
    ring: 0.012,
    pith: 0.09,
    wander: 0.03,
    rings: 0.34,
    fibers: 0.24,
    tone: 0.26,
    flame: 0.03,
    flames: 0.05,
  },
} as const satisfies Partial<Record<Grain, WoodLook>>;

/** The wear of the other materials (design 4.5, materials). */
interface WearLook {
  /** The size of a spot, in meters. */
  readonly size: number;
  /** The change of the color, as an exponent on it. */
  readonly tone: number;
  /** The change of the roughness. */
  readonly rough: number;
  /** The height of the relief, as a part of the size of a spot. */
  readonly relief: number;
}

export const WEAR_LOOK = {
  brass: { size: 0.035, tone: 0.16, rough: 0.12, relief: 0 },
  copper: { size: 0.03, tone: 0.09, rough: 0.12, relief: 0.012 },
  steel: { size: 0.03, tone: 0.05, rough: 0.1, relief: 0 },
  paint: { size: 0.0016, tone: 0.06, rough: 0.16, relief: 0.03 },
  leather: { size: 0.0035, tone: 0.3, rough: 0.2, relief: 0.2 },
  felt: { size: 0.0022, tone: 0.3, rough: 0.05, relief: 0.24 },
  skin: { size: 0.05, tone: 0.24, rough: 0.12, relief: 0 },
  paper: { size: 0.0012, tone: 0.04, rough: 0.03, relief: 0.02 },
} as const satisfies Partial<Record<Grain, WearLook>>;

/** Gives the GLSL of a constant array with one `vec4` for each material. */
function table<T>(
  name: string,
  looks: Partial<Record<Grain, T>>,
  values: (look: T) => readonly [number, number, number, number],
): string {
  const rows = GRAINS.map((grain) => {
    const look = looks[grain];
    const row = look ? values(look) : [0, 0, 0, 0];
    return `vec4(${row.map((value) => value.toFixed(5)).join(', ')})`;
  });
  return `const vec4 ${name}[${rows.length}] = vec4[${rows.length}](${rows.join(', ')});`;
}

const GRAIN_VERTEX = /* glsl */ `
attribute vec4 grain;
varying vec4 vGrain;
`;

/** A part with no pattern has the number 0, and a mesh with no attribute gets the number 128. */
const GRAIN_VERTEX_MAIN = /* glsl */ `
vGrain = vec4(grain.xyz * GRAIN_REACH, floor(grain.w * GRAIN_COUNTS + 0.5));
`;

const GRAIN_FRAGMENT = /* glsl */ `
varying vec4 vGrain;

float grainHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float grainNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(grainHash(i), grainHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(grainHash(i + vec3(0.0, 1.0, 0.0)), grainHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(grainHash(i + vec3(0.0, 0.0, 1.0)), grainHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(grainHash(i + vec3(0.0, 1.0, 1.0)), grainHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
`;

/**
 * Changes the color as a layer of varnish does: an exponent above 1 makes it darker and deeper,
 * and an exponent below 1 makes it lighter. Each detail fades to its mean when a pixel is as wide
 * as the detail, so a far part does not flicker.
 */
const GRAIN_MAIN = /* glsl */ `
vec3 grainRelief = vec3(0.0);
{
  vec3 grainAcross = fwidth(vGrain.xyz);
  float grainPixel = max(grainAcross.x, max(grainAcross.y, grainAcross.z));
  int grainKind = int(vGrain.w + 0.5);
  if (grainKind > 0 && grainKind < GRAIN_KINDS) {
    vec3 p = vGrain.xyz;
    vec4 wood = grainWood[grainKind];
    vec4 figure = grainFigure[grainKind];
    vec4 wear = grainWear[grainKind];
    float depth = 0.0;
    float rough = 0.0;
    if (wood.x > 0.0) {
      float drift = grainNoise(vec3(p.x * 5.0, p.yz * 18.0)) - 0.5;
      vec2 fromPith = vec2(p.y + wood.y * 0.36, p.z + wood.y) + drift * wood.z;
      float ring = length(fromPith) / wood.x;
      float ringPart = fract(ring);
      float ringFade = 1.0 - smoothstep(0.3, 0.9, grainPixel / wood.x);
      float late = smoothstep(0.3, 0.88, ringPart) * (1.0 - smoothstep(0.93, 1.0, ringPart));
      float ringDepth = 0.6 + 0.8 * grainHash(vec3(floor(ring), 7.0, 3.0));
      depth += (late * ringDepth - 0.36) * wood.w * ringFade;
      float fiberFade = 1.0 - smoothstep(0.0006, 0.0024, grainPixel);
      if (fiberFade > 0.0) {
        float fiber = grainNoise(vec3(p.x * 32.0, p.yz * 760.0));
        float pore = smoothstep(0.7, 0.95, grainNoise(vec3(p.x * 85.0, p.yz * 1300.0)));
        depth += ((fiber - 0.5) + pore * 0.9) * figure.x * fiberFade;
        rough += (fiber - 0.5) * 0.16 * fiberFade;
      }
      depth += (grainNoise(vec3(p.x * 7.0, p.yz * 46.0)) - 0.5) * figure.y;
      if (figure.w > 0.0) {
        // The flame is a wave of the fibers, so its light side moves with the eye.
        float sway = (grainNoise(vec3(p.x * 22.0, p.yz * 26.0)) - 0.5) * 2.4;
        float tilt = dot(normal, normalize(vViewPosition));
        float wave = sin(6.2832 * p.x / figure.z + sway * 2.4 + tilt * 5.0);
        float flameFade = 1.0 - smoothstep(0.3, 0.8, grainPixel / figure.z);
        float patchy = 0.45 + 0.9 * grainNoise(vec3(p.x * 9.0, p.yz * 34.0 + 5.0));
        depth += wave * patchy * figure.w * flameFade;
        rough += wave * 0.05 * flameFade;
      }
    } else if (wear.x > 0.0) {
      vec3 q = p / wear.x;
      float spotFade = 1.0 - smoothstep(0.3, 1.0, grainPixel / wear.x);
      if (spotFade > 0.0) {
        float spot = grainNoise(q);
        float detail = grainNoise(q * 3.1 + 11.0);
        float mixed = spot * 0.66 + detail * 0.34 - 0.5;
        depth += mixed * 2.0 * wear.y * spotFade;
        rough += mixed * 2.0 * wear.z * spotFade;
        grainRelief = vec3((spot * 0.66 + detail * 0.34) * wear.x * wear.w * spotFade, 1.0, 0.0);
      }
    }
    diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(1e-4)), vec3(max(1.0 + depth, 0.2)));
    roughnessFactor = clamp(roughnessFactor + rough, 0.05, 1.0);
  }
}
`;

/** Turns the normal along the slope of the relief (Mikkelsen 2010, as the bump map of three.js). */
const GRAIN_NORMAL = /* glsl */ `
{
  vec2 grainSlope = vec2(dFdx(grainRelief.x), dFdy(grainRelief.x));
  if (grainRelief.y > 0.5) {
    vec3 grainPx = dFdx(-vViewPosition);
    vec3 grainPy = dFdy(-vViewPosition);
    vec3 grainR1 = cross(grainPy, normal);
    vec3 grainR2 = cross(normal, grainPx);
    float grainDet = dot(grainPx, grainR1) * faceDirection;
    vec3 grainGrad = sign(grainDet) * (grainSlope.x * grainR1 + grainSlope.y * grainR2);
    normal = normalize(abs(grainDet) * normal - grainGrad);
  }
}
`;

/**
 * Draws the material of each part on the instruments and the props (design 4.5, materials): the
 * grain of the woods, and the wear of the metals, the leather, the felt, and the skins. The
 * pattern comes from the attribute `grain` ({@link MeshData.grain}), so it needs no image. Call it
 * in `onBeforeCompile`.
 */
export function addSurfaceGrain(shader: WebGLProgramParametersWithUniforms): void {
  if (
    !shader.vertexShader.includes('#include <begin_vertex>') ||
    !shader.fragmentShader.includes('#include <normal_fragment_begin>') ||
    !shader.fragmentShader.includes('#include <normal_fragment_maps>') ||
    !ShaderChunk.normal_fragment_begin.includes('float faceDirection =')
  ) {
    throw new Error('The shader has no surface chunk of three.js. Update addSurfaceGrain().');
  }
  const count = GRAINS.length;
  const woods: Partial<Record<Grain, WoodLook>> = WOOD_LOOK;
  const wears: Partial<Record<Grain, WearLook>> = WEAR_LOOK;
  const tables = [
    table('grainWood', woods, (w) => [w.ring, w.pith, w.wander, w.rings]),
    table('grainFigure', woods, (w) => [w.fibers, w.tone, w.flame, w.flames]),
    table('grainWear', wears, (w) => [w.size, w.tone, w.rough, w.relief]),
  ].join('\n');
  const counts = (0x7fff / GRAIN_STEP).toFixed(6);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${GRAIN_VERTEX}`)
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n${GRAIN_VERTEX_MAIN.replace('GRAIN_REACH', GRAIN_REACH.toFixed(1)).replace('GRAIN_COUNTS', counts)}`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${GRAIN_FRAGMENT}\n${tables}`)
    .replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>\n${GRAIN_MAIN.replace('GRAIN_KINDS', String(count))}`,
    )
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${GRAIN_NORMAL}`);
}
