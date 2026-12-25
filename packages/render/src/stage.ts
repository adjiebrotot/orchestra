import { Group, Mesh, MeshPhysicalMaterial, ShaderChunk, Vector3, Vector4 } from 'three';
import type { Texture } from 'three';

import { STAGE_COLORS } from '@pawchestra/core/models/props.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import {
  CLASSIC_STAGE,
  PODIUM_FROM_FRONT,
  PODIUM_SIZE,
  STAGE_CORNER_CUT,
  STAGE_LIP,
  STAGE_THICKNESS,
  WALNUT_PARTS,
  buildStage,
  stagePartsOf,
} from '@pawchestra/core/models/stage.ts';
import type { StageBuild, StageColors, StageParts } from '@pawchestra/core/models/stage.ts';
import { createGeometry } from './geometry.ts';
import { shadowChunkWithSamples } from './shadow-chunk.ts';
import { addLightPool } from './light-pool.ts';
import type { PoolUniforms } from './light-pool.ts';
import { addRimLight } from './rim-light.ts';
import type { RimUniforms } from './rim-light.ts';
import { noBakeTexture } from './stage-bake.ts';
import { noStageTextUniforms } from './stage-text.ts';
import type { StageTextUniforms } from './stage-text.ts';

/**
 * The finish of the stage wood (design 4.5, materials): walnut with a soft sheen under a thin
 * lacquer. The diffuse light of the wood gives most of the light of the planks, so the lit floor
 * keeps the warm color of the wood, as in `orchestra-latest.png`. The pool of the stage lights
 * (`addLightPool()`) sets the width of the lit area.
 */
export const STAGE_FINISH = {
  /** The roughness of the wood below the lacquer, before the grain: a broad, soft sheen. */
  roughness: 0.6,
  /** The largest change of the wood color by the grain, as a factor. */
  grain: 0.16,
  grainRoughness: 0.12,
  /** The largest change of the wood color by the growth rings of a plank, as an exponent. */
  figure: 0.34,
  /** The width of one growth ring, in meters: wide enough to read beside a player. */
  ring: 0.0085,
  /** The change of the wood color by the fibers and the pores in a close shot, as an exponent. */
  fibers: 0.3,
  /**
   * The factor of the direct gloss of the lights on the wood below the lacquer. A gloss has the
   * color of the light, and the factor 2.0 of a broad gloss made the lit floor pale: a saturation
   * of 0.39 against 0.54 to 0.60 in `orchestra-latest.png` (`pnpm look-lab`). The side lights
   * are a warm white, so their gloss pales the floor more, and 0.5 gave 0.44.
   */
  specular: 0.35,
  /**
   * The largest change of the roughness from one plank to the next. Each plank has its own tone in
   * its vertex colors (`plankColor()` of `packages/core/src/models/stage.ts`), but the gloss of the
   * key light was the same on each plank, and it hid the tones. A gloss of its own shows each
   * plank.
   */
  plankRoughness: 0.2,
  /** The largest change of the direct gloss from one plank to the next, as a factor. */
  plankGloss: 0.6,
  /**
   * The part of the gloss that the dark line between two planks keeps. A seam is a groove, so it
   * reflects little light. With the full gloss, the seams did not show in the default view.
   */
  seamGloss: 0.35,
  /**
   * The strength of the lacquer layer above the wood, from 0 to 1. It gives the glare of the key
   * light on the floor in front of the podium. With 0.6, the podium top was almost white in the
   * default view, and 0.3 still paled the lit floor.
   */
  clearcoat: 0.3,
  clearcoatRoughness: 0.25,
} as const;

/**
 * The baked light of the sides of the stage (design 4.5, scene colors): the light of the lit floor
 * and of the hall on the skirt and on the raised lip of the edge. The key light reaches the skirt
 * only at a flat angle and at the dark edge of its pool. With no baked light and the key light
 * behind the orchestra, the skirt was black (a value of 4 against 33 in `mockup.png`), and the
 * edge had 40 against 74. The light is a part of the base color, and
 * it falls off from the middle of the stage to its corners.
 */
export const SIDE_GLOW = {
  /** The light of the skirt, as a part of its base color. */
  skirt: 0.8,
  /** The light of the lip of the edge, as a part of its base color. */
  edge: 0.25,
  /** The part of the light that the corners lose. */
  fade: 0.6,
} as const;

/** The look of the stage of the reference images: walnut planks under a thin lacquer. */
export const CLASSIC_LOOK: StageLook = {
  build: CLASSIC_STAGE,
  finish: { ...STAGE_FINISH, sideGlow: 1 },
};

/** The finish of the stage top in one stage style: the values of {@link STAGE_FINISH}. */
export interface StageFinish {
  readonly roughness: number;
  readonly grain: number;
  readonly grainRoughness: number;
  readonly specular: number;
  readonly plankRoughness: number;
  readonly plankGloss: number;
  readonly seamGloss: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  /** The factor of the baked light of the skirt and the edge ({@link SIDE_GLOW}). */
  readonly sideGlow: number;
}

/** The look of the stage in one stage style (design 4.5, stage style): the build and the finish. */
export interface StageLook {
  readonly build: StageBuild;
  readonly finish: StageFinish;
}

/**
 * The uniforms of the finish of the stage. The stage of each layout shares them, so a new stage
 * style shows at once on the shown stage.
 */
export interface StageFinishUniforms {
  readonly uGrain: { value: number };
  readonly uGrainRoughness: { value: number };
  readonly uSpecular: { value: number };
  readonly uSeamColor: { value: Vector3 };
  /** The skirt color of the style, for the steps of the choir risers (`uStepTone`). */
  readonly uSkirtColor: { value: Vector3 };
  /** The plank roughness, the plank gloss, and the seam gloss. */
  readonly uPlank: { value: Vector3 };
  /** The light of the skirt, the light of the edge, and the fade to the corners. */
  readonly uSideGlow: { value: Vector3 };
}

/**
 * Creates the uniforms of the finish of the classic stage.
 *
 * @returns New uniforms.
 */
export function classicFinishUniforms(): StageFinishUniforms {
  const uniforms: StageFinishUniforms = {
    uGrain: { value: 0 },
    uGrainRoughness: { value: 0 },
    uSpecular: { value: 0 },
    uSeamColor: { value: new Vector3() },
    uSkirtColor: { value: new Vector3() },
    uPlank: { value: new Vector3() },
    uSideGlow: { value: new Vector3() },
  };
  setFinishUniforms(uniforms, CLASSIC_LOOK);
  return uniforms;
}

/**
 * Writes the finish and the seam color of a stage look to the uniforms.
 *
 * @param uniforms The uniforms.
 * @param look The look of the stage.
 */
export function setFinishUniforms(uniforms: StageFinishUniforms, look: StageLook): void {
  const { finish } = look;
  uniforms.uGrain.value = finish.grain;
  uniforms.uGrainRoughness.value = finish.grainRoughness;
  uniforms.uSpecular.value = finish.specular;
  uniforms.uSeamColor.value.set(...look.build.colors.seam);
  uniforms.uSkirtColor.value.set(...look.build.colors.skirt);
  uniforms.uPlank.value.set(finish.plankRoughness, finish.plankGloss, finish.seamGloss);
  uniforms.uSideGlow.value.set(
    SIDE_GLOW.skirt * finish.sideGlow,
    SIDE_GLOW.edge * finish.sideGlow,
    SIDE_GLOW.fade,
  );
}

/**
 * Sets the material values of the finish of a stage look on a stage material. The uniforms of
 * {@link setFinishUniforms} hold the other values.
 *
 * @param material The stage material.
 * @param finish The finish.
 */
export function setFinishMaterial(material: MeshPhysicalMaterial, finish: StageFinish): void {
  material.roughness = finish.roughness;
  material.clearcoat = finish.clearcoat;
  material.clearcoatRoughness = finish.clearcoatRoughness;
}

/**
 * The GLSL that each stage surface shares: the place and the normal of the point in the world,
 * the sizes of the outline, and the bake of the static props.
 */
const STAGE_GLSL = /* glsl */ `
varying vec3 vStagePosition;
varying vec3 vStageNormal;
flat varying vec3 vPlankTone;
uniform float uHalfSide;
uniform float uCornerCut;
uniform sampler2D uStageBake;
uniform float uStageBlur;
uniform float uKeyContact;
uniform vec3 uStageTint;
uniform vec3 uStepTone;
// The share of the key light that reaches the point, after the lights: its shadow map and the
// bake of the static props. It is 1 on a material with no shadow map.
float stageKeyShare = 1.0;
uniform sampler2D uStageText;
uniform vec3 uStageTextMode;
uniform vec3 uStageTextTint;
uniform vec4 uStageTextFloor;
uniform vec4 uStageTextFront;
uniform float uStageTextWide;

// The circled A logo of adjiebrotots.com (logos/logo.svg of the personal site), as a coverage of
// its disc and of its letter at a point. The point is in the units of the logo: the disc has the
// radius 1, x points right, and y points down (to the audience). The letter is an open ring of
// radius 250/300 with a gap of 46 degrees at the bottom, and a crossbar.
vec2 logoCover(vec2 p) {
  float aa = max(fwidth(p.x), fwidth(p.y)) * 0.75 + 1e-4;
  float r = length(p);
  float disc = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  float ring = abs(r - 0.8333) - 0.0767;
  // The gap: the wedge from 67 to 113 degrees below the middle, cut along the radii.
  float cut = abs(p.x) * 0.9205 - p.y * 0.3907;
  float arc = max(ring, -cut);
  vec2 q = p - vec2(clamp(p.x, -0.7567, 0.7567), 0.0467);
  float bar = length(q) - 0.07;
  float letter = 1.0 - smoothstep(-aa, aa, min(arc, bar));
  return vec2(disc, letter);
}

// The bake of the static props at a point of the stage (stage-bake.ts): a bilinear mean of
// the four nearest texels that hold the surface of the point. A texel holds the highest surface
// at its place, so at the edge of the podium, the floor must not read the lit podium top. A point
// with no texel of its surface is under an overhang, such as the floor below the edge of the
// podium top, on a side, or on a slope of the lip. One texel is the texture of a stage with no
// bake.
vec2 stageBakeAt(vec3 p, vec3 n) {
  ivec2 texels = textureSize(uStageBake, 0);
  if (texels.x == 1) {
    return vec2(1.0);
  }
  vec2 size = vec2(texels);
  vec2 st = (p.xz / (2.0 * uHalfSide) + 0.5) * size - 0.5;
  vec2 base = floor(st);
  vec2 f = st - base;
  vec3 sum = vec3(0.0);
  for (int j = 0; j < 2; j++) {
    for (int i = 0; i < 2; i++) {
      vec2 at = clamp(base + vec2(float(i), float(j)), vec2(0.0), size - 1.0);
      vec4 texel = texelFetch(uStageBake, ivec2(at), 0);
      float w = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
      w *= step(abs(texel.b - p.y), 0.005);
      sum += vec3(texel.rg * w, w);
    }
  }
  if (sum.z > 1e-4) {
    return sum.xy / sum.z;
  }
  // The inner bevel of the lip rises more than the height test allows across one texel, so thin
  // lines of it have no texel of their surface. With the rule of an overhang, the lines were dark,
  // and they broke into dashes.
  bool lipSlope = abs(n.y) < 0.9 && p.y < ${(STAGE_LIP.height + 0.001).toFixed(4)};
  // The edge of a stage style can differ from the edge of the bake (design 4.5, stage style). A
  // top face of the edge with no texel of its surface reads the bake at its place.
  vec2 edgeAbs = abs(p.xz);
  float edgeIn = min(
    uHalfSide - max(edgeAbs.x, edgeAbs.y),
    (2.0 * uHalfSide - uCornerCut - edgeAbs.x - edgeAbs.y) * 0.70710678
  );
  if (n.y > 0.5 && edgeIn < ${(STAGE_LIP.width + 0.001).toFixed(4)}) {
    return texture2D(uStageBake, p.xz / (2.0 * uHalfSide) + 0.5).rg;
  }
  // Under an overhang, the key light does not reach the point, and half the sky does.
  if (abs(n.y) > 0.5 && !lipSlope) {
    return vec2(0.0, 0.5);
  }
  // A side or a slope of the lip reads the bake 4 cm in front of it, past the overhang of the
  // podium top.
  return texture2D(uStageBake, (p.xz + normalize(n.xz) * 0.04) / (2.0 * uHalfSide) + 0.5).rg;
}
`;

/**
 * The GLSL of the grain of wood from -1 to 1 at a point: a value noise in long streaks along x,
 * the direction of the planks, with a finer noise on them. The surface of a venue can use it for
 * its parts of wood, such as the podium.
 */
export const WOOD_GRAIN_GLSL = /* glsl */ `
float woodHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float woodNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = woodHash(i);
  float b = woodHash(i + vec2(1.0, 0.0));
  float c = woodHash(i + vec2(0.0, 1.0));
  float d = woodHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// The value of one octave of the grain, faded to its mean 0.5 when one cell of the noise covers
// less than about 4 pixels. The finer cells shimmered as streaks in a moving camera.
float woodOctave(vec2 q) {
  vec2 w = fwidth(q);
  return mix(woodNoise(q), 0.5, smoothstep(0.12, 0.3, max(w.x, w.y)));
}

// The grain from -1 to 1: long streaks along x, with a finer noise on them.
float woodGrain(vec3 p) {
  float streaks = woodOctave(vec2(p.x * 0.7, p.z * 26.0 + p.y * 26.0));
  float fine = woodOctave(vec2(p.x * 3.0, p.z * 90.0 + p.y * 90.0));
  return (streaks * 0.7 + fine * 0.3) * 2.0 - 1.0;
}
`;

/**
 * The GLSL of the helpers of a surface that draws boards: the distance of a point in from the
 * outline, a hash, a line, and a dot. A line is never thinner than about one pixel. It gets wider
 * and fainter with the distance, because a thinner line breaks into dashes that move with the
 * camera.
 */
export const BOARD_GLSL = /* glsl */ `
// The distance of a point in from the outline of the stage.
float stageInset(vec3 p) {
  vec2 a = abs(p.xz);
  return min(uHalfSide - max(a.x, a.y), (2.0 * uHalfSide - uCornerCut - a.x - a.y) * 0.70710678);
}

float boardHash(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
}

// A line of the half width w around the distance 0, as wide as a pixel or wider, with the same
// dark in sum.
float boardLine(float distance, float w) {
  float pixel = fwidth(distance) * 0.75;
  float wide = max(w, pixel);
  return (1.0 - smoothstep(wide * 0.5, wide, abs(distance))) * (w / wide);
}

// A dot of a radius around the distance 0. A dot smaller than a pixel fades out.
float boardDot(float distance, float radius) {
  float pixel = fwidth(distance);
  return (1.0 - smoothstep(radius - pixel, radius + pixel, distance)) * clamp(radius / (pixel * 1.5), 0.0, 1.0);
}
`;

export function glslVector(values: readonly number[]): string {
  return `vec${values.length}(${values.map((value) => value.toFixed(4)).join(', ')})`;
}

const WALNUT_GLSL = /* glsl */ `
uniform float uGrain;
uniform float uGrainRoughness;
uniform vec3 uSideGlow;
uniform float uSpecular;
uniform vec3 uSeamColor;
uniform vec3 uSkirtColor;
uniform vec3 uPlank;
${WOOD_GRAIN_GLSL}
// A number from 0 to 1 for each plank, from its own tone in the vertex colors. Give it the flat
// tone, because the small error of an interpolated tone gives each pixel its own number.
float plankNumber(vec3 color) {
  return fract(sin(dot(color, vec3(1271.1, 3117.7, 7451.3))) * 43758.5453);
}

// 1 on the dark line between two planks, which has the seam color of the style, else 0.
float seamOf(vec3 color) {
  vec3 d = abs(color - uSeamColor);
  return 1.0 - step(1e-4, max(d.r, max(d.g, d.b)));
}
`;

/**
 * The GLSL of the baked light of the skirt and the lip ({@link SIDE_GLOW}), after the emissive
 * light of the standard shader. The skirt lies below the stage top at y = 0, and the lip stands
 * within its width of the outline: the four edges and the four corner cuts. The planks and the
 * podium get no baked light. The light fades from the middle of each side to the corners.
 *
 * A plank is a face that points up at y = 0, so each test keeps one value on all of a visible
 * face (design 4.5, materials). A test of y alone gave no light to a band of 2 mm at y = 0 on the
 * outer face of the lip. MSAA does not smooth a test inside a face, so the band broke into dashes
 * that moved with the camera.
 */
const SIDE_GLOW_GLSL = /* glsl */ `
vec2 sideAbs = abs(vStagePosition.xz);
float sideEdge = min(
  uHalfSide - max(sideAbs.x, sideAbs.y),
  (2.0 * uHalfSide - uCornerCut - sideAbs.x - sideAbs.y) * 0.70710678
);
float onPlank = step(0.99, normalize(vStageNormal).y) * step(vStagePosition.y, 0.001);
float onLip = (1.0 - onPlank) * step(sideEdge, ${(STAGE_LIP.width + 0.001).toFixed(4)});
float onSide = max(step(vStagePosition.y, -0.001), onLip);
float sideFade = 1.0 - uSideGlow.z * smoothstep(0.2 * uHalfSide, uHalfSide, abs(vStagePosition.x));
float sideGlow = vStagePosition.y < -${STAGE_LIP.drop.toFixed(4)} ? uSideGlow.x : uSideGlow.y;
totalEmissiveRadiance += diffuseColor.rgb * sideGlow * sideFade * onSide;
`;

const BAKE_SKY_GLSL = /* glsl */ `
reflectedLight.indirectDiffuse *= stageBake.g;
reflectedLight.indirectSpecular *= stageBake.g;
`;

const GLOSS_GLSL = /* glsl */ `
float seamGloss = mix(1.0, uPlank.z, stageSeam);
reflectedLight.directSpecular *= uSpecular * (1.0 + uPlank.y * (stagePlank - 0.5)) * seamGloss;
reflectedLight.indirectSpecular *= seamGloss;
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect *= seamGloss;
clearcoatSpecularIndirect *= seamGloss;
#endif
`;

/**
 * The GLSL of the bake at the point, after the vertex colors, for each surface. The GLSL of a
 * surface can read `stageBake`: the key light in `r` and the open sky in `g`.
 */
const BAKE_AT_GLSL = /* glsl */ `
vec2 stageBake = stageBakeAt(vStagePosition, normalize(vStageNormal));
`;

/**
 * The GLSL of the grain and the number of each plank, after the vertex colors. The grain of each
 * plank starts at its own place, so the grain does not run on across a joint.
 */
const PLANK_GLSL = /* glsl */ `
float stagePlank = plankNumber(vPlankTone);
float stageSeam = seamOf(vColor.rgb);
float grain = woodGrain(vStagePosition + vec3(stagePlank * 41.0, 0.0, stagePlank * 0.37));
diffuseColor.rgb *= 1.0 + uGrain * grain;
{
  // The boards of a side run along the side.
  vec3 boardNormal = normalize(vStageNormal);
  vec2 board = boardNormal.y > 0.7
    ? vStagePosition.xz
    : vec2(dot(vStagePosition.xz, vec2(-boardNormal.z, boardNormal.x)), vStagePosition.y);
  vec2 boardWidth = fwidth(board);
  float figurePixel = max(boardWidth.x * 0.15, boardWidth.y);
  float ringFade = (1.0 - stageSeam) * (1.0 - smoothstep(0.25, 0.8, figurePixel / ${STAGE_FINISH.ring.toFixed(4)}));
  if (ringFade > 0.0) {
    // The saw cuts the rings of the log at a flat angle, so they draw long arches on a plank. The
    // sine keeps the side of the log continuous across a plank, whose place in its row is unknown.
    float log1 = fract(stagePlank * 17.31);
    float log2 = fract(stagePlank * 53.77);
    float along = board.x + stagePlank * 41.0;
    float side = 0.15 * sin(board.y * 7.0 + log1 * 6.2832);
    float deep = 0.012 + 0.05 * log2 + 0.05 * sin(along * (0.5 + log1) + log2 * 6.2832);
    float sway = (woodNoise(vec2(along * 1.7, board.y * 9.0)) - 0.5) * 0.03;
    float ring = length(vec2(side, deep)) + sway;
    ring /= ${STAGE_FINISH.ring.toFixed(4)};
    float ringPart = fract(ring);
    float late = smoothstep(0.15, 0.82, ringPart) * (1.0 - smoothstep(0.86, 1.0, ringPart));
    float ringDepth = 0.5 + woodHash(vec2(floor(ring), stagePlank));
    float depth = (late * ringDepth - 0.4) * ${STAGE_FINISH.figure.toFixed(4)} * ringFade;
    float fiberFade = 1.0 - smoothstep(0.0008, 0.003, figurePixel);
    if (fiberFade > 0.0) {
      float fiber = woodNoise(vec2(along * 14.0, board.y * 520.0)) - 0.5;
      float pore = smoothstep(0.68, 0.94, woodNoise(vec2(along * 38.0, board.y * 800.0)));
      depth += (fiber + pore * (0.5 + late)) * ${STAGE_FINISH.fibers.toFixed(4)} * fiberFade;
    }
    // The lower limit of the color keeps the figure of the dark podium panels as soft as that of
    // the planks.
    diffuseColor.rgb *= pow(max(diffuseColor.rgb, vec3(0.1)), vec3(depth));
    grain += depth * 0.8;
  }
}
diffuseColor.rgb *= uStageTint;
// The dark skirt of the choir risers reads as wood steps in a venue that asks for it: lighter, with
// a board line every 0.3 m. The step tone is (1, 1, 1) for no change.
{
  vec3 skirtDelta = abs(vColor.rgb - uSkirtColor);
  float skirtFace = 1.0 - step(1e-4, max(skirtDelta.r, max(skirtDelta.g, skirtDelta.b)));
  vec3 faceNormal = normalize(vStageNormal);
  float acrossBoards = dot(vStagePosition.xz, vec2(-faceNormal.z, faceNormal.x)) / 0.3;
  float boardLine = smoothstep(0.0, 0.06, fract(acrossBoards)) * smoothstep(1.0, 0.94, fract(acrossBoards));
  float boardTone = 0.9 + 0.2 * fract(sin(floor(acrossBoards) * 12.9898) * 43758.5453);
  diffuseColor.rgb *= mix(vec3(1.0), uStepTone * boardTone * (0.55 + 0.45 * boardLine), skirtFace);
}
`;

/**
 * The GLSL of the inlays of the stage top, after the GLSL of the surface, for each surface: the
 * floor logo and the stage text (design 4.5, stage text).
 */
const INLAY_GLSL = /* glsl */ `
// The logo, as an inlay in the planks of the stage top: a darker stain for the disc and a pale
// wood for the letter, so that the grain and the planks show through.
if (vStageNormal.y > 0.5 && abs(vStagePosition.y) < 0.03) {
  vec2 logoCenter = vec2(0.0, -0.08 * uHalfSide);
  vec2 logoCov = logoCover((vStagePosition.xz - logoCenter) / (0.62 * uHalfSide));
  vec3 logoTone = mix(vec3(1.0), vec3(0.6, 0.58, 0.56), logoCov.x);
  diffuseColor.rgb *= mix(logoTone, vec3(1.42, 1.36, 1.26), logoCov.y);
}
// The stage text (stage-text.ts), as an inlay of the same kind: the letters change the tone
// of the wood under them. The box holds the line at the aspect of its texture. On the floor, the
// top of the letters points to the back of the stage, so the audience reads the text.
if (uStageTextMode.y > 0.5) {
  bool textFloor = uStageTextMode.y < 1.5;
  vec4 textBox = textFloor ? uStageTextFloor : uStageTextFront;
  // A larger size on the floor keeps the front edge of the line and grows it to the back.
  // It can also use the full straight part of the front edge, because a long line is as wide as
  // its box at the size "Fit".
  float textSize = textFloor ? uStageTextMode.z : 1.0;
  float textHalfWidth = textSize > 1.0 ? uStageTextWide : textBox.z;
  float textHalfHeight = min(textBox.w * textSize, textHalfWidth / uStageTextMode.x);
  vec2 textHalf = vec2(textHalfHeight * uStageTextMode.x, textHalfHeight);
  float textFloorZ = textBox.y + textBox.w - textHalfHeight;
  vec2 textPoint = textFloor
    ? vec2(vStagePosition.x - textBox.x, textFloorZ - vStagePosition.z)
    : vec2(vStagePosition.x - textBox.x, vStagePosition.y - textBox.y);
  vec2 textUv = textPoint / (2.0 * textHalf) + 0.5;
  float textCover = texture2D(uStageText, textUv).r;
  textCover *= step(abs(textPoint.x), textHalf.x) * step(abs(textPoint.y), textHalf.y);
  vec3 textNormal = normalize(vStageNormal);
  bool textFace = textFloor
    ? textNormal.y > 0.5 && abs(vStagePosition.y) < 0.03
    : textNormal.z > 0.9 && vStagePosition.z > uHalfSide - 0.02 && vStagePosition.y < 0.0;
  if (textFace) {
    diffuseColor.rgb *= mix(vec3(1.0), uStageTextTint, textCover);
  }
}
`;

/** The space between the stage text and the edges of its box, in meters (design 4.5, stage text). */
const STAGE_TEXT_MARGIN = 0.06;

/**
 * Gives the two boxes of the stage text (design 4.5, stage text): on the floor between the podium
 * and the lip of the front edge, and on the skirt of the front edge. Each box is the center and
 * the largest half width and half height of the line, in meters. The width stays inside the
 * straight part of the front edge, clear of the corner cuts.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param podium The podium center, or `null` for a layout with no podium.
 * @returns The floor box (x, z, half width, half height), the front box (x, y, half width,
 *   half height), and the half width of the straight part of the front edge, which a larger size
 *   on the floor can use.
 */
export function stageTextBoxes(stageSide: number, podium: Vec3 | null): [Vector4, Vector4, number] {
  const half = stageSide / 2;
  const margin = STAGE_TEXT_MARGIN;
  const back = (podium ? podium[2] + PODIUM_SIZE[2] / 2 : half - PODIUM_FROM_FRONT) + margin;
  const front = half - STAGE_LIP.width - margin;
  const depth = Math.max(0.1, front - back);
  const width = half - STAGE_CORNER_CUT * stageSide - 0.5;
  const floor = new Vector4(0, (back + front) / 2, Math.min(width, 0.3 * stageSide), depth / 2);
  // The skirt is low, so its letters keep half the margin.
  const top = -STAGE_LIP.drop - margin / 2;
  const bottom = -STAGE_THICKNESS + margin / 2;
  const face = new Vector4(
    0,
    (top + bottom) / 2,
    Math.min(width, 0.3 * stageSide),
    (top - bottom) / 2,
  );
  return [floor, face, width];
}

/** The shadow of the key light in the light chunk of three.js r186. */
const KEY_SHADOW =
  /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? )(getShadow\( spotShadowMap\[ i \][^;]*\)) : 1\.0;/;

/**
 * Adds the bake of the static props (`stage-bake.ts`) to the lights of the stage shader,
 * after {@link addLightPool}: the key light takes the smaller of its shadow map (the players) and
 * `stageBake.r` (the props), and the other spotlights take `stageBake.g`. The share of the key
 * light goes into `stageKeyShare`. three.js puts the spotlights with a shadow first in the order
 * of the scene, so the key light of `createLights()` is spotlight 0.
 */
function addBakeToLights(fragmentShader: string): string {
  if (!KEY_SHADOW.test(fragmentShader)) {
    throw new Error('The light chunk of three.js changed. Update addBakeToLights().');
  }
  return fragmentShader
    .replace(KEY_SHADOW, (_, lit: string, shadow: string) => {
      const wide = shadow.replace(
        'spotLightShadow.shadowRadius',
        'spotLightShadow.shadowRadius * uStageBlur',
      );
      return `#if ( UNROLLED_LOOP_INDEX == 0 )\n\t\tstageKeyShare = ${lit}min( ${wide}, stageBake.r ) : stageBake.r;\n\t\tstageKeyShare *= mix( 1.0, stageBake.g, uKeyContact );\n\t\tdirectLight.color *= stageKeyShare;\n\t\t#endif`;
    })
    .replace(
      'directLight.color *= lightPool;',
      'directLight.color *= lightPool;\n\t\t#if ( UNROLLED_LOOP_INDEX > 0 )\n\t\tdirectLight.color *= stageBake.g;\n\t\t#endif',
    );
}

export interface StageBakeUniforms {
  /** The texture of `bakeStageSteps()`, or one white texel with no bake. */
  readonly uStageBake: { value: Texture };
  /**
   * The part of the normal bias of the key shadow that the stage takes: 1 with no bake, 0 with
   * the bake. The bias moves each point 6.5 cm up on the high tier before the shadow test, so
   * that a caster does not shadow itself. The baked stage casts no shadow in the map, and the
   * bias made a bright gap between the feet of the bear and their shadow on the podium.
   */
  readonly uShadowLift: { value: number };
  /** The factor of the blur radius of the key shadow on the stage: 1, or `STAGE_SHADOW.radius`. */
  readonly uStageBlur: { value: number };
  /**
   * The part of the contact occlusion (G of the bake) that the key light takes, from 0 to 1. The
   * contact occlusion darkens the floor near each prop and each body, also in the light of the key
   * light, as a soft contact shadow.
   */
  readonly uKeyContact: { value: number };
  /** The color factor of the boards of the stage: (1, 1, 1) leaves them as they are. */
  readonly uStageTint: { value: Vector3 };
  /** The color factor of the skirt of the choir risers: (1, 1, 1) leaves it as it is. */
  readonly uStepTone: { value: Vector3 };
}

export function noBakeUniforms(): StageBakeUniforms {
  return {
    uStageBake: { value: noBakeTexture() },
    uShadowLift: { value: 1 },
    uStageBlur: { value: 1 },
    uKeyContact: { value: 0 },
    uStageTint: { value: new Vector3(1, 1, 1) },
    uStepTone: { value: new Vector3(1, 1, 1) },
  };
}

/**
 * The soft edge of the shadows of the players on a baked stage (design 4.5): the blur radius of
 * the tier times `radius`, with `samples` samples. The edge of the bake of the props is about
 * 7 cm to 20 cm wide, and the edge of the tier alone was 7.8 cm on the high tier. The stage casts
 * no shadow in the map, so a wider blur gives it no self-shadow. The shadows of the players in
 * `orchestra-latest.png` are soft, and the radius 2 gives harder edges. The radius 5 of the high
 * tier makes the edge on the floor wider, and the feet keep their contact shadow,
 * because the baked stage takes no normal bias. 12 samples, as on the players, in place of 20:
 * the stage top fills a large part of the screen, so 20 cost about 0.9 ms of GPU time in each
 * frame of `perf-60.mid`, with no visible change of the edge.
 */
export const STAGE_SHADOW = { radius: 3, samples: 12 } as const;

/** The normal bias of the spot shadows in the vertex chunk of three.js r186. */
const SPOT_NORMAL_BIAS =
  'shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;';

function liftedShadowVertex(): string {
  const chunk = ShaderChunk.shadowmap_vertex;
  if (!chunk.includes(SPOT_NORMAL_BIAS)) {
    throw new Error('The shadow chunk of three.js changed. Update liftedShadowVertex().');
  }
  return chunk.replace(SPOT_NORMAL_BIAS, SPOT_NORMAL_BIAS.replace(';', ' * uShadowLift;'));
}

type SurfaceUniforms = Record<string, { value: number | Vector3 | Vector4 | Texture | null }>;

/**
 * The surface of a stage (design 4.5, materials): the finish of its material and the GLSL that it
 * adds to the standard shader. Each part of the GLSL can read `vStagePosition` and `vStageNormal`
 * (the place and the normal in the world), `uHalfSide` and `uCornerCut` (the outline), and
 * `stageBake` (the bake of the props). After the lights, it can read `stageKeyShare` (the share of
 * the key light that reaches the point). The stage material adds the pool of the stage lights, the
 * rim lights, the bake, and the shadows to each surface. One surface draws all of the stage mesh,
 * so it tells its parts apart by their place, as the walnut surface tells a plank from the skirt.
 */
export interface StageSurface {
  /** The name of the surface, for the key of its shader program. */
  readonly name: string;
  readonly roughness: number;
  /** The strength of the clear layer above the surface, from 0 to 1. */
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  /** `stageSide` is in meters. */
  readonly uniforms: (stageSide: number) => SurfaceUniforms;
  /** The GLSL before `main()`: the uniforms and the functions of the surface. */
  readonly declarations: string;
  /** The GLSL after the vertex colors: it changes `diffuseColor`. Its variables stay in scope. */
  readonly color: string;
  /** The GLSL after the roughness of the material: it changes `roughnessFactor`. */
  readonly roughnessGlsl: string;
  /** The GLSL after the emissive light: it adds a baked light to `totalEmissiveRadiance`. */
  readonly emissive: string;
  /** The GLSL after the values of the material: it changes `material`, such as its clear layer. */
  readonly material: string;
  /**
   * The GLSL after the lights and the rim lights: it changes `reflectedLight`, such as the gloss
   * of the lights.
   */
  readonly gloss: string;
}

const WALNUT_SURFACE: StageSurface = {
  name: 'wood',
  roughness: STAGE_FINISH.roughness,
  clearcoat: STAGE_FINISH.clearcoat,
  clearcoatRoughness: STAGE_FINISH.clearcoatRoughness,
  uniforms: () => ({
    uGrain: { value: STAGE_FINISH.grain },
    uGrainRoughness: { value: STAGE_FINISH.grainRoughness },
    uSpecular: { value: STAGE_FINISH.specular },
    uSeamColor: { value: new Vector3(...STAGE_COLORS.seam) },
    uSkirtColor: { value: new Vector3(...STAGE_COLORS.skirt) },
    uPlank: {
      value: new Vector3(
        STAGE_FINISH.plankRoughness,
        STAGE_FINISH.plankGloss,
        STAGE_FINISH.seamGloss,
      ),
    },
    uSideGlow: { value: new Vector3(SIDE_GLOW.skirt, SIDE_GLOW.edge, SIDE_GLOW.fade) },
  }),
  declarations: WALNUT_GLSL,
  color: PLANK_GLSL,
  roughnessGlsl:
    'roughnessFactor = clamp(roughnessFactor - uGrainRoughness * grain + uPlank.x * (stagePlank - 0.5), 0.05, 1.0);',
  emissive: SIDE_GLOW_GLSL,
  material: '',
  gloss: GLOSS_GLSL,
};

/**
 * The style of the stage of a venue (design 4.5). A venue with no style of its own takes
 * {@link WALNUT_STAGE}.
 */
export interface StageStyle {
  readonly parts: StageParts;
  readonly surface: StageSurface;
}

export const WALNUT_STAGE: StageStyle = { parts: WALNUT_PARTS, surface: WALNUT_SURFACE };

/**
 * Gives the walnut surface of a stage style (design 4.5, stage style). The surface reads the
 * shared uniforms of the finish, so a new stage style shows at once on the shown stage.
 */
export function styledSurface(look: StageLook, finish: StageFinishUniforms): StageSurface {
  return {
    ...WALNUT_SURFACE,
    roughness: look.finish.roughness,
    clearcoat: look.finish.clearcoat,
    clearcoatRoughness: look.finish.clearcoatRoughness,
    uniforms: () => ({ ...WALNUT_SURFACE.uniforms(0), ...finish }),
  };
}

/**
 * Gives the stage of a venue in a stage style (design 4.5, stage style). The classic style keeps
 * the stage of the venue. Another style builds its own boards and edge with the walnut surface.
 */
export function stageOfStyle(
  venue: StageStyle,
  look: StageLook,
  finish: StageFinishUniforms,
): StageStyle {
  if (look === CLASSIC_LOOK) {
    return venue;
  }
  return { parts: stagePartsOf(look.build), surface: styledSurface(look, finish) };
}

/**
 * Creates the stage material with the surface GLSL, the light pool, the rim lights, and the bake
 * of the props (design 4.5, materials). `stageSide` is in meters.
 */
export function createStageMaterial(
  stageSide: number,
  pool: PoolUniforms,
  bake: StageBakeUniforms = noBakeUniforms(),
  rim: RimUniforms | null = null,
  surface: StageSurface = WALNUT_SURFACE,
  podium: Vec3 | null = null,
  text: StageTextUniforms = noStageTextUniforms(),
): MeshPhysicalMaterial {
  const [textFloor, textFront, textWide] = stageTextBoxes(stageSide, podium);
  // The faces keep the normals of the geometry. The flat shading of three.js derives a normal from
  // the change of the place between two pixels. That change has no direction on a far seam, whose
  // strip is narrower than a pixel. One such pixel in the captured environment turns each lit
  // surface black.
  const material = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: surface.roughness,
    metalness: 0,
    clearcoat: surface.clearcoat,
    clearcoatRoughness: surface.clearcoatRoughness,
  });
  material.onBeforeCompile = (shader) => {
    addLightPool(shader, pool, 'stage');
    Object.assign(shader.uniforms, surface.uniforms(stageSide));
    shader.uniforms['uHalfSide'] = { value: stageSide / 2 };
    shader.uniforms['uCornerCut'] = { value: STAGE_CORNER_CUT * stageSide };
    shader.uniforms['uStageBake'] = bake.uStageBake;
    shader.uniforms['uShadowLift'] = bake.uShadowLift;
    shader.uniforms['uStageBlur'] = bake.uStageBlur;
    shader.uniforms['uKeyContact'] = bake.uKeyContact;
    shader.uniforms['uStageTint'] = bake.uStageTint;
    shader.uniforms['uStepTone'] = bake.uStepTone;
    shader.uniforms['uStageText'] = text.uStageText;
    shader.uniforms['uStageTextMode'] = text.uStageTextMode;
    shader.uniforms['uStageTextTint'] = text.uStageTextTint;
    shader.uniforms['uStageTextFloor'] = { value: textFloor };
    shader.uniforms['uStageTextFront'] = { value: textFront };
    shader.uniforms['uStageTextWide'] = { value: textWide };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vStagePosition;\nvarying vec3 vStageNormal;\nflat varying vec3 vPlankTone;\nuniform float uShadowLift;',
      )
      .replace('#include <shadowmap_vertex>', liftedShadowVertex())
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvStagePosition = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvStageNormal = mat3(modelMatrix) * objectNormal;\nvPlankTone = color;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${STAGE_GLSL}\n${surface.declarations}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n${BAKE_AT_GLSL}\n${surface.color}\n${INLAY_GLSL}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\n${surface.roughnessGlsl}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\n${surface.emissive}`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>\n${surface.material}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\n${BAKE_SKY_GLSL}\n${surface.gloss}`,
      );
    // The rim lights go in after the GLSL of the surface, so that they stand before it in the
    // shader, and the surface can change their light.
    if (rim) {
      addRimLight(shader, rim, 'stage');
    }
    shader.fragmentShader = addBakeToLights(shader.fragmentShader).replace(
      '#include <shadowmap_pars_fragment>',
      shadowChunkWithSamples(STAGE_SHADOW.samples),
    );
  };
  material.customProgramCacheKey = () => `stage-${surface.name}`;
  return material;
}

/**
 * Creates the stage (design 4.5). The floor of the hall around it is part of the hall
 * (`hall.ts`). `stageSide` is in meters. `style` is the stage of the venue in the stage style of
 * the user (`stageOfStyle()`), `text` holds the stage text (design 4.5, stage text), and `colors`
 * are the colors of the podium in the stage style.
 */
export function createStage(
  stageSide: number,
  podium: Vec3 | null,
  pool: PoolUniforms,
  bake: StageBakeUniforms = noBakeUniforms(),
  rim: RimUniforms | null = null,
  style: StageStyle = WALNUT_STAGE,
  text: StageTextUniforms = noStageTextUniforms(),
  colors: StageColors = CLASSIC_STAGE.colors,
): Group {
  const stage = new Mesh(
    createGeometry(buildStage(stageSide, podium, style.parts, colors)),
    createStageMaterial(stageSide, pool, bake, rim, style.surface, podium, text),
  );
  stage.castShadow = true;
  stage.receiveShadow = true;
  return new Group().add(stage);
}
