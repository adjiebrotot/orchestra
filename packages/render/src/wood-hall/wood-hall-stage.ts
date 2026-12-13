import type { MeshBuilder, Rgb } from '@pawchestra/core/models/mesh.ts';
import { quad } from '@pawchestra/core/models/primitives.ts';
import { STAGE_COLORS } from '@pawchestra/core/models/props.ts';
import { STAGE_THICKNESS, plankHash } from '@pawchestra/core/models/stage.ts';
import type { StageParts } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { Vector3 } from 'three';
import { WALNUT_STAGE } from '../stage.ts';
import type { StageStyle, StageSurface } from '../stage.ts';
import type { FaceLook, WoodHallFaces } from './wood-hall-mesh.ts';
import { WOOD_ROOM, woodHallUnit } from './wood-hall-room.ts';

/**
 * The stage of the wood hall (design 4.5, wood hall): a floor with a half circle at the audience
 * side, and curved steps down to the floor of the hall along its edge.
 */
export const WOOD_STAGE = {
  /** The middle of the half circle behind the stage center, in stage sides. */
  centerZ: -0.1,
  /**
   * The radius of the half circle, in stage sides, and its margin in meters. The corners of the
   * stage outline are 0.72 stage sides from the middle of the circle.
   */
  radius: 0.72,
  margin: 0.4,
  /** The count of steps down to the floor, and the depth of a step in meters. */
  steps: 3,
  tread: 0.36,
  /** The plan scale of the back edge of the stage top: the front of the first tier. */
  back: 1.03,
  /** The width of one slat of the front face of the stage, and of the groove between two, in meters. */
  slat: 0.11,
  groove: 0.014,
  /**
   * The stage shader reads a face with the exact skirt color as a step face, which is lighter. A
   * slat tone closer than this to 1 moves to the edge of this gap, so no slat shows as a pale post.
   */
  skirtGap: 0.02,
  /** How far inside the bake of the props the front arc reads the bake, in meters. */
  bakeInset: 0.1,
  /**
   * The boards of the stage top, as on a real concert stage: narrow and long, in meters, with a
   * thin seam, and a small change of the tone from one board to the next.
   */
  boards: { width: 0.115, seam: 0.006, length: { min: 1.5, extra: 1.0 }, tone: 0.18 },
} as const;

const BOARD = WOOD_STAGE.boards;

/** In linear values. A board of the stage top with its own tone. */
function boardColor(row: number, index: number): Rgb {
  const tone = 1 + BOARD.tone * (2 * plankHash(row + 977, index + 31) - 1);
  const [r, g, b] = STAGE_COLORS.plank;
  return [r * tone, g * tone, b * tone];
}

/** The half circle at the front of the stage, in meters. */
export interface StageArc {
  readonly centerZ: number;
  readonly radius: number;
}

/** `stageSide` is in meters. */
export function woodStageArc(stageSide: number): StageArc {
  return {
    centerZ: WOOD_STAGE.centerZ * stageSide,
    radius: WOOD_STAGE.radius * stageSide + WOOD_STAGE.margin,
  };
}

/** Gives the half width of the stage at `z`, from the half circle and its straight sides. */
function arcHalfWidth(arc: StageArc, z: number): number {
  const ahead = z - arc.centerZ;
  return ahead <= 0 ? arc.radius : Math.sqrt(Math.max(0, arc.radius ** 2 - ahead ** 2));
}

/** Gives the half width of the stage top at `z`: the smaller of the arc and of the back edge. */
function topHalfWidth(arc: StageArc, unit: number, z: number): number {
  const scale = WOOD_STAGE.back;
  const behind = (WOOD_ROOM.centerZ * unit - z) / (scale * WOOD_ROOM.reach[0] * unit);
  const plan = scale * WOOD_ROOM.halfWidth * unit * Math.sqrt(Math.max(0, 1 - behind ** 2));
  return Math.min(arcHalfWidth(arc, z), plan);
}

/**
 * Gives the height of the stage top and of its side steps (design 4.5, dressing places), so the
 * dressing stands on the deck where it reaches past the square stage.
 *
 * @param stageSide The stage side, in meters.
 * @returns The height at a point of the plan, in meters: the stage top, a step, or the floor.
 */
export function woodStageGround(stageSide: number): (x: number, z: number) => number {
  const unit = woodHallUnit(stageSide);
  const arc = woodStageArc(stageSide);
  const back = stageBack(unit);
  const rise = STAGE_THICKNESS / WOOD_STAGE.steps;
  return (x, z) => {
    const side = Math.abs(x);
    if (z < back) {
      return -STAGE_THICKNESS;
    }
    if (side <= topHalfWidth(arc, unit, z)) {
      return 0;
    }
    // The straight sides have steps down to the floor. The front half circle has a flat face.
    const out = side - arc.radius;
    if (z < arc.centerZ && out >= 0 && out < (WOOD_STAGE.steps - 1) * WOOD_STAGE.tread) {
      return -(Math.floor(out / WOOD_STAGE.tread) + 1) * rise;
    }
    return -STAGE_THICKNESS;
  };
}

type Corner = readonly [x: number, z: number];

/** Cuts a convex polygon to the part with `a * x + b * z <= c`. */
function cutPolygon(polygon: readonly Corner[], a: number, b: number, c: number): Corner[] {
  const kept: Corner[] = [];
  for (const [i, from] of polygon.entries()) {
    const to = polygon[(i + 1) % polygon.length] ?? from;
    const inFrom = c - a * from[0] - b * from[1];
    const inTo = c - a * to[0] - b * to[1];
    if (inFrom >= 0) {
      kept.push(from);
    }
    if (inFrom >= 0 !== inTo >= 0) {
      const t = inFrom / (inFrom - inTo);
      kept.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    }
  }
  return kept;
}

/** The z of the back edge of the stage top, in meters. */
function stageBack(unit: number): number {
  return (WOOD_ROOM.centerZ - WOOD_STAGE.back * WOOD_ROOM.reach[0]) * unit;
}

/**
 * Adds the boards of the stage top (`WOOD_STAGE.boards`).
 */
function addBoards(builder: MeshBuilder, stageSide: number): void {
  const unit = woodHallUnit(stageSide);
  const arc = woodStageArc(stageSide);
  const back = stageBack(unit);
  const front = arc.centerZ + arc.radius;
  const half = BOARD.seam / 2;
  const rows = Math.ceil((front - back) / BOARD.width - 1e-9);
  for (let row = 0; row < rows; row++) {
    const z0 = back + row * BOARD.width;
    const z1 = Math.min(z0 + BOARD.width, front);
    const w0 = topHalfWidth(arc, unit, z0);
    const w1 = topHalfWidth(arc, unit, z1);
    const reach = Math.max(w0, w1);
    const slope = (w1 - w0) / (z1 - z0);
    // A piece of the row between two x, cut at the two edges of the stage top.
    const piece = (x0: number, x1: number, from: number, to: number, color: Rgb): void => {
      let polygon: Corner[] = [
        [x0, from],
        [x0, to],
        [x1, to],
        [x1, from],
      ];
      polygon = cutPolygon(polygon, 1, -slope, w0 - slope * z0);
      polygon = cutPolygon(polygon, -1, -slope, w0 - slope * z0);
      const [first] = polygon;
      if (!first) {
        return;
      }
      for (let i = 1; i + 1 < polygon.length; i++) {
        const p = polygon[i] ?? first;
        const q = polygon[i + 1] ?? first;
        builder.add([first[0], 0, first[1], p[0], 0, p[1], q[0], 0, q[1]], { color });
      }
    };

    const isLast = row === rows - 1;
    const plankZ0 = row === 0 ? z0 : z0 + half;
    const plankZ1 = isLast ? z1 : z1 - half;
    piece(-reach, reach, z0, plankZ0, STAGE_COLORS.seam);
    piece(-reach, reach, plankZ1, z1, STAGE_COLORS.seam);
    let x0 = -reach - plankHash(row, -1) * (BOARD.length.min + BOARD.length.extra);
    for (let index = 0; x0 < reach - 1e-9; index++) {
      const x1 = x0 + BOARD.length.min + BOARD.length.extra * plankHash(row, index);
      const plankLeft = x0 <= -reach ? -reach : x0 + half;
      const plankRight = x1 >= reach ? reach : x1 - half;
      if (plankRight > plankLeft) {
        piece(plankLeft, plankRight, plankZ0, plankZ1, boardColor(row, index));
      }
      if (x1 < reach) {
        piece(plankRight, x1 + half, plankZ0, plankZ1, STAGE_COLORS.seam);
      }
      x0 = x1;
    }
  }
}

/** The point of the edge, and its direction away from the stage. */
type EdgePoint = readonly [Corner, Corner];

function between(a: EdgePoint, b: EdgePoint, t: number): EdgePoint {
  const mix = (p: Corner, q: Corner): Corner => [
    p[0] + (q[0] - p[0]) * t,
    p[1] + (q[1] - p[1]) * t,
  ];
  return [mix(a[0], b[0]), mix(a[1], b[1])];
}

function tinted(color: Rgb, factor: number): Rgb {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

/** Gives the tone of the slat `index` of the segment `row` of the front face. */
function slatTone(row: number, index: number): number {
  const tone = 0.85 + 0.3 * plankHash(row, index);
  return Math.abs(tone - 1) < WOOD_STAGE.skirtGap ? 1 - WOOD_STAGE.skirtGap : tone;
}

/**
 * Adds the edge of the stage. The front half circle has a flat face of vertical slats. The straight
 * sides have steps down to the floor. The points of the edge are at the borders of the rows of the
 * boards, so the edge meets the boards with no crack.
 */
function addEdge(builder: MeshBuilder, stageSide: number): void {
  const unit = woodHallUnit(stageSide);
  const arc = woodStageArc(stageSide);
  const back = stageBack(unit);
  const front = arc.centerZ + arc.radius;
  const rows = Math.ceil((front - back) / BOARD.width - 1e-9);
  const rise = STAGE_THICKNESS / WOOD_STAGE.steps;

  // The edge on the +x side from the back to the front: each point, and its direction away from
  // the stage. The straight side needs only its two ends.
  const edge: EdgePoint[] = [
    [
      [arc.radius, back],
      [1, 0],
    ],
  ];
  for (let row = 0; row <= rows; row++) {
    const z = Math.min(back + row * BOARD.width, front);
    if (z > arc.centerZ - BOARD.width) {
      const x = arcHalfWidth(arc, z);
      const ahead = Math.max(0, z - arc.centerZ);
      edge.push([
        [x, z],
        [x / arc.radius, ahead / arc.radius],
      ]);
    }
  }

  for (const side of [-1, 1]) {
    const at = ([point, away]: EdgePoint, out: number, y: number): Vec3 => [
      side * (point[0] + away[0] * out),
      y,
      point[1] + away[1] * out,
    ];
    for (let k = 0; k + 1 < edge.length; k++) {
      // The corners go counterclockwise, seen from outside the stage.
      const [from, to] = side > 0 ? [edge[k + 1], edge[k]] : [edge[k], edge[k + 1]];
      if (!from || !to) {
        continue;
      }
      const isArc = (edge[k]?.[0][1] ?? 0) >= arc.centerZ - 1e-6;
      if (isArc) {
        const length = Math.hypot(to[0][0] - from[0][0], to[0][1] - from[0][1]);
        const count = Math.max(1, Math.round(length / (WOOD_STAGE.slat + WOOD_STAGE.groove)));
        const gap = WOOD_STAGE.groove / length;
        for (let i = 0; i < count; i++) {
          const t0 = i / count;
          const t1 = (i + 1) / count;
          const a = between(from, to, t0);
          const b = between(from, to, t1 - gap);
          const wood = tinted(STAGE_COLORS.skirt, slatTone(k, i));
          builder.add(
            quad(at(a, 0, -STAGE_THICKNESS), at(b, 0, -STAGE_THICKNESS), at(b, 0, 0), at(a, 0, 0)),
            {
              color: wood,
            },
          );
          builder.add(
            quad(
              at(b, 0, -STAGE_THICKNESS),
              at(between(from, to, t1), 0, -STAGE_THICKNESS),
              at(between(from, to, t1), 0, 0),
              at(b, 0, 0),
            ),
            { color: STAGE_COLORS.groove },
          );
        }
        continue;
      }
      for (let step = 0; step < WOOD_STAGE.steps; step++) {
        const out = step * WOOD_STAGE.tread;
        const top = -step * rise;
        const low = top - rise;
        builder.add(
          quad(at(from, out, low), at(to, out, low), at(to, out, top), at(from, out, top)),
          {
            color: STAGE_COLORS.skirt,
          },
        );
        if (step + 1 < WOOD_STAGE.steps) {
          const next = out + WOOD_STAGE.tread;
          builder.add(
            quad(at(from, out, low), at(from, next, low), at(to, next, low), at(to, out, low)),
            { color: STAGE_COLORS.skirt },
          );
        }
      }
    }

    // The end of the steps, where the front face starts.
    const joint = edge.find((point) => point[0][1] >= arc.centerZ - 1e-6);
    if (joint) {
      for (let step = 0; step < WOOD_STAGE.steps; step++) {
        const near = step * WOOD_STAGE.tread;
        const far = near + WOOD_STAGE.tread;
        const top = -step * rise;
        const corners: Vec3[] = [
          at(joint, near, -STAGE_THICKNESS),
          at(joint, far, -STAGE_THICKNESS),
          at(joint, far, top),
          at(joint, near, top),
        ];
        const [a, b, c, d] = side > 0 ? corners : [corners[1], corners[0], corners[3], corners[2]];
        if (a && b && c && d) {
          builder.add(quad(a, b, c, d), { color: STAGE_COLORS.skirt });
        }
      }
    }
  }
}

function woodStageParts(stageSide: number): StageParts {
  return {
    addTop: (builder) => {
      addBoards(builder, stageSide);
    },
    addEdge: (builder) => {
      addEdge(builder, stageSide);
    },
  };
}

/**
 * The bake of the props covers the square outline of a normal stage, with no data in its cut
 * corners. The front arc leaves that square, so each point of it reads the nearest texel inside.
 */
const BAKE_REACH_GLSL = /* glsl */ `
{
  vec2 bakeAt = clamp(vStagePosition.xz, vec2(-uHalfSide), vec2(uHalfSide));
  float bakeOver = max(0.0, abs(bakeAt.x) + abs(bakeAt.y) - (2.0 * uHalfSide - uCornerCut - ${WOOD_STAGE.bakeInset.toFixed(4)})) * 0.5;
  bakeAt -= sign(bakeAt) * bakeOver;
  stageBake = stageBakeAt(vec3(bakeAt.x, vStagePosition.y, bakeAt.y), normalize(vStageNormal));
}
`;

/**
 * A warm fill on the boards of the stage that grows toward the edge of the half circle, so the
 * outer boards stay honey wood and the seams between them stay soft. `from` and `to` are the
 * distances from the middle of the half circle, as a part of its radius. `color` is in linear
 * values. `keep` is the part of the fill that follows the tone of each board. `pale` is the part of
 * the color of a top board that goes to gray, so the boards read as natural maple.
 */
export const WOOD_STAGE_FILL = {
  from: 0.3,
  to: 1,
  color: [0.28, 0.2, 0.12],
  keep: 0.5,
  pale: 0.5,
} as const;

/**
 * The finish of the stage boards: a satin lacquer, as on a real concert stage. The roughness is
 * for the wood below the lacquer, and the lacquer has its own broad gloss. `grain` is the largest
 * change of the board color by the fine grain, as a factor. Each octave of that grain fades to its
 * mean when its cells are smaller than a few pixels, so a far floor shows a calm tone and no
 * shimmer. The gloss and the roughness change only a little from one board to the next. `sheen` is
 * the light of the lit walls in the floor, in linear values, and it grows at a low view angle.
 */
export const WOOD_STAGE_FINISH = {
  roughness: 0.45,
  clearcoat: 0.3,
  clearcoatRoughness: 0.3,
  specular: 0.35,
  grain: 0.1,
  coarseGrain: 0.07,
  plankRoughness: 0.06,
  plankGloss: 0.2,
  seamGloss: 0.5,
  sheen: [0.8, 0.62, 0.4],
} as const;

const FILL_GLSL = /* glsl */ `
float woodRim = smoothstep(uWoodFill.x, uWoodFill.y, length(vec2(vStagePosition.x, vStagePosition.z - uWoodArc.x)) / uWoodArc.y);
float woodTone = mix(1.0, clamp(dot(diffuseColor.rgb, vec3(0.3333)) / 0.4, 0.4, 1.6), uWoodFill.z);
totalEmissiveRadiance += onPlank * woodRim * woodTone * uWoodFillColor;
vec3 woodToEye = normalize(cameraPosition - vStagePosition);
totalEmissiveRadiance += onPlank * pow(1.0 - clamp(woodToEye.y, 0.0, 1.0), 3.0) * uWoodSheen;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), onPlank * uWoodPale);
`;

const WOOD_SURFACE: StageSurface = {
  ...WALNUT_STAGE.surface,
  name: 'wood-hall',
  uniforms: (stageSide) => {
    const arc = woodStageArc(stageSide);
    return {
      ...WALNUT_STAGE.surface.uniforms(stageSide),
      uWoodArc: { value: new Vector3(arc.centerZ, arc.radius, 0) },
      uWoodFill: {
        value: new Vector3(WOOD_STAGE_FILL.from, WOOD_STAGE_FILL.to, WOOD_STAGE_FILL.keep),
      },
      uWoodFillColor: { value: new Vector3(...WOOD_STAGE_FILL.color) },
      uWoodPale: { value: WOOD_STAGE_FILL.pale },
      uWoodSheen: { value: new Vector3(...WOOD_STAGE_FINISH.sheen) },
      uBoardGrain: { value: WOOD_STAGE_FINISH.grain },
      uGrain: { value: WOOD_STAGE_FINISH.coarseGrain },
      uSpecular: { value: WOOD_STAGE_FINISH.specular },
      uPlank: {
        value: new Vector3(
          WOOD_STAGE_FINISH.plankRoughness,
          WOOD_STAGE_FINISH.plankGloss,
          WOOD_STAGE_FINISH.seamGloss,
        ),
      },
    };
  },
  declarations: `${WALNUT_STAGE.surface.declarations}
uniform vec3 uWoodArc;
uniform vec3 uWoodFill;
uniform vec3 uWoodFillColor;
uniform float uWoodPale;
uniform vec3 uWoodSheen;
uniform float uBoardGrain;
// One octave of the grain. It is the same as woodOctave(), but it skips the noise when the octave
// is faded out, which is most of the floor, so the grain costs little.
float boardOctave(vec2 q) {
  vec2 w = fwidth(q);
  float fade = smoothstep(0.12, 0.3, max(w.x, w.y));
  return fade >= 1.0 ? 0.5 : mix(woodNoise(q), 0.5, fade);
}
// The fine grain of a board, from -1 to 1: long lines along the board, a finer noise on them, and a
// soft figure. Each board has its own offset.
float boardGrain(vec3 p, float plank) {
  vec2 o = vec2(plank * 53.0, plank * 17.0);
  float lines = boardOctave(vec2(p.x * 0.9 + o.x, p.z * 140.0 + o.y));
  float fine = boardOctave(vec2(p.x * 2.2 + o.x, p.z * 380.0 + o.y));
  float figure = boardOctave(vec2(p.x * 0.5 + o.y, p.z * 11.0 + o.x));
  return clamp((lines - 0.5) * 1.1 + (fine - 0.5) * 0.6 + (figure - 0.5) * 1.6, -1.0, 1.0);
}`,
  roughness: WOOD_STAGE_FINISH.roughness,
  clearcoat: WOOD_STAGE_FINISH.clearcoat,
  clearcoatRoughness: WOOD_STAGE_FINISH.clearcoatRoughness,
  color:
    BAKE_REACH_GLSL +
    WALNUT_STAGE.surface.color +
    'diffuseColor.rgb *= (1.0 + uBoardGrain * boardGrain(vStagePosition, stagePlank)) * (1.0 - 0.55 * stageSeam);\n',
  emissive: WALNUT_STAGE.surface.emissive + FILL_GLSL,
};

/** Gives the style of the stage of the wood hall (design 4.5, wood hall; `stageSide` in meters). */
export function woodHallStage(stageSide: number): StageStyle {
  return { parts: woodStageParts(stageSide), surface: WOOD_SURFACE };
}

const DEGREE = Math.PI / 180;

/** The strip of light under the lip of the stage, in meters. */
export const WOOD_STAGE_LIP = {
  /** The height of one band of the glow, and how far its top is below the stage top. */
  height: 0.025,
  drop: 0.03,
  /** The brightness of each band from the top down, as a part of a full lamp. The glow falls off. */
  shares: [0.2, 0.12, 0.075, 0.05, 0.035],
  /** How far the strip stands out of the front face, so that the face does not hide it. */
  out: 0.02,
  /** The angle between two points of the arc, in degrees. */
  step: 3,
} as const;

/**
 * Adds a lamp strip along the front face of the half circle of the stage. `stageSide` is in
 * meters.
 */
export function addStageLip(faces: WoodHallFaces, stageSide: number, look: FaceLook): void {
  const lip = WOOD_STAGE_LIP;
  const arc = woodStageArc(stageSide);
  const radius = arc.radius + lip.out;
  const count = Math.round(180 / lip.step);
  const at = (k: number, y: number): Vec3 => {
    const angle = (-90 + (180 * k) / count) * DEGREE;
    return [radius * Math.sin(angle), y, arc.centerZ + radius * Math.cos(angle)];
  };
  for (const [band, share] of lip.shares.entries()) {
    const top = -lip.drop - band * lip.height;
    const low = top - lip.height;
    for (let k = 0; k < count; k++) {
      const middle = (-90 + (180 * (k + 0.5)) / count) * DEGREE;
      faces.addQuad([at(k, low), at(k + 1, low), at(k + 1, top), at(k, top)], { ...look, share }, [
        Math.sin(middle),
        0,
        Math.cos(middle),
      ]);
    }
  }
}
