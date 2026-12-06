import { Vector4 } from 'three';
import type { Texture } from 'three';

import type { MeshBuilder, Rgb } from '@pawchestra/core/models/mesh.ts';
import { quad } from '@pawchestra/core/models/primitives.ts';
import { STAGE_THICKNESS, addBand, addCap, stageOutline } from '@pawchestra/core/models/stage.ts';
import type { FloorPoint, StageParts } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mix } from './christmas-town-mesh.ts';
import { BUILDING_COLORS, ISLAND_BUILDINGS } from './island-buildings.ts';
import { SUN, SUN_DIRECTION } from './island-mesh.ts';
import { NOISE_GLSL, SHADOW_GLSL, SUN_GLSL } from './island-shaders.ts';
import { ISLAND_WOOD_GLSL } from './island-wood.ts';
import { BOARD_GLSL, WOOD_GRAIN_GLSL, glslVector } from './stage.ts';
import type { StageStyle, StageSurface } from './stage.ts';

/**
 * The stage of the sunny island (design 4.5, venues): a deck on posts in the sand, of the
 * weathered brown wood of the pier. The top is wide boards with no finish: dry and rough, with
 * no gloss.
 * The edge is the ends of the boards over a skirt of two boards that goes down to the sand, with
 * posts that go into the sand. The podium takes the color of the boards. The values are in meters.
 */
export const DECK = {
  /**
   * The width of a board of the top, as a plank of the pier. The boards run from the left to the
   * right.
   */
  board: ISLAND_BUILDINGS.pier.plank,
  /** The distance from one joist under the boards to the next. Each joist has a row of nails. */
  joist: 0.6,
  /** The length of the shortest board, in joists, and the number of joists that a board can add. */
  length: [4, 3],
  /** The half width of the gap between two boards. */
  gap: 0.009,
  /** The thickness of the boards at the edge, and how far they stand out of the fascia beam. */
  nosing: [0.035, 0.03],
  /**
   * The height of the fascia below the boards: a skirt of two boards that goes down to the sand,
   * as in `island-target.webp`.
   */
  fascia: 0.33,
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
  steps: { width: 1.9, depth: 0.3, count: 2 },
  /**
   * The distance from the edge at which the layer of blown sand ends, and that of the sand in the
   * gaps.
   */
  sand: [0.2, 0.7],
  /**
   * The share of the color of the sand in a gap of the outer boards. The sand lies deep in the
   * gap, in the shade. With the full color, the pale lines looked as glints on the edges of the
   * boards.
   */
  gapSand: 0.45,
  /**
   * The part of the light that the front edge of a board adds: the edge is worn round, and it
   * looks at the sun.
   */
  arris: 0.16,
  /** The factor of the color of the end of a board: the end grain is darker than the top. */
  endGrain: 0.62,
  /** The factor of the color of the wood of the frame at the sand, where it is damp. */
  damp: 0.7,
  /**
   * The finish of the conductor stand and the score: their roughness, and the factor of the direct
   * gloss of the lights on them. The wood of the deck has no gloss, as the wood of the pier.
   */
  stand: { roughness: 0.93, gloss: 0.16 },
} as const;

/**
 * The colors of the deck, in linear values. The wood takes the colors of the pier
 * (`BUILDING_COLORS` of `scene/island-buildings.ts`), so that the deck and the pier are one wood.
 */
const DECK_COLORS = {
  /**
   * The mean color of a board: the middle of the two colors of a plank of the pier. The surface
   * gives each board its own tone between the two.
   */
  board: mix(BUILDING_COLORS.plank, BUILDING_COLORS.plankLight, 0.5),
  /** The sand that the wind leaves on the boards and at the feet of the posts. */
  sand: [0.5, 0.4, 0.235],
  /**
   * The ends of the boards at the edge. The surface knows them by this color, and it gives each
   * end the tone of its board.
   */
  nosing: mix(BUILDING_COLORS.plank, BUILDING_COLORS.plankLight, 0.25),
  /**
   * The fascia beam: between the wood of a post and of a dark plank of the pier. The surface knows
   * it by this color.
   */
  fascia: mix(BUILDING_COLORS.post, BUILDING_COLORS.plank, 0.5),
  /** A post: the wood of the posts of the pier. The surface knows it by this color. */
  post: BUILDING_COLORS.post,
  /** The shade under the deck. The surface knows it by this color. */
  under: [0.011, 0.01, 0.01],
} as const satisfies Record<string, Rgb>;

/** The uniforms of the shadow map of the island in the surface of the deck. */
interface DeckShadowUniforms {
  /** The shadow map of the island (`bakeShadowMap()` of `scene/island-shadow.ts`). */
  readonly uShadow: { value: Texture | null };
  /** The least x and z of the map, one divided by its side, and the height of its plane. */
  readonly uShadowFrame: { value: Vector4 };
  /** The effect time of the island, in seconds, for the sway of the shadows of the leaves. */
  readonly uIslandTime: { value: number };
}

/**
 * The uniforms of the shadow map of the island in the surface of the deck. The build of the island
 * sets the map (`createSunnyIslandSteps()` of `scene/island.ts`), and each frame sets the time. Thus
 * the shadows of the fronds of the palms fall on the deck as on the sand.
 */
export const DECK_SHADOW: DeckShadowUniforms = {
  uShadow: { value: null },
  uShadowFrame: { value: new Vector4() },
  uIslandTime: { value: 0 },
};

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
 * Gives how deep a post stands in the fascia beam. A post of a corner stands deeper, because the
 * two beams of the corner go back from its inner face.
 *
 * @param spot The place of the post.
 * @returns The depth, in meters.
 */
function postSink(spot: PostSpot): number {
  return spot.corner ? 0.035 : 0.012;
}

/**
 * Gives the places of the lanterns of the deck (`addLantern()` of `scene/island-buildings.ts`):
 * the middle of the head of each corner post.
 *
 * @param side The stage side `S`, in meters.
 * @returns The places.
 */
export function deckLanternSpots(side: number): Vec3[] {
  const { side: width, head } = DECK.post;
  return deckPosts(side)
    .filter((spot) => spot.corner)
    .map((spot): Vec3 => {
      const reach = width / 2 - postSink(spot);
      return [spot.at[0] + spot.out[0] * reach, head, spot.at[1] + spot.out[1] * reach];
    });
}

/**
 * Adds one post of the deck: a square post from below the sand to its head above the top, with a
 * cap of four faces. The inner face of the post is in the fascia beam ({@link postSink}).
 *
 * @param builder The builder.
 * @param spot The place of the post.
 */
function addPost(builder: MeshBuilder, spot: PostSpot): void {
  const { side, head, cap, foot } = DECK.post;
  const sink = postSink(spot);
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
  addCap(builder, stageOutline(side, -DECK.nosing[1]), 0, true, DECK_COLORS.board);
}

/**
 * Adds the edge of the deck: the ends of the boards, which stand out of the fascia beam, the
 * beam, the posts, and the dark wall and the dark underside behind the beam. The beam is a skirt
 * that ends a little above the floor, and the drift of the sand hides the space below it.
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

// The functions of the surface of the deck. The wood of the island gives the weathered wood of a
// board and of a post, and the nails, as on the pier.
const DECK_GLSL = /* glsl */ `
uniform float uIslandTime;
${SUN_GLSL}
${NOISE_GLSL}
${SHADOW_GLSL}
${ISLAND_WOOD_GLSL}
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
const PLANK = glslVector(BUILDING_COLORS.plank);
const PLANK_LIGHT = glslVector(BUILDING_COLORS.plankLight);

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
// The place on an upright face: along the face on the ground, and up.
vec2 deckOut = vec2(-deckNormal.z, deckNormal.x);
vec2 deckFace = vec2(dot(vStagePosition.xz, deckOut / max(length(deckOut), 1e-3)), vStagePosition.y);
// The two boards of the fascia: the distance down from the boards of the top, and from the joint.
float deckDown = ${(-DECK.nosing[0]).toFixed(3)} - vStagePosition.y;
float deckJoint = deckDown - ${(DECK.fascia / 2).toFixed(3)};
// The wood of the podium: each face with a strong color. Its top is boards of the width of a
// board of the deck, and the grain of a side runs along the side.
float deckPeak = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
float deckLow = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
float deckIsWood = step(0.65, (deckPeak - deckLow) / max(deckPeak, 1e-4));
float deckLevel = step(0.5, deckNormal.y);
float deckStep = vStagePosition.z / ${BOARD};
// The weathered wood of the island, with one call for all parts: the surface sets the base
// color, the place on the grain, the distance from the edge of the board, and the number of the
// board for the part of the pixel. Each board of the top is a plank of the pier (addPier() of
// scene/island-buildings.ts), with its own tone between the two colors of a plank. The fascia
// and a post keep their colors. The grain of a post runs along its height.
float deckTone = boardHash(deckBoard);
vec3 deckBase = mix(mix(${PLANK}, ${PLANK_LIGHT}, deckTone), diffuseColor.rgb, deckBeam + deckPost);
deckBase = mix(deckBase, ${glslVector(DECK_COLORS.board)} * (deckPeak / 0.16), deckPodium);
vec2 deckGrain = mix(mix(deckPlace, deckFace, deckBeam), deckFace.yx, deckPost);
deckGrain = mix(deckGrain, mix(deckFace, vStagePosition.xz, deckLevel), deckPodium);
float deckWorn = mix(mix(min(deckSide, deckEnd), min(abs(deckJoint), deckDown), deckBeam), 1.0, deckPost);
deckWorn = mix(deckWorn, mix(1.0, (0.5 - abs(fract(deckStep) - 0.5)) * ${BOARD}, deckLevel), deckPodium);
float deckNumber = mix(mix(boardHash(deckBoard + 17.0), 0.2 + 0.4 * step(0.0, deckJoint), deckBeam), 0.37, deckPost);
deckNumber = mix(deckNumber, mix(0.83, boardHash(vec2(floor(deckStep), 5.0)), deckLevel), deckPodium);
vec3 deckTimber = weatheredWood(deckBase, deckGrain, deckWorn, deckNumber);
vec3 deckWood = deckTimber;
// The edges of a board are worn round. The front edge looks at the sun, so it is a little lighter
// behind the gap.
float deckFront = (1.0 - deckAcross) * ${BOARD};
deckWood *= 1.0 + ${DECK.arris.toFixed(2)} * deckFine * smoothstep(0.007, 0.011, deckFront) * (1.0 - smoothstep(0.012, 0.024, deckFront));
// Two nails at each joist. At the end of a board, the nails are a little in from the end.
float deckJoist = abs(fract(deckPlace.x / ${JOIST} + 0.5) - 0.5) * ${JOIST};
float deckNailAlong = mix(deckJoist, abs(deckEnd - 0.03), step(deckEnd, ${(DECK.joist / 2).toFixed(3)}));
deckWood = woodNail(deckWood, vec2(deckNailAlong, (abs(deckAcross - 0.5) - 0.3) * ${BOARD}));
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
float deckSand = 0.6 * smoothstep(0.3, 0.7, deckLayer + (deckClumps - 0.5) * 1.2 * (1.0 - deckLayer));
float deckOuter = 1.0 - smoothstep(0.2, ${DECK.sand[1].toFixed(2)}, deckEdge);
deckSand = max(deckSand, ${DECK.gapSand.toFixed(2)} * boardLine(deckSide, 0.006) * deckOuter * smoothstep(0.35, 0.6, deckDrift)) * deckTop;
vec3 deckBoards = mix(deckWood, ${glslVector(DECK_COLORS.sand)} * (0.86 + 0.28 * deckGrains), deckSand);

// The frame. The fascia is two boards of weathered wood with the grain along their length, a dark
// joint between them, and the shade of the boards of the top at its top. A post is weathered wood
// with sand on its foot. Near the sand, the wood is damp and
// darker. The shade under the deck is a little lighter near the sand. The ends of the boards at
// the edge show their end grain, which is darker than their top.
float deckRun = deckFace.x;
float deckDamp = mix(${DECK.damp.toFixed(2)}, 1.0, smoothstep(${FLOOR}, ${FLOOR} + 0.3, vStagePosition.y));
vec3 deckBeamColor = deckTimber * mix(0.45, 1.0, smoothstep(0.0, 0.04, deckDown)) * deckDamp;
deckBeamColor *= 1.0 - 0.7 * boardLine(deckJoint, 0.006);
vec3 deckPostColor = deckTimber * deckDamp;
float deckFoot = 1.0 - smoothstep(${FLOOR} + 0.05, ${FLOOR} + 0.19, vStagePosition.y + 0.06 * (woodNoise(vec2(deckRun * 26.0, vStagePosition.y * 9.0)) - 0.5));
deckPostColor = mix(deckPostColor, ${glslVector(DECK_COLORS.sand)}, 0.75 * deckFoot);
vec3 deckShade = diffuseColor.rgb * (1.0 + 3.0 * (1.0 - smoothstep(${FLOOR}, ${FLOOR} + 0.22, vStagePosition.y)));
vec3 deckFrameColor = deckNose * deckWood * ${DECK.endGrain.toFixed(2)} + deckBeam * deckBeamColor + deckPost * deckPostColor + deckUnder * deckShade;

// The podium: its wood is the weathered wood of the boards, and its panels keep their own tones.
// The conductor stand and the score keep their colors.
vec3 deckStand = mix(diffuseColor.rgb, deckTimber, deckIsWood);

diffuseColor.rgb = deckTop * deckBoards + deckFrame * deckFrameColor + deckPodium * deckStand;
`;

// All of the deck takes the light of the island (`islandLightAt()` of `scene/island-mesh.ts`) in
// place of the stage lights and the rim lights: the sun, the sky, and the bounce of the sand. Thus
// a board has the light of a plank of the pier, and a post the light of a post of the pier. The
// pool of the stage lights ends at the outline, so the stage lights gave the deck a dark and uneven
// light. On the boards and the podium, the share of the key light is the share of the sun: the
// shadows of the players and the props. The shadow map of the island adds the shadows of the
// leaves and of the tall parts. It leaves out the shadows of the low parts, because the deck is one
// of them. The bake of the props gives their part of the open sky.
// The shade under the deck has its color with no light. The wood has no gloss, as the wood of the
// pier. Only the conductor stand and the score keep a gloss of the stage lights.
const DECK_LIGHT_GLSL = /* glsl */ `
float deckOpen = 1.0 - deckFrame;
vec4 deckShadows = shadowsAt(vStagePosition, uIslandTime);
float deckLeaves = (1.0 - 0.9 * deckShadows.y) * (1.0 - deckShadows.z);
float deckSun = ${SUN.shade.toFixed(3)} + ${(1 - SUN.shade).toFixed(3)} * mix(1.0, stageKeyShare, deckOpen) * deckLeaves;
vec3 deckLight = ${glslVector(SUN.light)} * max(0.0, dot(deckNormal, ${glslVector(SUN_DIRECTION)})) * deckSun
  + ${glslVector(SUN.sky)} * (0.55 + 0.45 * deckNormal.y) * mix(1.0, stageBake.g, deckOpen)
  + ${glslVector(SUN.bounce)} * (0.5 - 0.5 * deckNormal.y);
reflectedLight.directDiffuse = diffuseColor.rgb * mix(deckLight, vec3(1.0), deckUnder);
reflectedLight.indirectDiffuse = vec3(0.0);
float deckGloss = deckPodium * (1.0 - deckIsWood);
reflectedLight.indirectSpecular *= deckGloss;
reflectedLight.directSpecular *= deckGloss * ${DECK.stand.gloss.toFixed(3)};
`;

/** The surface of the deck: the boards, the frame, and the podium. */
const DECK_SURFACE: StageSurface = {
  name: 'deck',
  roughness: DECK.stand.roughness,
  clearcoat: 0,
  clearcoatRoughness: 0,
  uniforms: () => ({ ...DECK_SHADOW }),
  declarations: DECK_GLSL,
  color: DECK_COLOR_GLSL,
  roughnessGlsl: '',
  emissive: '',
  material: '',
  gloss: DECK_LIGHT_GLSL,
};

/** The style of the stage of the sunny island: the deck on posts, of the wood of the pier. */
export const ISLAND_STAGE: StageStyle = { parts: DECK_PARTS, surface: DECK_SURFACE };
