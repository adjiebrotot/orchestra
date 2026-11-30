import type { MeshBuilder, Rgb } from '../models/mesh.ts';
import { quad } from '../models/primitives.ts';
import {
  STAGE_EDGE_ROOM,
  STAGE_THICKNESS,
  addBand,
  addCap,
  stageOutline,
} from '../models/stage.ts';
import type { StageParts } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import { mix, randomOf } from './christmas-town-mesh.ts';
import { STAGE_FINISH, WOOD_GRAIN_GLSL } from './stage.ts';
import type { StageStyle, StageSurface } from './stage.ts';

/**
 * The stage of the Christmas town (design 4.5, venues): a frozen village pond. The orchestra plays
 * on thick ice in a low curb of old rough stones with snow on them. The podium and the conductor
 * stand stay wood. The values are in meters.
 */
export const POND = {
  /**
   * The stones of the curb: the least and the largest length along the edge, width in from the
   * outline, and height above the ice, the joint between two stones, and how far the top of a
   * stone is smaller than its foot at each side.
   */
  curb: {
    length: [0.3, 0.7],
    width: [0.17, 0.27],
    height: [0.06, 0.14],
    joint: 0.02,
    bevel: 0.035,
  },
  /** The finish of the frosted ice: its roughness, and the roughness of a clear patch. */
  roughness: { frost: 0.46, clear: 0.16, snow: 0.95, stone: 0.92 },
  /** The clear layer of the ice: its strength on frosted ice and on a clear patch, and its roughness. */
  coat: { frost: 0.3, clear: 0.75, roughness: 0.22 },
  /** The factor of the direct gloss of the lights: on the ice, on the wood, and on the stones. */
  gloss: { ice: 0.5, wood: STAGE_FINISH.specular, stone: 0.15 },
  /**
   * The baked light of the sides of the curb, as a part of their base color: the light of the
   * lamps and of the lit snow around the pond. The key light does not reach the sides.
   */
  sideGlow: 0.3,
  /**
   * The light that the ice scatters from the lamps and the snow around the pond, as a part of
   * each channel of its color. Outside the pool of the key light, only the blue sky lit the ice,
   * and the ice looked like a floor in dark blue paint. This light is warmer than the sky, so the
   * ice there is a pale gray blue.
   */
  iceGlow: [0.5, 0.36, 0.22],
} as const;

/** The colors of the pond, in linear values. */
export const POND_COLORS = {
  /** Frosted ice: a pale gray blue. */
  frost: [0.115, 0.175, 0.285],
  /** A patch of clear ice: the dark water shows through it. */
  clear: [0.014, 0.045, 0.095],
  /** A crack: white, as the light scatters in it. */
  crack: [0.3, 0.42, 0.6],
  /** The powder snow that the wind drifts over the ice. */
  powder: [0.3, 0.38, 0.52],
  /** The lightest and the darkest stone of the curb. */
  stone: [0.115, 0.105, 0.095],
  stoneDark: [0.05, 0.047, 0.046],
  /** The snow on the stones. */
  snow: [0.56, 0.64, 0.8],
} as const satisfies Record<string, Rgb>;

/**
 * Adds the ice: one flat face at y = 0 over the outline of the stage. The stones of the curb
 * stand on its rim.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addIce(builder: MeshBuilder, side: number): void {
  addCap(builder, stageOutline(side), 0, true, POND_COLORS.frost);
}

/**
 * Adds the curb of the pond: a wall from the floor to the ice on the eight sides, and a row of
 * rough stones on the rim of the ice. Each stone has its own length, width, height, and tone, and
 * its top is smaller than its foot, as a block that a mason cut by hand.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addCurb(builder: MeshBuilder, side: number): void {
  const outline = stageOutline(side);
  addBand(
    builder,
    { points: outline, y: -STAGE_THICKNESS },
    { points: outline, y: 0 },
    POND_COLORS.stoneDark,
  );
  const random = randomOf(1224);
  const { length, width, height, joint, bevel } = POND.curb;
  const within = (range: readonly [number, number]): number =>
    range[0] + (range[1] - range[0]) * random();
  for (let i = 0; i < outline.length; i++) {
    const from = outline[i] ?? [0, 0];
    const to = outline[(i + 1) % outline.length] ?? [0, 0];
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
    // The unit direction along the side, and the direction in from the outline.
    const ux = (to[0] - from[0]) / span;
    const uz = (to[1] - from[1]) / span;
    const at = (along: number, inward: number, y: number): Vec3 => [
      from[0] + ux * along + uz * inward,
      y,
      from[1] + uz * along - ux * inward,
    ];
    for (let start = 0; start < span - 1e-6;) {
      const rest = span - start;
      const long = rest < length[0] * 1.6 ? rest : Math.min(within(length), rest);
      const end = start + long;
      const deep = within(width);
      const top = within(height);
      const out = 0.02 * random();
      const color = mix(POND_COLORS.stone, POND_COLORS.stoneDark, random());
      const a0 = start + joint / 2;
      const a1 = end - joint / 2;
      // The foot of the stone on the ice, and its smaller top.
      const foot: [Vec3, Vec3, Vec3, Vec3] = [
        at(a0, out, -0.01),
        at(a1, out, -0.01),
        at(a1, deep, -0.01),
        at(a0, deep, -0.01),
      ];
      const lean = bevel * (0.5 + random());
      const cap: [Vec3, Vec3, Vec3, Vec3] = [
        at(a0 + lean, out + lean * 0.6, top),
        at(a1 - lean, out + lean * 0.6, top * (0.85 + 0.3 * random())),
        at(a1 - lean, deep - lean, top * (0.85 + 0.3 * random())),
        at(a0 + lean, deep - lean, top),
      ];
      const corners: number[] = [...quad(cap[0], cap[1], cap[2], cap[3])];
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        corners.push(...quad(foot[k]!, foot[j]!, cap[j]!, cap[k]!));
      }
      builder.add(corners, { color });
      start = end;
    }
  }
}

/** The parts of the mesh of the pond: the ice and the curb. */
const POND_PARTS: StageParts = { addTop: addIce, addEdge: addCurb };

/**
 * Writes a color as a GLSL vector.
 *
 * @param color The linear color.
 * @returns The text of the vector.
 */
function glslColor(color: Rgb): string {
  return `vec3(${color.map((value) => value.toFixed(4)).join(', ')})`;
}

// The functions of the pond surface. A line of a crack or of a skate is never thinner than about
// one pixel: it gets wider and fainter with the distance, because a thinner line breaks into
// dashes that move with the camera.
const POND_GLSL = /* glsl */ `
${WOOD_GRAIN_GLSL}
// The distance of a point in from the outline of the stage.
float pondInset(vec3 p) {
  vec2 a = abs(p.xz);
  return min(uHalfSide - max(a.x, a.y), (2.0 * uHalfSide - uCornerCut - a.x - a.y) * 0.70710678);
}

vec2 pondHash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

// A line of the half width w around the distance 0, as wide as a pixel or wider, with the same
// light in sum.
float pondLine(float distance, float w) {
  float pixel = fwidth(distance) * 0.75;
  float wide = max(w, pixel);
  return (1.0 - smoothstep(wide * 0.5, wide, abs(distance))) * (w / wide);
}

// The cracks of the ice: the borders of cells with a seed in each cell of a grid.
float pondCracks(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = p - cell;
  float nearest = 8.0;
  float second = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 d = g + pondHash2(cell + g) - f;
      float l = dot(d, d);
      if (l < nearest) {
        second = nearest;
        nearest = l;
      } else if (l < second) {
        second = l;
      }
    }
  }
  return sqrt(second) - sqrt(nearest);
}

// The marks of skates: one arc of a circle in each cell of a grid.
float pondSkates(vec2 p) {
  vec2 cell = floor(p - 0.5);
  float marks = 0.0;
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 g = cell + vec2(float(i), float(j));
      vec2 h = pondHash2(g + 17.0);
      vec2 d = p - (g + 0.5 + (h - 0.5) * 0.5);
      float radius = 0.22 + 0.26 * h.x;
      // Only a part of the circle is a mark: a skater turns and leaves.
      float part = smoothstep(-0.2, 0.5, sin(atan(d.y, d.x) * 1.0 + h.y * 6.2832));
      marks += pondLine(length(d) - radius, 0.004) * part;
    }
  }
  return min(marks, 1.0);
}
`;

// The color of the pond after the vertex colors. The ice is the face that points up at y = 0, the
// curb is each other face near the outline, and the rest is the wood of the podium and of the
// conductor stand. Each pattern runs for each pixel, with no branch, because a branch gives no
// valid width of a pixel to the lines at its border.
const POND_COLOR_GLSL = /* glsl */ `
float pondUp = normalize(vStageNormal).y;
float pondIce = step(0.99, pondUp) * step(abs(vStagePosition.y), 0.001);
float pondCurb = (1.0 - pondIce) * step(pondInset(vStagePosition), ${(STAGE_EDGE_ROOM + 0.02).toFixed(3)});
float pondWood = (1.0 - pondIce) * (1.0 - pondCurb);
vec2 pondPlace = vStagePosition.xz;
// The frost: a soft mottle. Where it is thin, the ice is clear and dark, and where it is thick,
// the ice is white.
float pondFrost = woodNoise(pondPlace * 0.55 + 3.0) * 0.6 + woodNoise(pondPlace * 1.9 + 11.0) * 0.4;
float pondClear = smoothstep(0.43, 0.29, pondFrost) * pondIce;
float pondCloud = woodNoise(pondPlace * 3.3 + 7.0) * 0.6 + woodOctave(pondPlace * 11.0) * 0.4;
// The cracks: a few long lines between large plates, and fine lines in the clear ice. A noise
// hides most of each net of lines, because a whole net looked like the joints of tiles.
float pondCrack = pondLine(pondCracks(pondPlace * 0.5 + 5.0), 0.006) * smoothstep(0.42, 0.62, woodNoise(pondPlace * 0.45 + 31.0));
pondCrack += pondLine(pondCracks(pondPlace * 2.1 + 9.0), 0.01) * 0.6 * pondClear * smoothstep(0.3, 0.6, woodNoise(pondPlace * 0.9 + 13.0));
pondCrack = min(pondCrack, 1.0) * pondIce;
float pondSkate = min(pondSkates(pondPlace * 0.55) + pondSkates(pondPlace * 0.9 + 3.7), 1.0);
// The powder snow: streaks along the wind, and more of it near the curb.
vec2 pondWind = vec2(dot(pondPlace, vec2(0.94, 0.34)), dot(pondPlace, vec2(-0.34, 0.94)));
float pondDrift = woodNoise(vec2(pondWind.x * 0.3, pondWind.y * 1.9)) * 0.65 + woodOctave(vec2(pondWind.x * 1.1, pondWind.y * 6.0)) * 0.35;
float pondRim = 1.0 - smoothstep(0.25, 1.1, pondInset(vStagePosition));
float pondPowder = 0.85 * smoothstep(0.59, 0.78, pondDrift + 0.3 * pondRim);
vec3 pondColor = mix(${glslColor(POND_COLORS.frost)}, ${glslColor(POND_COLORS.clear)}, pondClear);
// The frost is uneven: lighter where it is thick, with a fine mottle, and with patches of the
// fine scratches of many skates in two directions. Scratches at a right angle over all of the ice
// looked like a grid.
pondColor *= (0.74 + 0.52 * smoothstep(0.3, 0.8, pondFrost)) * (1.0 + 0.7 * (pondCloud - 0.5) * (1.0 - pondClear));
vec2 pondSlant = vec2(dot(pondPlace, vec2(0.5, 0.87)), dot(pondPlace, vec2(-0.87, 0.5)));
float pondScuff = smoothstep(0.66, 0.84, woodOctave(vec2(pondWind.x * 0.9, pondWind.y * 31.0))) + smoothstep(0.68, 0.84, woodOctave(vec2(pondSlant.x * 0.8 + 5.0, pondSlant.y * 27.0)));
pondScuff *= smoothstep(0.3, 0.65, woodNoise(pondPlace * 0.7 + 23.0));
pondColor = mix(pondColor, ${glslColor(POND_COLORS.powder)}, 0.22 * smoothstep(0.55, 0.8, pondFrost) + 0.14 * min(pondScuff, 1.0) * (1.0 - 0.5 * pondClear));
pondColor = mix(pondColor, ${glslColor(POND_COLORS.crack)}, pondCrack * 0.8);
pondColor += ${glslColor(POND_COLORS.crack)} * pondSkate * 0.3;
pondColor = mix(pondColor, ${glslColor(POND_COLORS.powder)}, pondPowder);
// A stone: a rough tone, and snow on its top with an uneven edge.
vec3 pondGrid = vStagePosition * 7.0;
float pondRough = woodNoise(pondGrid.xz + pondGrid.y) * 0.6 + woodNoise(pondGrid.xz * 3.1 + pondGrid.y * 2.0) * 0.4;
float pondPatch = woodNoise(vStagePosition.xz * 2.3 + 20.0);
float pondCap = smoothstep(0.5, 0.75, pondUp * 0.8 + 0.5 * (pondRough - 0.5) + 0.6 * (pondPatch - 0.45)) * step(0.02, vStagePosition.y);
vec3 pondStone = mix(diffuseColor.rgb * (0.6 + 0.8 * pondRough), ${glslColor(POND_COLORS.snow)}, pondCap);
// The snow: on the ice in the streaks, and on the tops of the stones.
float pondSnow = pondIce * pondPowder + pondCurb * pondCap;
float pondGrain = woodGrain(vStagePosition);
vec3 pondTimber = diffuseColor.rgb * (1.0 + ${STAGE_FINISH.grain.toFixed(3)} * pondGrain);
diffuseColor.rgb = pondIce * pondColor + pondCurb * pondStone + pondWood * pondTimber;
`;

const POND_ROUGHNESS_GLSL = /* glsl */ `
float pondIceRough = mix(${POND.roughness.frost.toFixed(3)}, ${POND.roughness.clear.toFixed(3)}, pondClear);
pondIceRough = mix(pondIceRough, 0.8, pondCrack * 0.6);
pondIceRough = mix(pondIceRough, ${POND.roughness.snow.toFixed(3)}, pondSnow);
float pondWoodRough = clamp(${STAGE_FINISH.roughness.toFixed(3)} - ${STAGE_FINISH.grainRoughness.toFixed(3)} * pondGrain, 0.05, 1.0);
roughnessFactor = pondIce * pondIceRough + pondCurb * ${POND.roughness.stone.toFixed(3)} + pondWood * pondWoodRough;
`;

// The baked light of the sides of the curb, which the key light does not reach, and the pale light
// that the ice scatters.
const POND_EMISSIVE_GLSL = /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * ${POND.sideGlow.toFixed(3)} * pondCurb * (1.0 - smoothstep(0.2, 0.7, pondUp));
totalEmissiveRadiance += diffuseColor.rgb * ${glslColor(POND.iceGlow)} * pondIce;
`;

// The clear layer: strong on clear ice, weak on frost, and none under snow or on a stone. The wood
// keeps its thin lacquer.
const POND_MATERIAL_GLSL = /* glsl */ `
#ifdef USE_CLEARCOAT
float pondCoat = mix(${POND.coat.frost.toFixed(3)}, ${POND.coat.clear.toFixed(3)}, pondClear) * (1.0 - pondSnow) * (1.0 - 0.6 * pondCrack);
material.clearcoat = pondIce * pondCoat + pondWood * ${STAGE_FINISH.clearcoat.toFixed(3)};
material.clearcoatRoughness = max(mix(${STAGE_FINISH.clearcoatRoughness.toFixed(3)}, ${POND.coat.roughness.toFixed(3)}, pondIce), 0.0525);
#endif
`;

const POND_GLOSS_GLSL = /* glsl */ `
reflectedLight.directSpecular *= pondIce * ${POND.gloss.ice.toFixed(3)} * (1.0 - pondSnow) + pondWood * ${POND.gloss.wood.toFixed(3)} + pondCurb * ${POND.gloss.stone.toFixed(3)};
`;

/** The surface of the pond: the ice, the stones of the curb, and the wood of the podium. */
const POND_SURFACE: StageSurface = {
  name: 'pond',
  roughness: POND.roughness.frost,
  clearcoat: POND.coat.clear,
  clearcoatRoughness: POND.coat.roughness,
  uniforms: () => ({}),
  declarations: POND_GLSL,
  color: POND_COLOR_GLSL,
  roughnessGlsl: POND_ROUGHNESS_GLSL,
  emissive: POND_EMISSIVE_GLSL,
  material: POND_MATERIAL_GLSL,
  gloss: POND_GLOSS_GLSL,
};

/** The style of the stage of the Christmas town: the frozen pond. */
export const TOWN_STAGE: StageStyle = { parts: POND_PARTS, surface: POND_SURFACE };
