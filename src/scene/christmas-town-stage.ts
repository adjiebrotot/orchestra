import type { MeshBuilder, Rgb } from '../models/mesh.ts';
import { quad } from '../models/primitives.ts';
import { STAGE_THICKNESS, addBand, addCap, stageOutline } from '../models/stage.ts';
import type { StageParts } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import { WOOD_GRAIN_GLSL } from './stage.ts';
import type { StageStyle, StageSurface } from './stage.ts';

/**
 * The stage of the Christmas town (design 4.5, venues): the timber stage of an outdoor Christmas
 * market. The top is weathered boards of pine with no lacquer, and the edge is a frame of posts
 * and a fascia board over a skirt of upright boards, with a dark gap under it. The podium takes
 * the color of the boards. The values are in meters.
 */
export const TIMBER = {
  /** The width of a board of the top. The boards run from the left to the right. */
  board: 0.15,
  /** The shortest board of the top, and the length that a row of boards can add to it. */
  length: [1.7, 1.5],
  /** The half width of the gap between two boards. */
  gap: 0.004,
  /** The width of an upright board of the skirt. */
  skirtBoard: 0.14,
  /** The height of the fascia board below the top, and how far it stands out of the skirt. */
  fascia: [0.1, 0.02],
  /** The side of a post at each corner of the outline, and how far it stands out of the skirt. */
  post: [0.11, 0.035],
  /** The height of the dark gap between the ground and the foot of the skirt. */
  under: 0.06,
  /** The roughness of the dry boards, of a damp patch, and of the snow. */
  roughness: { dry: 0.9, damp: 0.62, snow: 0.96 },
  /** The factor of the direct gloss of the lights on the boards: weathered wood has no sheen. */
  gloss: 0.22,
  /**
   * The baked light of the skirt, as a part of its base color: the light of the lamps and of the
   * lit snow around the stage. The key light does not reach the skirt.
   */
  sideGlow: 0.7,
} as const;

/** The colors of the timber stage, in linear values. */
export const TIMBER_COLORS = {
  /** A board with the honey tone of pine that is not old. */
  honey: [0.32, 0.175, 0.062],
  /** A board that the weather turned gray brown. */
  weathered: [0.175, 0.118, 0.075],
  /** The silver gray of the most weathered parts of a board. */
  silver: [0.2, 0.19, 0.18],
  /** The upright boards of the skirt, the fascia, and the posts: darker, as wood with a stain. */
  skirt: [0.105, 0.065, 0.036],
  /** The dark gap under the skirt. */
  under: [0.006, 0.005, 0.005],
  /** The powder snow on the boards. */
  snow: [0.5, 0.57, 0.72],
} as const satisfies Record<string, Rgb>;

/**
 * Adds the top of the timber stage: one flat face at y = 0 over the outline. The surface draws
 * the boards.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addBoards(builder: MeshBuilder, side: number): void {
  addCap(builder, stageOutline(side), 0, true, TIMBER_COLORS.honey);
}

/**
 * Adds the edge of the timber stage: the skirt on the eight sides, from the dark gap above the
 * ground to the top, a fascia board along the top of each side, a post at each corner of the
 * outline, and the dark gap under the skirt, a little behind it.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addFrame(builder: MeshBuilder, side: number): void {
  const outline = stageOutline(side);
  const floor = -STAGE_THICKNESS;
  const foot = floor + TIMBER.under;
  const [fasciaHeight, fasciaOut] = TIMBER.fascia;
  const color = TIMBER_COLORS.skirt;
  addBand(builder, { points: outline, y: foot }, { points: outline, y: 0 }, color);
  // The gap under the skirt: a dark band behind the foot of the boards, and the dark underside.
  const behind = stageOutline(side, 0.05);
  addBand(builder, { points: behind, y: floor }, { points: behind, y: foot }, TIMBER_COLORS.under);
  addBand(builder, { points: behind, y: foot }, { points: outline, y: foot }, TIMBER_COLORS.under);
  // The fascia: a board that stands out of the skirt below the top, with its top and its
  // underside.
  const proud = stageOutline(side, -fasciaOut);
  addBand(builder, { points: proud, y: -fasciaHeight }, { points: proud, y: 0 }, color);
  addBand(builder, { points: proud, y: 0 }, { points: outline, y: 0 }, color);
  addBand(
    builder,
    { points: outline, y: -fasciaHeight },
    { points: proud, y: -fasciaHeight },
    color,
  );
  // The posts: a square post at each corner of the outline, turned to the middle of the stage.
  const [size, out] = TIMBER.post;
  for (const [x, z] of outline) {
    const reach = Math.hypot(x, z);
    const [ox, oz] = [x / reach, z / reach];
    const at = (across: number, outward: number, y: number): Vec3 => [
      x - oz * across + ox * outward,
      y,
      z + ox * across + oz * outward,
    ];
    const half = size / 2;
    const corners: [number, number][] = [
      [-half, out],
      [half, out],
      [half, out - size],
      [-half, out - size],
    ];
    const faces: number[] = [];
    for (let k = 0; k < 4; k++) {
      const [a0, o0] = corners[k]!;
      const [a1, o1] = corners[(k + 1) % 4]!;
      faces.push(...quad(at(a1, o1, foot), at(a0, o0, foot), at(a0, o0, 0.012), at(a1, o1, 0.012)));
    }
    faces.push(
      ...quad(
        at(corners[1]![0], corners[1]![1], 0.012),
        at(corners[0]![0], corners[0]![1], 0.012),
        at(corners[3]![0], corners[3]![1], 0.012),
        at(corners[2]![0], corners[2]![1], 0.012),
      ),
    );
    builder.add(faces, { color });
  }
}

/** The parts of the mesh of the timber stage: the boards and the frame. */
const TIMBER_PARTS: StageParts = { addTop: addBoards, addEdge: addFrame };

/**
 * Writes a color as a GLSL vector.
 *
 * @param color The linear color.
 * @returns The text of the vector.
 */
function glslColor(color: Rgb): string {
  return `vec3(${color.map((value) => value.toFixed(4)).join(', ')})`;
}

// The functions of the timber surface. A gap between two boards is never thinner than about one
// pixel: it gets wider and fainter with the distance, because a thinner line breaks into dashes
// that move with the camera.
const TIMBER_GLSL = /* glsl */ `
${WOOD_GRAIN_GLSL}
// The distance of a point in from the outline of the stage.
float timberInset(vec3 p) {
  vec2 a = abs(p.xz);
  return min(uHalfSide - max(a.x, a.y), (2.0 * uHalfSide - uCornerCut - a.x - a.y) * 0.70710678);
}

float timberHash(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
}

// A line of the half width w around the distance 0, as wide as a pixel or wider, with the same
// dark in sum.
float timberLine(float distance, float w) {
  float pixel = fwidth(distance) * 0.75;
  float wide = max(w, pixel);
  return (1.0 - smoothstep(wide * 0.5, wide, abs(distance))) * (w / wide);
}

// A dot of a radius around the distance 0. A dot smaller than a pixel fades out.
float timberDot(float distance, float radius) {
  float pixel = fwidth(distance);
  return (1.0 - smoothstep(radius - pixel, radius + pixel, distance)) * clamp(radius / (pixel * 1.5), 0.0, 1.0);
}
`;

// The color of the timber stage after the vertex colors. The top is the face that points up at
// y = 0, the frame is each face at the outline or outside it, and the rest is the podium with the
// conductor stand. Each pattern runs for each pixel, with no branch, because a branch gives no
// valid width of a pixel to the lines at its border.
const TIMBER_COLOR_GLSL = /* glsl */ `
vec3 timberNormal = normalize(vStageNormal);
float timberTop = step(0.99, timberNormal.y) * step(abs(vStagePosition.y), 0.001);
float timberEdge = timberInset(vStagePosition);
float timberFrame = (1.0 - timberTop) * step(timberEdge, 0.12);
float timberPodium = (1.0 - timberTop) * (1.0 - timberFrame);
vec2 timberPlace = vStagePosition.xz;

// The boards of the top: rows along x, and in each row boards of one length from a start of its
// own, so that the end joints do not line up.
float timberRow = floor(timberPlace.y / ${TIMBER.board.toFixed(3)});
float timberAcross = fract(timberPlace.y / ${TIMBER.board.toFixed(3)});
float timberLength = ${TIMBER.length[0].toFixed(2)} + ${TIMBER.length[1].toFixed(2)} * timberHash(vec2(timberRow, 3.0));
float timberAlong = (timberPlace.x + 40.0 + timberLength * timberHash(vec2(timberRow, 9.0))) / timberLength;
vec2 timberBoard = vec2(floor(timberAlong), timberRow);
float timberEnd = min(fract(timberAlong), 1.0 - fract(timberAlong)) * timberLength;
float timberSide = min(timberAcross, 1.0 - timberAcross) * ${TIMBER.board.toFixed(3)};
float timberGap = max(timberLine(timberSide, ${TIMBER.gap.toFixed(4)}), timberLine(timberEnd, ${TIMBER.gap.toFixed(4)}));
// Each board has its own tone between honey and gray brown, and silver streaks where the weather
// took its color.
float timberTone = timberHash(timberBoard);
float timberAge = timberHash(timberBoard + 17.0);
vec3 timberWood = mix(${glslColor(TIMBER_COLORS.weathered)}, ${glslColor(TIMBER_COLORS.honey)}, smoothstep(0.25, 0.9, timberAge));
vec3 timberGrainAt = vec3(timberPlace.x + timberTone * 37.0, 0.0, timberPlace.y + timberAge * 0.41);
float timberGrain = woodGrain(timberGrainAt);
float timberWeather = woodNoise(vec2(timberPlace.x * 0.9 + timberTone * 9.0, timberPlace.y * 5.0)) * 0.6 + woodNoise(timberPlace * 2.3 + 4.0) * 0.4;
timberWood = mix(timberWood, ${glslColor(TIMBER_COLORS.silver)}, 0.42 * smoothstep(0.5, 0.82, timberWeather));
timberWood *= (0.74 + 0.52 * timberTone) * (1.0 + 0.34 * timberGrain);
// A knot in some boards: a dark oval, with the grain dark around it.
vec2 timberKnotAt = vec2((fract(timberAlong) - 0.2 - 0.6 * timberHash(timberBoard + 5.0)) * timberLength, (timberAcross - 0.3 - 0.4 * timberHash(timberBoard + 7.0)) * ${TIMBER.board.toFixed(3)} * 1.6);
float timberKnot = timberDot(length(timberKnotAt), 0.021) * step(0.5, timberHash(timberBoard + 11.0));
timberWood *= 1.0 - 0.62 * timberKnot - 0.22 * (1.0 - smoothstep(0.021, 0.07, length(timberKnotAt))) * step(0.5, timberHash(timberBoard + 11.0));
// Two nail heads at each end of a board.
float timberNail = timberDot(length(vec2(timberEnd - 0.035, (abs(timberAcross - 0.5) - 0.27) * ${TIMBER.board.toFixed(3)})), 0.006);
timberWood *= 1.0 - 0.8 * timberNail;
// A damp patch, where the snow melted: darker, with a little sheen.
float timberDamp = smoothstep(0.56, 0.72, woodNoise(timberPlace * 0.42 + 13.0) * 0.7 + woodNoise(timberPlace * 1.7 + 2.0) * 0.3);
timberWood *= 1.0 - 0.45 * timberDamp;
timberWood *= 1.0 - 0.85 * timberGap;
// The powder snow: swept to the rim and into the corners, in thin lines in the gaps near the
// rim, and none in the middle, where the players sit.
float timberDrift = woodNoise(timberPlace * 1.6 + 8.0) * 0.6 + woodOctave(timberPlace * 6.0) * 0.4;
float timberCorner = 1.0 - smoothstep(0.0, 1.3, (2.0 * uHalfSide - uCornerCut - abs(timberPlace.x) - abs(timberPlace.y)) * 0.70710678);
float timberRim = 1.0 - smoothstep(0.0, 0.34, timberEdge);
float timberLong = woodNoise(timberPlace * 0.55 + 31.0);
float timberSnow = smoothstep(0.55, 0.72, timberDrift * 0.45 + 0.62 * timberRim * (0.35 + 1.1 * timberLong) + 0.6 * timberCorner * timberCorner);
float timberOuter = smoothstep(0.55, 0.95, max(abs(timberPlace.x), abs(timberPlace.y)) / uHalfSide);
timberSnow = max(timberSnow, timberLine(timberSide, 0.006) * timberOuter * smoothstep(0.35, 0.6, timberDrift));
timberSnow = max(timberSnow, 0.5 * timberOuter * smoothstep(0.66, 0.8, timberDrift)) * timberTop;
vec3 timberBoards = mix(timberWood, ${glslColor(TIMBER_COLORS.snow)}, timberSnow);

// The frame: upright boards on each upright face below the fascia, each with its own tone and an
// upright grain, and dark gaps between them. The fascia and the posts have a grain alone.
vec2 timberOut = vec2(-timberNormal.z, timberNormal.x);
float timberRun = dot(timberPlace, timberOut / max(length(timberOut), 1e-3));
float timberUpright = (1.0 - smoothstep(0.5, 0.8, abs(timberNormal.y))) * step(vStagePosition.y, -${(TIMBER.fascia[0] + 0.002).toFixed(3)}) * step(timberEdge, 0.005) * step(-0.005, timberEdge);
float timberPlank = floor(timberRun / ${TIMBER.skirtBoard.toFixed(3)});
float timberJoint = min(fract(timberRun / ${TIMBER.skirtBoard.toFixed(3)}), 1.0 - fract(timberRun / ${TIMBER.skirtBoard.toFixed(3)})) * ${TIMBER.skirtBoard.toFixed(3)};
float timberSkirtGrain = woodGrain(vec3(vStagePosition.y + timberPlank * 3.7, 0.0, timberRun));
vec3 timberSkirt = diffuseColor.rgb * (1.0 + 0.3 * timberSkirtGrain);
timberSkirt *= mix(1.0, (0.72 + 0.56 * timberHash(vec2(timberPlank, 21.0))) * (1.0 - 0.8 * timberLine(timberJoint, 0.005)), timberUpright);

// The podium: its wood takes the color of the boards, and its panels keep their own tones. The
// conductor stand and the score keep their colors.
float timberPeak = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
float timberLow = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
float timberIsWood = step(0.65, (timberPeak - timberLow) / max(timberPeak, 1e-4));
vec3 timberStand = mix(${glslColor(TIMBER_COLORS.honey)}, ${glslColor(TIMBER_COLORS.weathered)}, 0.45) * (timberPeak / 0.15) * (1.0 + 0.3 * woodGrain(vStagePosition));
timberStand = mix(diffuseColor.rgb, timberStand, timberIsWood);

diffuseColor.rgb = timberTop * timberBoards + timberFrame * timberSkirt + timberPodium * timberStand;
`;

const TIMBER_ROUGHNESS_GLSL = /* glsl */ `
float timberDry = mix(${TIMBER.roughness.dry.toFixed(3)}, ${TIMBER.roughness.damp.toFixed(3)}, timberDamp * timberTop);
roughnessFactor = mix(timberDry, ${TIMBER.roughness.snow.toFixed(3)}, timberSnow);
`;

// The baked light of the frame, which the key light does not reach.
const TIMBER_EMISSIVE_GLSL = /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * ${TIMBER.sideGlow.toFixed(3)} * timberFrame * (1.0 - smoothstep(0.2, 0.7, timberNormal.y));
`;

const TIMBER_GLOSS_GLSL = /* glsl */ `
reflectedLight.directSpecular *= ${TIMBER.gloss.toFixed(3)} * (1.0 + 1.5 * timberDamp * timberTop) * (1.0 - timberSnow);
`;

/** The surface of the timber stage: the boards, the frame, and the podium. */
const TIMBER_SURFACE: StageSurface = {
  name: 'timber',
  roughness: TIMBER.roughness.dry,
  clearcoat: 0,
  clearcoatRoughness: 0,
  uniforms: () => ({}),
  declarations: TIMBER_GLSL,
  color: TIMBER_COLOR_GLSL,
  roughnessGlsl: TIMBER_ROUGHNESS_GLSL,
  emissive: TIMBER_EMISSIVE_GLSL,
  material: '',
  gloss: TIMBER_GLOSS_GLSL,
};

/** The style of the stage of the Christmas town: the timber stage of the market. */
export const TOWN_STAGE: StageStyle = { parts: TIMBER_PARTS, surface: TIMBER_SURFACE };
