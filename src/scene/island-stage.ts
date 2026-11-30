import type { MeshBuilder, Rgb } from '../models/mesh.ts';
import { quad } from '../models/primitives.ts';
import { STAGE_THICKNESS, addBand, addCap, stageOutline } from '../models/stage.ts';
import type { FloorPoint, StageParts } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import { BUILDING_COLORS } from './island-buildings.ts';
import { SUN, SUN_DIRECTION } from './island-mesh.ts';
import { BOARD_GLSL, WOOD_GRAIN_GLSL, glslVector } from './stage.ts';
import type { StageStyle, StageSurface } from './stage.ts';

/**
 * The stage of the sunny island (design 4.5, venues): a deck of sun-bleached hardwood on posts in
 * the sand, as the pier and the huts of the lagoon. The top is wide boards with no finish. The
 * edge is the ends of the boards over a fascia beam, with posts that go into the sand and open
 * shade under the deck. The podium takes the color of the boards. The values are in meters.
 */
export const DECK = {
  /**
   * The width of a board of the top, as a plank of the pier. The boards run from the left to the
   * right.
   */
  board: 0.24,
  /** The distance from one joist under the boards to the next. Each joist has a row of nails. */
  joist: 0.6,
  /** The length of the shortest board, in joists, and the number of joists that a board can add. */
  length: [4, 3],
  /** The half width of the gap between two boards. */
  gap: 0.005,
  /** The thickness of the boards at the edge, and how far they stand out of the fascia beam. */
  nosing: [0.035, 0.03],
  /** The height of the fascia beam below the boards. */
  fascia: 0.13,
  /**
   * A post: its side, the height of its head above the top, the height of the point of its cap
   * above the head, its depth below the floor, and the largest distance from one post to the next.
   */
  post: { side: 0.14, head: 0.045, cap: 0.028, foot: 0.12, spacing: 2.2 },
  /** The distance from the outline in to the dark wall under the deck. */
  under: 0.32,
  /**
   * The steps from the boardwalk to the middle of the front edge: their width, the depth of a
   * tread, and their number. A post stands at each side of the steps.
   */
  steps: { width: 1.5, depth: 0.3, count: 2 },
  /**
   * The distance from the edge at which the layer of blown sand ends, and that of the sand in the
   * gaps.
   */
  sand: [0.42, 1.3],
  /** The roughness of the dry boards and of the sand on them. */
  roughness: { wood: 0.93, sand: 0.98 },
  /** The factor of the direct gloss of the lights on the boards: bleached wood has no sheen. */
  gloss: 0.16,
  /**
   * The light of the sun on the boards: the pool factor that each place of the boards takes in
   * place of the pool of the stage lights, and the gain far from the middle of the pool, where
   * the cone of the key light ends. The sun lights all of the deck. With the pool, the back of
   * the deck was dark beside the bright sand.
   */
  sun: { level: 0.82, far: 1.6 },
} as const;

/** The colors of the deck, in linear values. */
export const DECK_COLORS = {
  /** A board that the sun turned silver gray. */
  silver: [0.2, 0.19, 0.168],
  /** A board that keeps a part of the brown of the hardwood. */
  warm: [0.165, 0.13, 0.095],
  /** The palest parts of a board, where the sun took all of its color. */
  pale: [0.255, 0.247, 0.225],
  /** The head of a nail. */
  nail: [0.02, 0.014, 0.01],
  /** The sand that the wind leaves on the boards and at the feet of the posts. */
  sand: [0.5, 0.4, 0.235],
  /** The ends of the boards at the edge. The surface knows them by this color. */
  nosing: [0.2, 0.185, 0.16],
  /** The fascia beam. The surface knows it by this color. */
  fascia: [0.17, 0.13, 0.092],
  /** A post: the wood of the posts of the pier. The surface knows it by this color. */
  post: BUILDING_COLORS.post,
  /** The shade under the deck. The surface knows it by this color. */
  under: [0.011, 0.01, 0.01],
} as const satisfies Record<string, Rgb>;

/** The place of one post: its point on the outline, and the unit direction out of the stage. */
interface PostSpot {
  /** The point on the outline, as x and z. */
  readonly at: FloorPoint;
  /** The unit direction out of the stage, as x and z. */
  readonly out: FloorPoint;
  /** True for a post at a corner of the outline. */
  readonly corner: boolean;
}

/**
 * Gives the places of the posts of the deck: one at each corner of the outline, and posts along
 * each side at most {@link DECK}.post.spacing apart. On the front side, a post stands at each
 * side of the steps.
 *
 * @param side The stage side `S`, in meters.
 * @returns The places.
 */
function deckPosts(side: number): PostSpot[] {
  const outline = stageOutline(side);
  const count = outline.length;
  // The unit direction out of each side of the outline.
  const normals = outline.map(([x, z], k): FloorPoint => {
    const [nx, nz] = outline[(k + 1) % count] ?? [0, 0];
    const length = Math.hypot(nx - x, nz - z);
    return [-(nz - z) / length, (nx - x) / length];
  });
  const spots: PostSpot[] = [];
  for (const [k, from] of outline.entries()) {
    const to = outline[(k + 1) % count] ?? [0, 0];
    const out = normals[k] ?? [0, 1];
    const before = normals[(k + count - 1) % count] ?? [0, 1];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    // The post of the corner looks along the middle of the directions of its two sides.
    const turn = Math.hypot(out[0] + before[0], out[1] + before[1]);
    spots.push({
      at: from,
      out: [(out[0] + before[0]) / turn, (out[1] + before[1]) / turn],
      corner: true,
    });
    // The front side has two spans, one at each side of the steps. Each other side has one span.
    const gate = (DECK.steps.width / 2 + DECK.post.side / 2 + 0.02) / length;
    const spans: (readonly [number, number])[] =
      k === 0 && gate < 0.4
        ? [
            [0, 0.5 - gate],
            [0.5 + gate, 1],
          ]
        : [[0, 1]];
    for (const [start, end] of spans) {
      const posts = Math.max(1, Math.round(((end - start) * length) / DECK.post.spacing));
      for (let i = start > 0 ? 0 : 1; i < posts + (end < 1 ? 1 : 0); i++) {
        const share = start + ((end - start) * i) / posts;
        spots.push({
          at: [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share],
          out,
          corner: false,
        });
      }
    }
  }
  return spots;
}

/**
 * Adds one post of the deck: a square post from below the sand to its head above the top, with a
 * cap of four faces. The inner face of the post is in the fascia beam. A post of a corner stands
 * deeper in the beam, because the two beams of the corner go back from its inner face.
 *
 * @param builder The builder.
 * @param spot The place of the post.
 */
function addPost(builder: MeshBuilder, spot: PostSpot): void {
  const { side, head, cap, foot } = DECK.post;
  const sink = spot.corner ? 0.035 : 0.012;
  const [x, z] = spot.at;
  const [ox, oz] = spot.out;
  const at = (across: number, outward: number, y: number): Vec3 => [
    x - oz * across + ox * outward,
    y,
    z + ox * across + oz * outward,
  ];
  const half = side / 2;
  const corners: (readonly [number, number])[] = [
    [-half, side - sink],
    [half, side - sink],
    [half, -sink],
    [-half, -sink],
  ];
  const low = -STAGE_THICKNESS - foot;
  const point = at(0, half - sink, head + cap);
  const faces: number[] = [];
  for (let k = 0; k < 4; k++) {
    const [a0, o0] = corners[k] ?? [0, 0];
    const [a1, o1] = corners[(k + 1) % 4] ?? [0, 0];
    faces.push(...quad(at(a1, o1, low), at(a0, o0, low), at(a0, o0, head), at(a1, o1, head)));
    faces.push(...at(a1, o1, head), ...at(a0, o0, head), ...point);
  }
  builder.add(faces, { color: DECK_COLORS.post });
}

/**
 * Adds the top of the deck: one flat face at y = 0 over the outline and the ends of the boards.
 * The surface draws the boards.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addBoards(builder: MeshBuilder, side: number): void {
  addCap(builder, stageOutline(side, -DECK.nosing[1]), 0, true, DECK_COLORS.silver);
}

/**
 * Adds the edge of the deck: the ends of the boards, which stand out of the fascia beam, the
 * beam, the posts, and the dark wall and the dark underside behind the beam. The space between
 * the beam and the sand stays open.
 *
 * @param builder The builder.
 * @param side The stage side `S`, in meters.
 */
function addFrame(builder: MeshBuilder, side: number): void {
  const outline = stageOutline(side);
  const [thickness, out] = DECK.nosing;
  const proud = stageOutline(side, -out);
  const behind = stageOutline(side, DECK.under);
  const beam = -thickness - DECK.fascia;
  const low = -STAGE_THICKNESS - DECK.post.foot;
  addBand(builder, { points: proud, y: -thickness }, { points: proud, y: 0 }, DECK_COLORS.nosing);
  addBand(
    builder,
    { points: outline, y: -thickness },
    { points: proud, y: -thickness },
    DECK_COLORS.under,
  );
  addBand(
    builder,
    { points: outline, y: beam },
    { points: outline, y: -thickness },
    DECK_COLORS.fascia,
  );
  addBand(builder, { points: behind, y: beam }, { points: outline, y: beam }, DECK_COLORS.under);
  addBand(builder, { points: behind, y: low }, { points: behind, y: beam }, DECK_COLORS.under);
  for (const spot of deckPosts(side)) {
    addPost(builder, spot);
  }
}

/** The parts of the mesh of the deck: the boards and the frame. */
const DECK_PARTS: StageParts = { addTop: addBoards, addEdge: addFrame };

// The functions of the surface of the deck.
const DECK_GLSL = /* glsl */ `
${WOOD_GRAIN_GLSL}
${BOARD_GLSL}
// 1 on a face with the vertex color of a part, else 0.
float deckIs(vec3 color, vec3 part) {
  vec3 d = abs(color - part);
  return 1.0 - step(1e-4, max(d.r, max(d.g, d.b)));
}
`;

const BOARD = DECK.board.toFixed(3);
const JOIST = DECK.joist.toFixed(3);
const FLOOR = (-STAGE_THICKNESS).toFixed(3);

// The color of the deck after the vertex colors. The top is the face that points up at y = 0.
// The frame is each face with the color of a part of the frame, and the rest is the podium with
// the conductor stand. Each pattern runs for each pixel, with no branch, because a branch gives no
// valid width of a pixel to the lines at its border.
const DECK_COLOR_GLSL = /* glsl */ `
vec3 deckNormal = normalize(vStageNormal);
float deckTop = step(0.99, deckNormal.y) * step(abs(vStagePosition.y), 0.001);
float deckEdge = stageInset(vStagePosition);
float deckPost = deckIs(vColor.rgb, ${glslVector(DECK_COLORS.post)});
float deckBeam = deckIs(vColor.rgb, ${glslVector(DECK_COLORS.fascia)});
float deckNose = deckIs(vColor.rgb, ${glslVector(DECK_COLORS.nosing)});
float deckUnder = deckIs(vColor.rgb, ${glslVector(DECK_COLORS.under)});
float deckFrame = (1.0 - deckTop) * min(deckPost + deckBeam + deckNose + deckUnder, 1.0);
float deckPodium = (1.0 - deckTop) * (1.0 - deckFrame);

// The boards of the top: rows along x. The first row starts at the front edge. Each board ends on
// a joist, and each row has boards of one length from a start of its own, so that the end joints
// do not line up. A point of the end of a board at the edge takes the board behind it.
vec2 deckPlace = vStagePosition.xz - deckNormal.xz * 0.06;
float deckRowAt = (deckPlace.y - uHalfSide - ${(DECK.nosing[1] + 0.02).toFixed(3)}) / ${BOARD};
float deckRow = floor(deckRowAt);
float deckAcross = fract(deckRowAt);
float deckLength = ${JOIST} * (${DECK.length[0].toFixed(1)} + floor(${DECK.length[1].toFixed(1)} * boardHash(vec2(deckRow, 3.0))));
float deckAlong = (deckPlace.x + ${JOIST} * (60.0 + floor(8.0 * boardHash(vec2(deckRow, 9.0))))) / deckLength;
vec2 deckBoard = vec2(floor(deckAlong), deckRow);
float deckEnd = min(fract(deckAlong), 1.0 - fract(deckAlong)) * deckLength;
float deckSide = min(deckAcross, 1.0 - deckAcross) * ${BOARD};
float deckGap = max(boardLine(deckSide, ${DECK.gap.toFixed(4)}), boardLine(deckEnd, ${(DECK.gap * 0.6).toFixed(4)}));
// The fine patterns fade where a pixel is wider than a few millimeters.
float deckFine = 1.0 - smoothstep(0.004, 0.015, fwidth(deckPlace.y) + fwidth(deckPlace.x));
// Each board has its own tone between silver gray and a warm gray brown, a grain, and pale parts
// where the sun took all of its color.
float deckTone = boardHash(deckBoard);
float deckAge = boardHash(deckBoard + 17.0);
vec3 deckWood = mix(${glslVector(DECK_COLORS.warm)}, ${glslVector(DECK_COLORS.silver)}, smoothstep(0.08, 0.55, deckAge));
vec2 deckGrainAt = vec2(deckPlace.x + deckTone * 37.0, deckPlace.y + deckAge * 0.41);
float deckGrain = woodOctave(deckGrainAt * vec2(0.5, 58.0)) * 0.55 + woodOctave(deckGrainAt * vec2(1.3, 150.0)) * 0.45;
deckGrain = deckGrain * 2.0 - 1.0;
float deckBleach = woodNoise(vec2(deckPlace.x * 0.8 + deckTone * 9.0, deckPlace.y * 4.0)) * 0.6 + woodNoise(deckPlace * 2.1 + 4.0) * 0.4;
deckWood = mix(deckWood, ${glslVector(DECK_COLORS.pale)}, 0.55 * smoothstep(0.45, 0.8, deckBleach));
deckWood *= (0.84 + 0.32 * deckTone) * (1.0 + 0.3 * deckGrain);
// Thin dark checks along the grain, where the dry wood split.
float deckCheck = smoothstep(0.7, 0.88, woodOctave(vec2(deckPlace.x * 1.7 + deckTone * 23.0, deckPlace.y * 110.0)));
deckCheck *= smoothstep(0.3, 0.6, woodNoise(vec2(deckPlace.x * 0.9 + deckAge * 7.0, deckRow * 1.7)));
deckWood *= 1.0 - 0.4 * deckCheck;
// The edges of a board are a little round, so they are darker at the gap.
deckWood *= 1.0 - 0.22 * deckFine * (1.0 - smoothstep(0.0, 0.02, deckSide));
// Two nail heads at each joist, with a faint dark stain around each. At the end of a board, the
// nails are a little in from the end.
float deckJoist = abs(fract(deckPlace.x / ${JOIST} + 0.5) - 0.5) * ${JOIST};
float deckNailAlong = mix(deckJoist, abs(deckEnd - 0.03), step(deckEnd, ${(DECK.joist / 2).toFixed(3)}));
float deckNailAt = length(vec2(deckNailAlong, (abs(deckAcross - 0.5) - 0.3) * ${BOARD}));
deckWood *= 1.0 - 0.2 * deckFine * (1.0 - smoothstep(0.005, 0.026, deckNailAt));
deckWood = mix(deckWood, ${glslVector(DECK_COLORS.nail)}, 0.85 * boardDot(deckNailAt, 0.0055));
deckWood *= 1.0 - 0.9 * deckGap;
// The blown sand: a thin layer near the edge and in the corners, more at some places, a little at
// the top of the steps, and thin lines in the gaps of the outer boards. The middle, where the
// players sit, stays clean.
float deckDrift = woodNoise(deckPlace * 1.4 + 8.0) * 0.6 + woodOctave(deckPlace * 6.0) * 0.4;
float deckRim = 1.0 - smoothstep(0.0, ${DECK.sand[0].toFixed(2)}, deckEdge);
float deckLong = smoothstep(0.25, 0.75, woodNoise(deckPlace * 0.38 + 31.0));
float deckCorner = 1.0 - smoothstep(0.0, 1.2, (2.0 * uHalfSide - uCornerCut - abs(deckPlace.x) - abs(deckPlace.y)) * 0.70710678);
float deckTrack = (1.0 - smoothstep(0.3, 0.95, abs(deckPlace.x))) * (1.0 - smoothstep(0.05, 0.75, uHalfSide - deckPlace.y));
float deckGrains = woodOctave(deckPlace * 170.0);
float deckLayer = smoothstep(0.56, 0.8, deckDrift * 0.45 + 0.55 * deckRim * (1.35 * deckLong - 0.05) + 0.4 * deckCorner * deckCorner + 0.24 * deckTrack);
// The layer ends in clumps and single grains: near its end, the fine noise sets where the sand
// lies.
float deckClumps = woodOctave(deckPlace * 34.0) * 0.6 + deckGrains * 0.4;
float deckSand = 0.82 * smoothstep(0.3, 0.7, deckLayer + (deckClumps - 0.5) * 1.2 * (1.0 - deckLayer));
float deckOuter = 1.0 - smoothstep(0.2, ${DECK.sand[1].toFixed(2)}, deckEdge);
deckSand = max(deckSand, boardLine(deckSide, 0.006) * deckOuter * smoothstep(0.35, 0.6, deckDrift)) * deckTop;
vec3 deckBoards = mix(deckWood, ${glslVector(DECK_COLORS.sand)} * (0.86 + 0.28 * deckGrains), deckSand);

// The frame. The fascia beam has a grain along its length, and the boards shade its top. A post
// has fibers along its height, and sand on its foot. The shade under the deck is a little lighter
// near the sand.
vec2 deckOut = vec2(-deckNormal.z, deckNormal.x);
float deckRun = dot(vStagePosition.xz, deckOut / max(length(deckOut), 1e-3));
float deckDown = ${(-DECK.nosing[0]).toFixed(3)} - vStagePosition.y;
vec3 deckBeamColor = diffuseColor.rgb * (1.0 + 0.3 * woodGrain(vec3(deckRun, vStagePosition.y, 0.0))) * (0.82 + 0.36 * woodNoise(vec2(deckRun * 0.7, 3.0)));
deckBeamColor *= mix(0.45, 1.0, smoothstep(0.0, 0.04, deckDown));
float deckFiber = woodOctave(vec2(deckRun * 45.0, vStagePosition.y * 3.0)) * 0.6 + woodOctave(vec2(deckRun * 110.0, vStagePosition.y * 7.0)) * 0.4;
vec3 deckPostColor = diffuseColor.rgb * (0.78 + 0.44 * deckFiber);
float deckFoot = 1.0 - smoothstep(${FLOOR} + 0.05, ${FLOOR} + 0.19, vStagePosition.y + 0.06 * (woodNoise(vec2(deckRun * 26.0, vStagePosition.y * 9.0)) - 0.5));
deckPostColor = mix(deckPostColor, ${glslVector(DECK_COLORS.sand)}, 0.75 * deckFoot);
vec3 deckShade = diffuseColor.rgb * (1.0 + 3.0 * (1.0 - smoothstep(${FLOOR}, ${FLOOR} + 0.22, vStagePosition.y)));
vec3 deckFrameColor = deckNose * deckWood * 0.8 + deckBeam * deckBeamColor + deckPost * deckPostColor + deckUnder * deckShade;

// The podium: its wood takes the color of the boards, and its panels keep their own tones. The
// conductor stand and the score keep their colors.
float deckPeak = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
float deckLow = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
float deckIsWood = step(0.65, (deckPeak - deckLow) / max(deckPeak, 1e-4));
vec3 deckStand = mix(${glslVector(DECK_COLORS.warm)}, ${glslVector(DECK_COLORS.silver)}, 0.25) * (deckPeak / 0.16) * (1.0 + 0.34 * woodGrain(vStagePosition));
deckStand = mix(diffuseColor.rgb, deckStand, deckIsWood);

diffuseColor.rgb = deckTop * deckBoards + deckFrame * deckFrameColor + deckPodium * deckStand;
`;

const DECK_ROUGHNESS_GLSL = /* glsl */ `
roughnessFactor = mix(${DECK.roughness.wood.toFixed(3)}, ${DECK.roughness.sand.toFixed(3)}, deckSand);
`;

// The frame takes the baked light of the island (`islandLightAt()` of `scene/island-mesh.ts`): the
// sun, the sky, and the bounce of the sand. Thus a post of the deck has the light of a post of the
// pier. The pool of the stage lights ends at the outline, so the stage lights gave the frame a dark
// and uneven light. The shade under the deck has its color with no light.
const DECK_EMISSIVE_GLSL = /* glsl */ `
vec3 deckLight = ${glslVector(SUN.light)} * max(0.0, dot(deckNormal, ${glslVector(SUN_DIRECTION)}))
  + ${glslVector(SUN.sky)} * (0.55 + 0.45 * deckNormal.y)
  + ${glslVector(SUN.bounce)} * (0.5 - 0.5 * deckNormal.y);
totalEmissiveRadiance += diffuseColor.rgb * mix(deckLight, vec3(1.0), deckUnder) * deckFrame;
`;

// The frame has its baked light, so it takes no light of the stage lights. The boards and the
// podium take an even light in place of the pool and the hot spot of the stage lights
// (`scene/light-pool.ts`), as in the sun.
const DECK_GLOSS_GLSL = /* glsl */ `
float deckLit = 1.0 - deckFrame;
float deckPool = lightPool * mix(1.0, lightPoolHot, 0.8);
float deckFar = 1.0 - exp(-dot(lightPoolD, lightPoolD));
reflectedLight.directDiffuse *= deckLit * ${DECK.sun.level.toFixed(3)} * (1.0 + ${DECK.sun.far.toFixed(3)} * deckFar) / deckPool;
reflectedLight.indirectDiffuse *= deckLit;
reflectedLight.indirectSpecular *= deckLit;
reflectedLight.directSpecular *= deckLit * ${DECK.gloss.toFixed(3)} * (1.0 - deckSand);
`;

/** The surface of the deck: the boards, the frame, and the podium. */
const DECK_SURFACE: StageSurface = {
  name: 'deck',
  roughness: DECK.roughness.wood,
  clearcoat: 0,
  clearcoatRoughness: 0,
  uniforms: () => ({}),
  declarations: DECK_GLSL,
  color: DECK_COLOR_GLSL,
  roughnessGlsl: DECK_ROUGHNESS_GLSL,
  emissive: DECK_EMISSIVE_GLSL,
  material: '',
  gloss: DECK_GLOSS_GLSL,
};

/** The style of the stage of the sunny island: the deck of bleached hardwood on posts. */
export const ISLAND_STAGE: StageStyle = { parts: DECK_PARTS, surface: DECK_SURFACE };
