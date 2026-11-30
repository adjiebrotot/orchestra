import type { MeshBuilder, Rgb } from '../models/mesh.ts';
import { quad } from '../models/primitives.ts';
import { STAGE_EDGE_ROOM, STAGE_THICKNESS, addCap, stageOutline } from '../models/stage.ts';
import type { StageParts } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import { mix, randomOf } from './christmas-town-mesh.ts';
import { SUN, SUN_DIRECTION } from './island-mesh.ts';
import { STAGE_FINISH, WOOD_GRAIN_GLSL } from './stage.ts';
import type { StageStyle, StageSurface } from './stage.ts';

/**
 * The stage of the sunny island (design 4.5, venues): a shelf of dark volcanic rock that rises
 * out of the sand, with a large woven mat on its flat top. The sea wore the rim of the shelf
 * round, and the rim breaks into blocks. The podium and the conductor stand stay wood. The values
 * are in meters.
 */
export const SHELF = {
  /** The least and the largest length of one block of the rim along the outline. */
  block: [0.4, 1.0],
  /** The distance from the outline to the flat top inside the rim. */
  top: 0.29,
  /** The least and the largest distance from the outline to the crown of a block. */
  rim: [0.1, 0.24],
  /** The depth of the worn shoulder of a block below its crown: the least and the largest. */
  shoulder: [0.05, 0.16],
  /** The largest distance of the foot of the rim in from the outline. */
  foot: 0.05,
  /** The height of the crown of a low hump above the top: the least and the largest. */
  hump: [0.03, 0.075],
  /** The height of the crown of a broken block, below the top: the least and the largest. */
  low: [-0.13, -0.04],
  /**
   * The mat: the distance of its edge in from the outline, the width of one strip of its weave,
   * the width of its dark hem, and the length of its fringe.
   */
  mat: { inset: 0.45, strip: 0.035, hem: 0.045, fringe: 0.05 },
  /**
   * The bands of the pattern of the mat, in strips of the weave: the distance from one band to
   * the next, the height of a band, and the distance from one diamond to the next.
   */
  bands: { every: 40, height: 9, diamond: 8 },
  /** The roughness of the mat, of the worn rock of the top, and of the rim. */
  roughness: { mat: 0.92, top: 0.68, rim: 0.9 },
  /** The factor of the direct gloss of the lights: on the mat, on the rock, and on the wood. */
  gloss: { mat: 0.12, rock: 0.3, wood: STAGE_FINISH.specular },
} as const;

/** The colors of the shelf and of the mat, in linear values. */
export const SHELF_COLORS = {
  /** The lightest and the darkest block of the rock. */
  basalt: [0.05, 0.047, 0.047],
  basaltDark: [0.022, 0.021, 0.023],
  /** The flat top of the rock. The surface knows the top by this color, so no block has it. */
  top: [0.036, 0.034, 0.035],
  /** The pale salt and lichen on the rock. */
  salt: [0.13, 0.125, 0.115],
  /** The sand that the wind leaves on the rock and at its foot. */
  sand: [0.47, 0.37, 0.21],
  /** The light and the dark strips of dry pandanus leaf. */
  strip: [0.24, 0.122, 0.031],
  stripDark: [0.14, 0.064, 0.015],
  /** The dyed strips of the bands and of the border. */
  dye: [0.03, 0.012, 0.007],
  /** The hem of the mat. */
  hem: [0.055, 0.024, 0.01],
} as const satisfies Record<string, Rgb>;

/** One row of the profile of a block: the distance in from the outline, and the height. */
type RimRow = readonly [inset: number, y: number];

/** One block of the rim: its place on the outline, its tone, and its profile at its two ends. */
interface RimBlock {
  /** The side of the outline. */
  readonly side: number;
  /** The start and the end of the block along the side, from 0 to 1. */
  readonly span: readonly [number, number];
  /** The tone of the block, from 0 (light) to 1 (dark). */
  readonly tone: number;
  /**
   * The profile at the start and at the end of the block, from the foot in the sand up: the foot,
   * the belly, the worn shoulder, the crown, and the edge of the flat top.
   */
  readonly ends: readonly [readonly RimRow[], readonly RimRow[]];
}

/**
 * Gives the blocks of the rim around the outline, from a seeded random source. Each block has its
 * own profile, so the rim steps from block to block, as rock that breaks up.
 *
 * @param side The stage side `S`, in meters.
 * @returns The blocks, in the order of the outline.
 */
function rimBlocks(side: number): RimBlock[] {
  const random = randomOf(2718);
  const outline = stageOutline(side);
  const within = (range: readonly [number, number]): number =>
    range[0] + (range[1] - range[0]) * random();
  const blocks: RimBlock[] = [];
  for (let k = 0; k < outline.length; k++) {
    const from = outline[k] ?? [0, 0];
    const to = outline[(k + 1) % outline.length] ?? [0, 0];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const count = Math.max(1, Math.round(length / within(SHELF.block)));
    // The joints between the blocks of this side, each a little off its even place.
    const joints = Array.from({ length: count + 1 }, (_, i) =>
      i === 0 || i === count ? i / count : (i + (random() - 0.5) * 0.6) / count,
    );
    for (let i = 0; i < count; i++) {
      // The crown of a block: at the height of the top, a low hump above it, or a broken block
      // below it.
      const kind = random();
      const crown = within(kind < 0.25 ? SHELF.low : kind < 0.75 ? [-0.015, 0.02] : SHELF.hump);
      const top = within(SHELF.rim);
      const drop = within(SHELF.shoulder);
      const shoulder = top * (0.2 + 0.35 * random());
      const belly = 0.05 * random();
      const bellyDrop = 0.2 + 0.1 * random();
      const foot = SHELF.foot * random();
      // Each end of the block moves each row a little, so a block is no plain prism.
      const end = (): RimRow[] => {
        const move = (): number => (random() - 0.5) * 0.04;
        const high = crown + move() * 0.5;
        return [
          [Math.max(0, foot + move()), -STAGE_THICKNESS],
          [Math.max(0, belly + move()), Math.min(high - drop - 0.05, -bellyDrop + move())],
          [Math.max(0.01, shoulder + move()), high - drop + move()],
          [Math.min(SHELF.top - 0.03, top + move()), high],
          [SHELF.top, 0],
        ];
      };
      blocks.push({
        side: k,
        span: [joints[i] ?? 0, joints[i + 1] ?? 1],
        tone: 0.08 + 0.92 * random(),
        ends: [end(), end()],
      });
    }
  }
  return blocks;
}

/**
 * Gives the points of one end of a block of the rim.
 *
 * @param side The stage side `S`, in meters.
 * @param block The block.
 * @param end The end: 0 for the start of the block, 1 for its end.
 * @returns The point of each row of the profile.
 */
function rimPoints(side: number, block: RimBlock, end: 0 | 1): Vec3[] {
  return block.ends[end].map(([inset, y]): Vec3 => {
    const outline = stageOutline(side, inset);
    const from = outline[block.side] ?? [0, 0];
    const to = outline[(block.side + 1) % outline.length] ?? [0, 0];
    const along = block.span[end];
    return [from[0] + (to[0] - from[0]) * along, y, from[1] + (to[1] - from[1]) * along];
  });
}

/**
 * Adds the top of the shelf: one flat face at y = 0 inside the rim. The surface draws the mat and
 * the ring of rock around it. The face has the color {@link SHELF_COLORS}.top, by which the
 * surface knows it.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addShelfTop(builder: MeshBuilder, side: number): void {
  addCap(builder, stageOutline(side, SHELF.top), 0, true, SHELF_COLORS.top);
}

/**
 * Adds the rim of the shelf: blocks of rock around the outline. Each block has its own tone and
 * its own profile, from its foot in the sand up its belly and over a worn shoulder to its crown,
 * and a face from the crown to the flat top. A wall closes the step between two blocks. The rim
 * stays in the outline and within {@link STAGE_EDGE_ROOM} of it.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addShelfRim(builder: MeshBuilder, side: number): void {
  const blocks = rimBlocks(side);
  for (const [i, block] of blocks.entries()) {
    const a = rimPoints(side, block, 0);
    const b = rimPoints(side, block, 1);
    const faces: number[] = [];
    for (let r = 0; r + 1 < a.length; r++) {
      faces.push(...quad(a[r]!, b[r]!, b[r + 1]!, a[r + 1]!));
    }
    // The wall between the end of this block and the start of the next block. The two profiles
    // lie in one upright plane, and the wall shows from the two sides.
    const next = blocks[(i + 1) % blocks.length];
    if (next) {
      const c = rimPoints(side, next, 0);
      for (let r = 0; r + 1 < b.length; r++) {
        faces.push(...quad(b[r]!, c[r]!, c[r + 1]!, b[r + 1]!));
        faces.push(...quad(c[r]!, b[r]!, b[r + 1]!, c[r + 1]!));
      }
    }
    builder.add(faces, { color: mix(SHELF_COLORS.basalt, SHELF_COLORS.basaltDark, block.tone) });
  }
}

/** The parts of the mesh of the shelf: its flat top and its rim of blocks. */
const SHELF_PARTS: StageParts = { addTop: addShelfTop, addEdge: addShelfRim };

/**
 * Writes numbers as a GLSL vector.
 *
 * @param values The numbers.
 * @returns The text of the vector.
 */
function glslVector(values: readonly number[]): string {
  return `vec${values.length}(${values.map((value) => value.toFixed(4)).join(', ')})`;
}

/**
 * Writes a number as a GLSL float.
 *
 * @param value The number.
 * @returns The text, with a decimal point.
 */
function glslFloat(value: number): string {
  return value.toFixed(4);
}

// The functions of the surface of the shelf.
const SHELF_GLSL = /* glsl */ `
${WOOD_GRAIN_GLSL}
// The distance of a point in from the outline of the stage.
float shelfInset(vec3 p) {
  vec2 a = abs(p.xz);
  return min(uHalfSide - max(a.x, a.y), (2.0 * uHalfSide - uCornerCut - a.x - a.y) * 0.70710678);
}

// The place of a point along the side of the outline that it is nearest to.
float shelfAlong(vec3 p) {
  vec2 a = abs(p.xz);
  float side = uHalfSide - max(a.x, a.y);
  float cut = (2.0 * uHalfSide - uCornerCut - a.x - a.y) * 0.70710678;
  return cut < side ? (a.x - a.y) * 0.70710678 : (a.x > a.y ? p.z : p.x);
}

vec2 shelfHash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

// The cracks of the rock: the distance to the border of cells with a seed in each cell of a grid.
float shelfCracks(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = p - cell;
  float nearest = 8.0;
  float second = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 d = g + shelfHash2(cell + g) - f;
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

// A band from the value a to the value b of a coordinate, with edges as wide as a pixel.
float shelfBand(float x, float a, float b) {
  float w = fwidth(x) * 0.75 + 1e-5;
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}
`;

// The color of the shelf after the vertex colors. The top is the face with the color of the top:
// the mat lies on it, and a ring of worn rock shows around the mat. The rim is each other face
// near the outline, and the rest is the wood of the podium and of the conductor stand. Each
// pattern runs for each pixel, with no branch, because a branch gives no valid width of a pixel
// at its border. Each pattern of the weave fades to its mean when a strip is smaller than a
// pixel, so the mat does not shimmer.
const SHELF_COLOR_GLSL = /* glsl */ `
vec3 shelfNormal = normalize(vStageNormal);
float shelfUp = shelfNormal.y;
vec3 shelfTag = abs(vColor.rgb - ${glslVector(SHELF_COLORS.top)});
float shelfTop = 1.0 - step(1e-4, max(shelfTag.r, max(shelfTag.g, shelfTag.b)));
float shelfIn = shelfInset(vStagePosition);
float shelfRim = (1.0 - shelfTop) * step(shelfIn, ${glslFloat(STAGE_EDGE_ROOM + 0.02)});
float shelfWood = (1.0 - shelfTop) * (1.0 - shelfRim);
vec2 shelfPlace = vStagePosition.xz;
float shelfSide = shelfAlong(vStagePosition);

// The mat: its edge is a little uneven, as a mat that hands made.
float shelfMatIn = shelfIn - ${glslFloat(SHELF.mat.inset)} - (woodNoise(vec2(shelfSide * 1.7, shelfIn * 0.5)) - 0.5) * 0.024;
float shelfPixel = fwidth(shelfIn) * 0.75 + 1e-5;
float shelfMat = shelfTop * smoothstep(-shelfPixel, shelfPixel, shelfMatIn);
// The weave: strips along x and along z go over and under, one after the other. A strip is round
// across its width, and each strip has its own tone.
vec2 shelfCell = shelfPlace / ${glslFloat(SHELF.mat.strip)};
vec2 shelfId = floor(shelfCell);
vec2 shelfPart = fract(shelfCell);
float shelfOver = mod(shelfId.x + shelfId.y, 2.0);
float shelfAcross = mix(shelfPart.x, shelfPart.y, shelfOver);
float shelfRound = 1.0 - pow(abs(shelfAcross - 0.5) * 2.0, 3.0);
float shelfTone = woodHash(vec2(mix(shelfId.x + 37.0, shelfId.y, shelfOver), shelfOver * 5.0));
vec2 shelfWidth = fwidth(shelfCell);
float shelfFine = 1.0 - smoothstep(0.3, 0.75, max(shelfWidth.x, shelfWidth.y));
float shelfWeave = mix(0.86, 0.6 + 0.4 * shelfRound, shelfFine);
float shelfStrip = mix(0.5, shelfTone, shelfFine);
// The bands of the pattern run from the left to the right: two dyed lines with a row of diamonds
// between them. Far from the camera, a band is an even tone.
float shelfRow = mod(shelfCell.y + 7.0, ${glslFloat(SHELF.bands.every)}) - 2.0;
float shelfBandAt = shelfBand(shelfRow, 0.0, ${glslFloat(SHELF.bands.height)});
float shelfRowId = floor(shelfRow);
float shelfLines = step(shelfRowId, 0.5) + step(${glslFloat(SHELF.bands.height - 1.5)}, shelfRowId);
float shelfDiamond = step(abs(mod(shelfId.x, ${glslFloat(SHELF.bands.diamond)}) - ${glslFloat(SHELF.bands.diamond / 2)}) + abs(shelfRowId - ${glslFloat((SHELF.bands.height - 1) / 2)}), 2.5);
float shelfMotif = mix(0.45, min(shelfLines + shelfDiamond, 1.0), shelfFine) * shelfBandAt;
// The border: two dyed lines inside the hem, along the edge of the mat.
float shelfBorder = shelfBand(shelfMatIn, 0.11, 0.15) + shelfBand(shelfMatIn, 0.19, 0.26);
float shelfHem = 1.0 - smoothstep(${glslFloat(SHELF.mat.hem)} - shelfPixel, ${glslFloat(SHELF.mat.hem)} + shelfPixel, shelfMatIn);
// The sun bleached the mat in soft patches.
float shelfBleach = woodNoise(shelfPlace * 0.7 + 5.0) * 0.6 + woodNoise(shelfPlace * 2.3) * 0.4;
vec3 shelfMatColor = mix(${glslVector(SHELF_COLORS.stripDark)}, ${glslVector(SHELF_COLORS.strip)}, shelfStrip);
shelfMatColor = mix(shelfMatColor, ${glslVector(SHELF_COLORS.dye)}, 0.85 * max(shelfMotif, shelfBorder));
shelfMatColor = mix(shelfMatColor, ${glslVector(SHELF_COLORS.hem)}, shelfHem);
shelfMatColor *= shelfWeave * (0.85 + 0.3 * shelfBleach);

// The rock: a mottle, fine pits, a few cracks, pale salt, and sand that the wind left on it.
vec3 shelfGrid = vStagePosition * 3.1;
float shelfMottle = woodNoise(shelfGrid.xz + shelfGrid.y * 1.3) * 0.6 + woodNoise(shelfGrid.xz * 3.7 + shelfGrid.y * 2.9) * 0.4;
float shelfPits = woodOctave(vStagePosition.xz * 46.0 + vStagePosition.y * 31.0);
float shelfCrack = 1.0 - smoothstep(0.0, 0.02 + fwidth(shelfPlace.x) * 2.0, shelfCracks(shelfPlace * 1.3 + vStagePosition.y * 0.9 + 3.0));
shelfCrack *= smoothstep(0.35, 0.6, woodNoise(shelfPlace * 0.6 + 17.0));
vec3 shelfRock = diffuseColor.rgb * (0.62 + 0.76 * shelfMottle) * (0.8 + 0.4 * shelfPits) * (1.0 - 0.6 * shelfCrack);
float shelfSalt = smoothstep(0.62, 0.86, woodNoise(shelfPlace * 1.1 + 40.0) * 0.7 + 0.3 * shelfMottle);
shelfRock = mix(shelfRock, ${glslVector(SHELF_COLORS.salt)}, 0.3 * shelfSalt);
// The sand lies in the hollows of the top near the rim, and it covers the foot of the rim.
float shelfDust = smoothstep(0.56, 0.82, woodNoise(shelfPlace * 2.6 + 9.0) * 0.6 + shelfPits * 0.25 + 0.35 * (1.0 - smoothstep(0.1, 0.45, shelfIn))) * shelfTop;
float shelfFoot = smoothstep(-0.2, -0.36, vStagePosition.y + 0.1 * (shelfMottle - 0.5)) * shelfRim;
shelfRock = mix(shelfRock, ${glslVector(SHELF_COLORS.sand)} * (0.8 + 0.4 * shelfPits), max(0.55 * shelfDust, shelfFoot));
// The fringe of the mat lies on the rock, and the mat casts a thin shade at its edge.
float shelfOut = -shelfMatIn;
float shelfThread = (1.0 - smoothstep(0.22, 0.3, abs(fract(shelfSide * 38.0) - 0.5))) * step(shelfOut, ${glslFloat(SHELF.mat.fringe)} * (0.55 + 0.45 * woodHash(vec2(floor(shelfSide * 38.0), 3.0))));
float shelfFringe = shelfThread * step(0.0, shelfOut) * shelfTop;
shelfRock *= 1.0 - 0.45 * shelfTop * (1.0 - smoothstep(0.0, 0.035, shelfOut));
shelfRock = mix(shelfRock, ${glslVector(SHELF_COLORS.strip)} * 0.9, shelfFringe);

float shelfGrain = woodGrain(vStagePosition);
vec3 shelfTimber = diffuseColor.rgb * (1.0 + ${glslFloat(STAGE_FINISH.grain)} * shelfGrain);
diffuseColor.rgb = shelfWood * shelfTimber + (1.0 - shelfWood) * mix(shelfRock, shelfMatColor, shelfMat);
`;

const SHELF_ROUGHNESS_GLSL = /* glsl */ `
float shelfWoodRough = clamp(${glslFloat(STAGE_FINISH.roughness)} - ${glslFloat(STAGE_FINISH.grainRoughness)} * shelfGrain, 0.05, 1.0);
float shelfTopRough = mix(${glslFloat(SHELF.roughness.top)}, ${glslFloat(SHELF.roughness.mat)}, max(shelfMat, shelfDust));
roughnessFactor = shelfWood * shelfWoodRough + shelfRim * ${glslFloat(SHELF.roughness.rim)} + shelfTop * shelfTopRough;
`;

// The rim takes the baked light of the island (`islandLightAt()` of `scene/island-mesh.ts`): the
// sun, the sky, and the bounce of the sand. Thus a block of the rim has the light of a rock of the
// beach beside it. The pool of the stage lights ends at the outline, so the stage lights gave the
// rim a dark and uneven light.
const SHELF_EMISSIVE_GLSL = /* glsl */ `
vec3 shelfLight = ${glslVector(SUN.light)} * max(0.0, dot(shelfNormal, ${glslVector(SUN_DIRECTION)}))
  + ${glslVector(SUN.sky)} * (0.55 + 0.45 * shelfUp)
  + ${glslVector(SUN.bounce)} * (0.5 - 0.5 * shelfUp);
totalEmissiveRadiance += diffuseColor.rgb * shelfLight * shelfRim;
`;

// The wood keeps its thin lacquer. The mat and the rock have no clear layer.
const SHELF_MATERIAL_GLSL = /* glsl */ `
#ifdef USE_CLEARCOAT
material.clearcoat = shelfWood * ${glslFloat(STAGE_FINISH.clearcoat)};
#endif
`;

// The rim has its baked light, so it takes no light of the stage lights.
const SHELF_GLOSS_GLSL = /* glsl */ `
float shelfLit = 1.0 - shelfRim;
reflectedLight.directDiffuse *= shelfLit;
reflectedLight.indirectDiffuse *= shelfLit;
reflectedLight.indirectSpecular *= shelfLit;
reflectedLight.directSpecular *= shelfLit * (shelfWood * ${glslFloat(SHELF.gloss.wood)} + shelfTop * mix(${glslFloat(SHELF.gloss.rock)}, ${glslFloat(SHELF.gloss.mat)}, shelfMat));
`;

/** The surface of the shelf: the mat, the rock of the top and the rim, and the wood of the podium. */
const SHELF_SURFACE: StageSurface = {
  name: 'shelf',
  roughness: SHELF.roughness.mat,
  clearcoat: STAGE_FINISH.clearcoat,
  clearcoatRoughness: STAGE_FINISH.clearcoatRoughness,
  uniforms: () => ({}),
  declarations: SHELF_GLSL,
  color: SHELF_COLOR_GLSL,
  roughnessGlsl: SHELF_ROUGHNESS_GLSL,
  emissive: SHELF_EMISSIVE_GLSL,
  material: SHELF_MATERIAL_GLSL,
  gloss: SHELF_GLOSS_GLSL,
};

/** The style of the stage of the sunny island: the shelf of rock with its mat. */
export const ISLAND_STAGE: StageStyle = { parts: SHELF_PARTS, surface: SHELF_SURFACE };
