import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';

import { clamp01, smoothstep } from '../math.ts';
import { srgb } from '../models/mesh.ts';
import type { Rgb } from '../models/mesh.ts';
import { plankHash, stageOutline, STAGE_THICKNESS } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import {
  createIslandOcean,
  createIslandSky,
  createSeabirds,
  ISLAND_WATER_Y,
  islandBedHeight,
  islandShoreRadius,
  islandUnit,
  setIslandOceanTier,
  SUN_DIRECTION,
} from './island-water.ts';
import type { QualityTier } from './quality.ts';

/** Layout constants of the small sea island surrounding the orchestra stage (design 4.5). */
export const ISLAND = {
  /** The cutaway start radius for tall trees and lighthouse, in hall units. */
  cutawayRadius: 1.12,
  /** The half-angle of the tall-prop cutaway toward the camera, in radians. */
  cutawayAngle: (48 * Math.PI) / 180,
} as const;

/** The coastal golden-hour palette and emissive light colors of the small island (design 4.5). */
export const ISLAND_COLORS = {
  /** Sunlit emerald-sage coastal meadow grass crowning the island terrace. */
  grassLight: '#5a8e4c',
  /** Rich deeper coastal meadow grass in low undulations. */
  grassDeep: '#3a6639',
  /** Warm dry sunlit dune grass tint near the beach transition. */
  grassWarm: '#7a8f49',
  /** Warm cream-gold dry coastal beach sand. */
  sandDry: '#ddc08d',
  /** Darker glistening wet sand right along the tide line. */
  sandWet: '#94744e',
  /** Warm sunlit coastal limestone and granite rock faces. */
  rockLight: '#9d9483',
  /** Shaded slate-warm coastal granite rock. */
  rockDark: '#626368',
  /** Crisp whitewashed stone for the lighthouse tower and keeper's cottage. */
  whitewash: '#e5ddd0',
  /** Classic maritime terracotta red stripe and roof tiles on the lighthouse. */
  lighthouseRed: '#a8362a',
  /** Deep maritime navy-slate accents for lighthouse gallery, lantern roof, and boat trim. */
  navySlate: '#23354a',
  /** Oxidized sea-green copper cupola on the lighthouse lantern. */
  copper: '#2c5c59',
  /** Weathered sunlit driftwood timber for the jetty planks and stage mooring posts. */
  timber: '#8a6c4e',
  /** Darker wet piling timber near the waterline. */
  timberDark: '#473628',
  /** Warm hemp mooring rope draped between stage posts. */
  rope: '#b89b6e',
  /** Warm cinnamon-brown bark of the wind-swept coastal maritime pines. */
  pineBark: '#5c3c28',
  /** Rich deep maritime pine needle foliage. */
  pineDeep: '#244e34',
  /** Sun-kissed olive-emerald coastal pine needle crowns. */
  pineSun: '#457644',
  /** Cream painted rowboat hull and crisp sailboat sails. */
  sailCream: '#efe8d8',
  /** Sunny coastal wildflower blossoms (white daisy, golden buttercup, coral thrift). */
  flowerWhite: '#f0ead8',
  /** Warm golden wildflower accent. */
  flowerGold: '#e5b242',
  /** Soft coastal coral-pink wildflower accent. */
  flowerCoral: '#d97368',
  /** Warm HDR lighthouse beacon lantern glow, in linear RGB above 1 for bloom. */
  beacon: [11.5, 7.6, 2.8] as const satisfies Rgb,
  /** Warm HDR brass pier and stage-edge lantern glow, in linear RGB. */
  lantern: [9.2, 5.4, 1.85] as const satisfies Rgb,
  /** Cozy HDR cottage window glow beside the lighthouse, in linear RGB. */
  cottageWindow: [6.8, 3.8, 1.3] as const satisfies Rgb,
} as const;

/** A single local warm lantern source baked softly onto nearby island stonework and timber. */
interface IslandWarmSource {
  /** World light position, in meters. */
  readonly position: Vec3;
  /** Effective falloff radius, in meters. */
  readonly radius: number;
  /** Linear RGB bounce color. */
  readonly color: Rgb;
}

/** One soft additive light glow halo in the island scene (lighthouse beacon, pier & stage lamps). */
interface IslandGlow {
  /** World glow center, in meters. */
  readonly center: Vec3;
  /** Cutaway floor anchor `(x, z)`, or `null` for stage-edge and pier lanterns that never cut. */
  readonly anchor: readonly [number, number] | null;
  /** Soft halo radius, in meters. */
  readonly radius: number;
  /** Linear additive RGB halo color. */
  readonly color: Rgb;
  /** Gentle flicker or breathing speed, or 0 for steady glow. */
  readonly pulse: number;
}

/** An unlit triangle stored before the golden-hour coastal lighting pass runs. */
interface RawIslandTri {
  /** Three world corners, counterclockwise from the visible side. */
  readonly corners: readonly [Vec3, Vec3, Vec3];
  /** Unit face normal. */
  readonly normal: Vec3;
  /** Linear base albedo per corner. */
  readonly colors: readonly [Rgb, Rgb, Rgb];
  /** Cutaway floor anchor `(x, z)`. */
  readonly anchor: readonly [number, number];
  /** Optional vertical gradient or wetness hint (0 = matte land, 1 = glossy wet rock/sand). */
  readonly wet: number;
}

/** Packed vertex buffers of one island mesh group. */
interface IslandMesh {
  /** World positions `(x, y, z)`. */
  readonly positions: Float32Array;
  /** Baked linear vertex colors `(r, g, b)`. */
  readonly colors: Float32Array;
  /** Cutaway anchors `(x, z)`. */
  readonly anchors: Float32Array;
}

/** Packed floating bobbing geometry (rowboat and sailboats) animated gently by ocean swells. */
interface FloatingMesh {
  /** World positions `(x, y, z)`. */
  readonly positions: Float32Array;
  /** Baked linear vertex colors `(r, g, b)`. */
  readonly colors: Float32Array;
  /** Pivot center `(x, y, z)` and wave phase for each vertex so rigid boats rock cleanly. */
  readonly pivots: Float32Array;
}

/** Complete built island data prior to Three.js mesh wrapping. */
interface IslandData {
  /** Solid 360-degree terrain, beaches, boulders, jetty, stage trim, and distant islets. */
  readonly terrain: IslandMesh;
  /** Tall landmarks (lighthouse and coastal pines) with clean camera cutaway when orbited behind. */
  readonly landmarks: IslandMesh;
  /** Self-lit HDR emissive lanterns on the lighthouse (cutaway). */
  readonly landmarkLights: IslandMesh;
  /** Self-lit HDR emissive lanterns on the jetty and stage rim (always solid). */
  readonly solidLights: IslandMesh;
  /** Bobbing painted wooden rowboat and distant sunlit sailboats. */
  readonly floating: FloatingMesh;
  /** Soft additive glows on the lighthouse (cutaway). */
  readonly landmarkGlows: readonly IslandGlow[];
  /** Soft additive glows on the jetty and stage rim (always solid). */
  readonly solidGlows: readonly IslandGlow[];
  /** Shoreline boulders and jetty pilings `(x, z, radius)` passed to the water foam shader. */
  readonly reefs: readonly Vec3[];
}

/** Local rigid 2D frame on the island surface for clean prop placement. */
interface LocalFrame {
  /** World origin `(x, y, z)`. */
  readonly origin: Vec3;
  /** Cosine of yaw angle around +Y. */
  readonly cos: number;
  /** Sine of yaw angle around +Y. */
  readonly sin: number;
  /** Floor cutaway anchor `(x, z)`. */
  readonly anchor: readonly [number, number];
}

/** Creates a local rigid frame at `origin` rotated by `yaw` around +Y. */
function makeFrame(origin: Vec3, yaw: number, anchor: readonly [number, number]): LocalFrame {
  return { origin, cos: Math.cos(yaw), sin: Math.sin(yaw), anchor };
}

/** Transforms a local point into world space. */
function toWorld(f: LocalFrame, x: number, y: number, z: number): Vec3 {
  return [
    f.origin[0] + x * f.cos + z * f.sin,
    f.origin[1] + y,
    f.origin[2] - x * f.sin + z * f.cos,
  ];
}

/** Computes the unit outward normal of a counterclockwise triangle. */
function triNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

/** Linearly mixes two linear RGB colors. */
function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Accumulates faceted triangles, lights, floating boats, and reef foam spots for the island. */
class IslandBuilder {
  readonly terrain: RawIslandTri[] = [];
  readonly landmarks: RawIslandTri[] = [];
  readonly landmarkLights: RawIslandTri[] = [];
  readonly solidLights: RawIslandTri[] = [];
  readonly floatingTris: {
    readonly tri: RawIslandTri;
    readonly pivot: readonly [number, number, number, number];
  }[] = [];
  readonly warmSources: IslandWarmSource[] = [];
  readonly landmarkGlows: IslandGlow[] = [];
  readonly solidGlows: IslandGlow[] = [];
  readonly reefs: Vec3[] = [];

  /** Appends one solid-color triangle. */
  addTri(
    list: RawIslandTri[],
    corners: readonly [Vec3, Vec3, Vec3],
    color: Rgb,
    anchor: readonly [number, number],
    wet = 0,
  ): void {
    list.push({
      corners,
      normal: triNormal(corners[0], corners[1], corners[2]),
      colors: [color, color, color],
      anchor,
      wet,
    });
  }

  /** Appends one vertex-colored triangle. */
  addColorTri(
    list: RawIslandTri[],
    corners: readonly [Vec3, Vec3, Vec3],
    colors: readonly [Rgb, Rgb, Rgb],
    anchor: readonly [number, number],
    wet = 0,
  ): void {
    list.push({
      corners,
      normal: triNormal(corners[0], corners[1], corners[2]),
      colors,
      anchor,
      wet,
    });
  }

  /** Appends one counterclockwise quad as two triangles. */
  addQuad(
    list: RawIslandTri[],
    corners: readonly [Vec3, Vec3, Vec3, Vec3],
    color: Rgb,
    anchor: readonly [number, number],
    wet = 0,
  ): void {
    this.addTri(list, [corners[0], corners[1], corners[2]], color, anchor, wet);
    this.addTri(list, [corners[0], corners[2], corners[3]], color, anchor, wet);
  }

  /** Appends a local axis-aligned box transformed by `frame`. */
  addBox(
    list: RawIslandTri[],
    frame: LocalFrame,
    min: Vec3,
    max: Vec3,
    color: Rgb,
    omitBottom = false,
  ): void {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const p = (x: number, y: number, z: number): Vec3 => toWorld(frame, x, y, z);
    const a = frame.anchor;
    this.addQuad(list, [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)], color, a);
    this.addQuad(list, [p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)], color, a);
    this.addQuad(list, [p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)], color, a);
    this.addQuad(list, [p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)], color, a);
    this.addQuad(list, [p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0)], color, a);
    if (!omitBottom) {
      this.addQuad(list, [p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)], color, a);
    }
  }

  /** Appends a tapered faceted cylinder or cone around local +Y. */
  addCone(
    list: RawIslandTri[],
    frame: LocalFrame,
    y0: number,
    y1: number,
    r0: number,
    r1: number,
    sides: number,
    color: Rgb,
    twist = 0,
    capTop = false,
  ): void {
    const a = frame.anchor;
    const topCenter = toWorld(frame, 0, y1, 0);
    for (let i = 0; i < sides; i++) {
      const a0 = twist + (i / sides) * Math.PI * 2;
      const a1 = twist + ((i + 1) / sides) * Math.PI * 2;
      const p00 = toWorld(frame, Math.sin(a0) * r0, y0, Math.cos(a0) * r0);
      const p10 = toWorld(frame, Math.sin(a1) * r0, y0, Math.cos(a1) * r0);
      if (r1 <= 1e-4) {
        this.addTri(list, [p00, p10, topCenter], color, a);
      } else {
        const p01 = toWorld(frame, Math.sin(a0) * r1, y1, Math.cos(a0) * r1);
        const p11 = toWorld(frame, Math.sin(a1) * r1, y1, Math.cos(a1) * r1);
        this.addQuad(list, [p00, p10, p11, p01], color, a);
        if (capTop) {
          this.addTri(list, [topCenter, p01, p11], color, a);
        }
      }
    }
  }

  /** Appends a faceted octahedron gem or lantern globe. */
  addGem(
    list: RawIslandTri[],
    center: Vec3,
    radius: number,
    color: Rgb,
    anchor: readonly [number, number],
  ): void {
    const [x, y, z] = center;
    const top: Vec3 = [x, y + radius, z];
    const bot: Vec3 = [x, y - radius, z];
    const ring: readonly Vec3[] = [
      [x + radius, y, z],
      [x, y, z + radius],
      [x - radius, y, z],
      [x, y, z - radius],
    ];
    for (let i = 0; i < 4; i++) {
      const a = ring[i] ?? top;
      const b = ring[(i + 1) % 4] ?? top;
      this.addTri(list, [a, top, b], color, anchor);
      this.addTri(list, [a, b, bot], color, anchor);
    }
  }

  /** Appends one triangle belonging to a bobbing boat or sailboat. */
  addFloatTri(
    corners: readonly [Vec3, Vec3, Vec3],
    color: Rgb,
    pivot: readonly [number, number, number, number],
  ): void {
    this.floatingTris.push({
      tri: {
        corners,
        normal: triNormal(corners[0], corners[1], corners[2]),
        colors: [color, color, color],
        anchor: [pivot[0], pivot[2]],
        wet: 0,
      },
      pivot,
    });
  }

  /** Appends one quad belonging to a bobbing boat or sailboat. */
  addFloatQuad(
    corners: readonly [Vec3, Vec3, Vec3, Vec3],
    color: Rgb,
    pivot: readonly [number, number, number, number],
  ): void {
    this.addFloatTri([corners[0], corners[1], corners[2]], color, pivot);
    this.addFloatTri([corners[0], corners[2], corners[3]], color, pivot);
  }
}

/**
 * Adds a sculpted, organic faceted coastal boulder or rock outcrop.
 *
 * @param b The island builder.
 * @param list Target triangle list.
 * @param center Base center `(x, y, z)` of the rock, in meters.
 * @param rx Radius along x, in meters.
 * @param ry Vertical height, in meters.
 * @param rz Radius along z, in meters.
 * @param yaw Orientation around +Y, in radians.
 * @param seed Deterministic facet irregularity seed.
 * @param anchor Cutaway floor anchor.
 */
function addBoulder(
  b: IslandBuilder,
  list: RawIslandTri[],
  center: Vec3,
  rx: number,
  ry: number,
  rz: number,
  yaw: number,
  seed: number,
  anchor: readonly [number, number],
): void {
  const frame = makeFrame(center, yaw, anchor);
  const light = srgb(ISLAND_COLORS.rockLight);
  const dark = srgb(ISLAND_COLORS.rockDark);
  const sides = 7;
  const rings = 3;

  const ringPts: Vec3[][] = [];
  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const h = v * ry;
    const scale = r === 0 ? 1.05 : r === 1 ? 0.96 : r === 2 ? 0.68 : 0.25;
    const pts: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      const ang = (i / sides) * Math.PI * 2 + r * 0.24;
      const jitter = 0.78 + 0.44 * plankHash(seed * 37 + r * 11 + i, 503);
      const yJit = r === 0 ? 0 : (plankHash(seed * 53 + r * 7 + i, 911) - 0.5) * ry * 0.16;
      pts.push(
        toWorld(
          frame,
          Math.sin(ang) * rx * scale * jitter,
          h + yJit,
          Math.cos(ang) * rz * scale * jitter,
        ),
      );
    }
    ringPts.push(pts);
  }

  for (let r = 0; r < rings; r++) {
    const row0 = ringPts[r];
    const row1 = ringPts[r + 1];
    if (!row0 || !row1) {
      continue;
    }
    for (let i = 0; i < sides; i++) {
      const a0 = row0[i] ?? center;
      const a1 = row0[(i + 1) % sides] ?? center;
      const b0 = row1[i] ?? center;
      const b1 = row1[(i + 1) % sides] ?? center;
      const shade = 0.35 + 0.65 * plankHash(seed * 19 + r * 13 + i, 223);
      const col = mixRgb(dark, light, shade * (0.55 + 0.45 * (r / rings)));
      const wet = a0[1] < ISLAND_WATER_Y + 0.26 ? 0.6 : 0;
      b.addQuad(list, [a0, a1, b1, b0], col, anchor, wet);
    }
  }
  const topRow = ringPts[rings];
  if (topRow) {
    const cap = toWorld(frame, 0, ry * 1.04, 0);
    for (let i = 0; i < sides; i++) {
      const p0 = topRow[i] ?? cap;
      const p1 = topRow[(i + 1) % sides] ?? cap;
      b.addTri(list, [p0, p1, cap], light, anchor);
    }
  }
}

/**
 * Builds the continuous faceted low-poly island landmass: emerald coastal meadow terrace around
 * the stage, warm golden dry sand beach, darkened wet tide sand, and shallow sunlit sandbar
 * sloping naturally underwater.
 *
 * @param b The island builder.
 * @param stageSide The stage side `S`, in meters.
 * @param unit The venue hall unit `h`, in meters.
 */
function addIslandLandmass(b: IslandBuilder, stageSide: number, unit: number): void {
  const grassLight = srgb(ISLAND_COLORS.grassLight);
  const grassDeep = srgb(ISLAND_COLORS.grassDeep);
  const grassWarm = srgb(ISLAND_COLORS.grassWarm);
  const sandDry = srgb(ISLAND_COLORS.sandDry);
  const sandWet = srgb(ISLAND_COLORS.sandWet);
  const rockLight = srgb(ISLAND_COLORS.rockLight);
  const anchor: readonly [number, number] = [0, 0];

  const sectors = 64;
  // Concentric normalized rings from tucked under the stage out into the shallow seabed.
  const ringFracs = [0.22, 0.52, 0.67, 0.79, 0.88, 0.96, 1.04, 1.16, 1.38] as const;
  const stageTopLimit = -STAGE_THICKNESS;
  const stageSafeR = Math.hypot(stageSide * 0.5, stageSide * 0.5) + 0.35;

  const gridPos: Vec3[][] = [];
  const gridCol: Rgb[][] = [];
  const gridWet: number[][] = [];

  for (let ri = 0; ri < ringFracs.length; ri++) {
    const frac = ringFracs[ri] ?? 0.5;
    const rowPos: Vec3[] = [];
    const rowCol: Rgb[] = [];
    const rowWet: number[] = [];

    for (let si = 0; si < sectors; si++) {
      const angle = (si / sectors) * Math.PI * 2;
      const shore = islandShoreRadius(angle, unit);
      const r = shore * frac;
      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r;

      let y = islandBedHeight(x, z, unit);
      // Gentle artistic coastal bluff rise & faceted low-poly dune undulations outside the stage.
      const headlandR = Math.max(0, Math.cos(angle - 2.38)) ** 2.2;
      const headlandL = Math.max(0, Math.cos(angle + 2.32)) ** 2.4;
      const headland = headlandR + headlandL * 0.86;
      const outOfStage = smoothstep((r - stageSafeR) / (0.2 * unit));
      const inCoast = 1 - smoothstep((frac - 0.86) / 0.16);
      const undulation = (plankHash(ri * 73 + si, 419) - 0.5) * 0.145 * outOfStage;
      if (frac > 0.62 && frac < 1.0) {
        y += headland * 0.62 * outOfStage * inCoast + undulation;
      }
      // Guarantee dry land beneath the stage never pokes above the wooden stage bottom.
      if (r < stageSafeR) {
        y = Math.min(y, stageTopLimit);
      }

      // Color zones: lush coastal grass plateau -> sunlit golden sand -> wet tide sand -> rock bluff.
      const aboveWater = y - ISLAND_WATER_Y;
      const beachMix = 1 - smoothstep((aboveWater - 0.16) / 0.28);
      const wetMix = 1 - smoothstep((aboveWater - 0.02) / 0.16);
      const grassPatch = plankHash(ri * 41 + si * 7, 811);
      let grass = mixRgb(grassDeep, grassLight, 0.35 + 0.65 * grassPatch);
      grass = mixRgb(grass, grassWarm, smoothstep((frac - 0.68) / 0.2) * 0.42);
      const sand = mixRgb(sandDry, sandWet, wetMix);
      let col = mixRgb(grass, sand, beachMix);
      if (headland > 0.35 && frac > 0.72 && frac < 1.02) {
        col = mixRgb(col, rockLight, clamp01((headland - 0.35) * 1.15) * 0.68);
      }

      rowPos.push([x, y, z]);
      rowCol.push(col);
      rowWet.push(wetMix);
    }
    gridPos.push(rowPos);
    gridCol.push(rowCol);
    gridWet.push(rowWet);
  }

  // Fill center cap safely below the wooden stage.
  const centerPt: Vec3 = [0, stageTopLimit - 0.05, 0];
  const firstRow = gridPos[0];
  const firstCol = gridCol[0];
  if (firstRow && firstCol) {
    for (let si = 0; si < sectors; si++) {
      const next = (si + 1) % sectors;
      const p0 = firstRow[si] ?? centerPt;
      const p1 = firstRow[next] ?? centerPt;
      b.addTri(b.terrain, [centerPt, p0, p1], grassDeep, anchor);
    }
  }

  // Stitch concentric rings with strict CCW upward-facing winding (dr x da = +Y).
  for (let ri = 0; ri < ringFracs.length - 1; ri++) {
    const r0 = gridPos[ri];
    const r1 = gridPos[ri + 1];
    const c0 = gridCol[ri];
    const c1 = gridCol[ri + 1];
    const w0 = gridWet[ri];
    const w1 = gridWet[ri + 1];
    if (!r0 || !r1 || !c0 || !c1 || !w0 || !w1) {
      continue;
    }
    for (let si = 0; si < sectors; si++) {
      const next = (si + 1) % sectors;
      const p00 = r0[si] ?? centerPt;
      const p01 = r0[next] ?? centerPt;
      const p10 = r1[si] ?? centerPt;
      const p11 = r1[next] ?? centerPt;
      const col00 = c0[si] ?? grassDeep;
      const col01 = c0[next] ?? grassDeep;
      const col10 = c1[si] ?? grassDeep;
      const col11 = c1[next] ?? grassDeep;
      const wet = ((w0[si] ?? 0) + (w1[si] ?? 0)) * 0.5;
      b.addColorTri(b.terrain, [p00, p10, p11], [col00, col10, col11], anchor, wet);
      b.addColorTri(b.terrain, [p00, p11, p01], [col00, col11, col01], anchor, wet);
    }
  }
}

/**
 * Adds the picturesque coastal stone lighthouse with terracotta maritime band, glowing golden
 * Fresnel beacon lantern, iron gallery, and cozy red-roofed keeper's cottage on the back-right
 * rocky headland.
 *
 * @param b The island builder.
 * @param position World base position `(x, y, z)` on the headland rock shelf.
 * @param yaw Facing angle toward the plaza center, in radians.
 * @param scale Vertical scale factor.
 */
function addLighthouse(b: IslandBuilder, position: Vec3, yaw: number, scale: number): void {
  const anchor: readonly [number, number] = [position[0], position[2]];
  const frame = makeFrame(position, yaw, anchor);
  const white = srgb(ISLAND_COLORS.whitewash);
  const red = srgb(ISLAND_COLORS.lighthouseRed);
  const stone = srgb(ISLAND_COLORS.rockDark);
  const slate = srgb(ISLAND_COLORS.navySlate);
  const copper = srgb(ISLAND_COLORS.copper);
  const wood = srgb(ISLAND_COLORS.timberDark);

  // Dressed stone plinth perched securely into the granite outcrop.
  b.addCone(
    b.landmarks,
    frame,
    -0.5,
    0.45 * scale,
    1.05 * scale,
    0.94 * scale,
    8,
    stone,
    Math.PI / 8,
    true,
  );

  // Tapered whitewashed stone lighthouse tower with bold classic terracotta maritime bands.
  const y0 = 0.42 * scale;
  const y1 = 1.65 * scale;
  const y2 = 2.45 * scale;
  const y3 = 3.65 * scale;
  b.addCone(b.landmarks, frame, y0, y1, 0.86 * scale, 0.72 * scale, 10, white);
  b.addCone(b.landmarks, frame, y1, y2, 0.72 * scale, 0.62 * scale, 10, red);
  b.addCone(b.landmarks, frame, y2, y3, 0.62 * scale, 0.5 * scale, 10, white);

  // Tiny recessed coastal tower doorway and slit window facing the orchestra.
  b.addBox(
    b.landmarks,
    frame,
    [-0.22 * scale, y0, 0.74 * scale],
    [0.22 * scale, y0 + 0.78 * scale, 0.86 * scale],
    wood,
  );
  b.addBox(
    b.landmarks,
    frame,
    [-0.12 * scale, y1 + 0.25 * scale, 0.62 * scale],
    [0.12 * scale, y1 + 0.62 * scale, 0.72 * scale],
    slate,
  );

  // Projecting stone gallery deck & dark maritime gallery parapet ring.
  const galY = y3;
  b.addCone(
    b.landmarks,
    frame,
    galY - 0.08 * scale,
    galY + 0.1 * scale,
    0.56 * scale,
    0.76 * scale,
    10,
    slate,
    0,
    true,
  );
  b.addCone(
    b.landmarks,
    frame,
    galY + 0.1 * scale,
    galY + 0.32 * scale,
    0.75 * scale,
    0.75 * scale,
    10,
    red,
  );

  // Glowing golden Fresnel lantern glass cylinder & oxidized copper cupola roof.
  const lampBot = galY + 0.24 * scale;
  const lampTop = galY + 0.86 * scale;
  b.addCone(
    b.landmarkLights,
    frame,
    lampBot,
    lampTop,
    0.44 * scale,
    0.44 * scale,
    8,
    ISLAND_COLORS.beacon,
  );
  // Four slender dark iron lantern mullions framing the warm Fresnel glass.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const mx = Math.sin(a) * 0.46 * scale;
    const mz = Math.cos(a) * 0.46 * scale;
    b.addBox(
      b.landmarks,
      frame,
      [mx - 0.03 * scale, lampBot, mz - 0.03 * scale],
      [mx + 0.03 * scale, lampTop + 0.04 * scale, mz + 0.03 * scale],
      slate,
    );
  }
  b.addCone(
    b.landmarks,
    frame,
    lampTop - 0.02 * scale,
    lampTop + 0.72 * scale,
    0.58 * scale,
    0,
    8,
    copper,
  );
  const finial = toWorld(frame, 0, lampTop + 0.78 * scale, 0);
  b.addGem(b.landmarks, finial, 0.08 * scale, srgb(ISLAND_COLORS.flowerGold), anchor);

  const beaconPos = toWorld(frame, 0, (lampBot + lampTop) * 0.5, 0);
  b.warmSources.push({ position: beaconPos, radius: 5.5, color: [1.45, 0.92, 0.34] });
  b.landmarkGlows.push({
    center: beaconPos,
    anchor,
    radius: 1.9 * scale,
    color: [0.75, 0.48, 0.15],
    pulse: 0.95,
  });

  // Charming whitewashed keeper's cottage with terracotta pitched roof tucked beside the lighthouse.
  const cx = -1.32 * scale;
  const cw = 1.25 * scale;
  const cd = 1.12 * scale;
  const ch = 1.08 * scale;
  const cy0 = 0.05 * scale;
  b.addBox(
    b.landmarks,
    frame,
    [cx - cw / 2, -0.4, -cd / 2],
    [cx + cw / 2, cy0, cd / 2],
    stone,
    true,
  );
  b.addBox(b.landmarks, frame, [cx - cw / 2, cy0, -cd / 2], [cx + cw / 2, cy0 + ch, cd / 2], white);
  const p = (x: number, y: number, z: number): Vec3 => toWorld(frame, x, y, z);
  const ridge = cy0 + ch + 0.62 * scale;
  const ox = cw / 2 + 0.12 * scale;
  const oz = cd / 2 + 0.14 * scale;
  b.addTri(
    b.landmarks,
    [p(cx - cw / 2, cy0 + ch, cd / 2), p(cx + cw / 2, cy0 + ch, cd / 2), p(cx, ridge, cd / 2)],
    white,
    anchor,
  );
  b.addTri(
    b.landmarks,
    [p(cx + cw / 2, cy0 + ch, -cd / 2), p(cx - cw / 2, cy0 + ch, -cd / 2), p(cx, ridge, -cd / 2)],
    white,
    anchor,
  );
  b.addQuad(
    b.landmarks,
    [
      p(cx + ox, cy0 + ch - 0.06, oz),
      p(cx + ox, cy0 + ch - 0.06, -oz),
      p(cx, ridge + 0.06, -oz),
      p(cx, ridge + 0.06, oz),
    ],
    red,
    anchor,
  );
  b.addQuad(
    b.landmarks,
    [
      p(cx - ox, cy0 + ch - 0.06, -oz),
      p(cx - ox, cy0 + ch - 0.06, oz),
      p(cx, ridge + 0.06, oz),
      p(cx, ridge + 0.06, -oz),
    ],
    red,
    anchor,
  );
  // Warm glowing cottage window facing the cove.
  const winZ = cd / 2 + 0.025;
  b.addQuad(
    b.landmarkLights,
    [
      p(cx - 0.24 * scale, cy0 + 0.34 * scale, winZ),
      p(cx + 0.24 * scale, cy0 + 0.34 * scale, winZ),
      p(cx + 0.24 * scale, cy0 + 0.74 * scale, winZ),
      p(cx - 0.24 * scale, cy0 + 0.74 * scale, winZ),
    ],
    ISLAND_COLORS.cottageWindow,
    anchor,
  );
  b.landmarkGlows.push({
    center: p(cx, cy0 + 0.54 * scale, winZ + 0.14),
    anchor,
    radius: 0.75 * scale,
    color: [0.35, 0.2, 0.06],
    pulse: 0,
  });
}

/**
 * Adds a sculpted wind-swept coastal maritime pine tree with gently curved cinnamon trunk and
 * layered low-poly umbrella pine bough clusters catching the golden-hour sun.
 *
 * @param b The island builder.
 * @param position World base position `(x, y, z)`.
 * @param height Total tree height, in meters.
 * @param leanYaw Direction of the gentle coastal wind lean, in radians.
 * @param seed Deterministic crown variation seed.
 */
function addCoastalPine(
  b: IslandBuilder,
  position: Vec3,
  height: number,
  leanYaw: number,
  seed: number,
): void {
  const anchor: readonly [number, number] = [position[0], position[2]];
  const frame = makeFrame(position, leanYaw, anchor);
  const bark = srgb(ISLAND_COLORS.pineBark);
  const deep = srgb(ISLAND_COLORS.pineDeep);
  const sun = srgb(ISLAND_COLORS.pineSun);

  // Sculpted gnarled wind-swept coastal maritime pine with forked upper limbs and plush faceted foliage clouds.
  const leanX = height * 0.14;
  const segs = 4;
  for (let s = 0; s < segs; s++) {
    const f0 = s / segs;
    const f1 = (s + 1) / segs;
    const y0 = f0 * height * 0.72;
    const y1 = f1 * height * 0.72;
    const x0 = leanX * f0 * f0;
    const x1 = leanX * f1 * f1;
    const r0 = height * (0.058 - 0.018 * f0);
    const r1 = height * (0.058 - 0.018 * f1);
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p00 = toWorld(frame, x0 + Math.sin(a0) * r0, y0, Math.cos(a0) * r0);
      const p10 = toWorld(frame, x0 + Math.sin(a1) * r0, y0, Math.cos(a1) * r0);
      const p01 = toWorld(frame, x1 + Math.sin(a0) * r1, y1, Math.cos(a0) * r1);
      const p11 = toWorld(frame, x1 + Math.sin(a1) * r1, y1, Math.cos(a1) * r1);
      b.addQuad(b.landmarks, [p00, p10, p11, p01], bark, anchor);
    }
  }
  // Two gnarled side limbs reaching out into the umbrella crown.
  for (const [bx, bz, by] of [
    [-height * 0.2, -height * 0.1, height * 0.66],
    [height * 0.24, height * 0.1, height * 0.78],
  ] as const) {
    const base = toWorld(frame, leanX * 0.75, height * 0.56, 0);
    const tip = toWorld(frame, leanX + bx, by, bz);
    const w = height * 0.028;
    b.addQuad(
      b.landmarks,
      [
        [base[0], base[1] - w, base[2]],
        [tip[0], tip[1] - w * 0.6, tip[2]],
        [tip[0], tip[1] + w * 0.6, tip[2]],
        [base[0], base[1] + w, base[2]],
      ],
      bark,
      anchor,
    );
  }

  // Lush layered organic pillow-clouds of sunlit Mediterranean stone-pine needles.
  const pads: readonly (readonly [
    dx: number,
    dy: number,
    dz: number,
    rx: number,
    ry: number,
    rz: number,
  ])[] = [
    [leanX * 0.96, height * 0.76, 0, height * 0.4, height * 0.19, height * 0.36],
    [
      leanX * 1.24 + height * 0.16,
      height * 0.85,
      height * 0.1,
      height * 0.3,
      height * 0.16,
      height * 0.27,
    ],
    [
      leanX * 0.72 - height * 0.22,
      height * 0.68,
      -height * 0.12,
      height * 0.28,
      height * 0.15,
      height * 0.26,
    ],
    [leanX * 1.05, height * 0.94, -height * 0.04, height * 0.28, height * 0.16, height * 0.24],
    [
      leanX * 0.92 + height * 0.06,
      height * 0.81,
      -height * 0.22,
      height * 0.24,
      height * 0.13,
      height * 0.22,
    ],
    [
      leanX * 1.1 - height * 0.1,
      height * 0.74,
      height * 0.22,
      height * 0.24,
      height * 0.13,
      height * 0.22,
    ],
  ];

  for (const [pi, [dx, dy, dz, rx, ry, rz]] of pads.entries()) {
    const padOrigin = toWorld(frame, dx, dy, dz);
    const padFrame = makeFrame(padOrigin, leanYaw + pi * 0.85 + seed, anchor);
    const sides = 8;
    const midY = ry * 0.32;
    const top = toWorld(padFrame, 0, ry, 0);
    const bot = toWorld(padFrame, 0, -ry * 0.48, 0);
    const ringLow: Vec3[] = [];
    const ringMid: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const j = 0.84 + 0.3 * plankHash(seed * 23 + pi * 11 + i, 331);
      ringLow.push(toWorld(padFrame, Math.sin(a) * rx * j, 0, Math.cos(a) * rz * j));
      ringMid.push(
        toWorld(
          padFrame,
          Math.sin(a + 0.15) * rx * 0.76 * j,
          midY,
          Math.cos(a + 0.15) * rz * 0.76 * j,
        ),
      );
    }
    const sunCol = pi % 2 === 0 ? sun : mixRgb(deep, sun, 0.65);
    const midCol = mixRgb(deep, sun, 0.4);
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      const l0 = ringLow[i] ?? top;
      const l1 = ringLow[next] ?? top;
      const m0 = ringMid[i] ?? top;
      const m1 = ringMid[next] ?? top;
      b.addQuad(b.landmarks, [l0, l1, m1, m0], midCol, anchor);
      b.addTri(b.landmarks, [m0, m1, top], sunCol, anchor);
      b.addTri(b.landmarks, [l1, l0, bot], deep, anchor);
    }
  }
}

/**
 * Adds a slender tapered Mediterranean coastal cypress beside the lighthouse keeper's cottage.
 *
 * @param b The island builder.
 * @param position World base position `(x, y, z)`.
 * @param height Total height, in meters.
 * @param seed Variation seed.
 */
function addCoastalCypress(b: IslandBuilder, position: Vec3, height: number, seed: number): void {
  const anchor: readonly [number, number] = [position[0], position[2]];
  const frame = makeFrame(position, seed, anchor);
  const bark = srgb(ISLAND_COLORS.pineBark);
  const deep = srgb(ISLAND_COLORS.pineDeep);
  const sun = srgb(ISLAND_COLORS.pineSun);
  b.addCone(b.landmarks, frame, 0, height * 0.2, 0.08, 0.06, 6, bark);
  b.addCone(b.landmarks, frame, height * 0.14, height * 0.56, 0.24, 0.36, 7, deep);
  b.addCone(
    b.landmarks,
    frame,
    height * 0.52,
    height * 1.0,
    0.35,
    0,
    7,
    mixRgb(deep, sun, 0.45),
    0.3,
  );
}

/**
 * Adds a softly rounded low-poly coastal shrub / blooming heather mound tucked beside rocks and
 * cottage walls.
 *
 * @param b The island builder.
 * @param position World ground position `(x, y, z)`.
 * @param radius Horizontal radius, in meters.
 * @param seed Deterministic variation seed.
 */
function addCoastalShrub(b: IslandBuilder, position: Vec3, radius: number, seed: number): void {
  const anchor: readonly [number, number] = [0, 0];
  const deep = srgb(ISLAND_COLORS.grassDeep);
  const light = srgb(ISLAND_COLORS.pineSun);
  const bloom = srgb(seed % 2 === 0 ? ISLAND_COLORS.flowerWhite : ISLAND_COLORS.flowerCoral);
  const lobes: readonly (readonly [number, number, number, number])[] = [
    [0, 0, radius, radius * 0.62],
    [radius * 0.58, radius * 0.22, radius * 0.72, radius * 0.48],
    [-radius * 0.52, -radius * 0.26, radius * 0.66, radius * 0.44],
  ];
  for (const [i, [dx, dz, rx, ry]] of lobes.entries()) {
    const f = makeFrame([position[0] + dx, position[1], position[2] + dz], seed + i * 1.1, anchor);
    const colLow = mixRgb(deep, light, 0.35);
    const colTop = (seed + i) % 2 === 0 ? light : mixRgb(deep, light, 0.68);
    b.addCone(b.terrain, f, -0.04, ry * 0.58, rx, rx * 0.72, 7, colLow);
    b.addCone(b.terrain, f, ry * 0.58, ry, rx * 0.72, 0, 7, colTop, 0.25);
  }
  b.addGem(
    b.terrain,
    [position[0] + radius * 0.22, position[1] + radius * 0.54, position[2] + radius * 0.14],
    0.045,
    bloom,
    anchor,
  );
  b.addGem(
    b.terrain,
    [position[0] - radius * 0.28, position[1] + radius * 0.44, position[2] - radius * 0.18],
    0.038,
    bloom,
    anchor,
  );
}

/**
 * Adds a weathered wooden timber jetty extending from the sandy cove out into the turquoise
 * shallows, complete with pilings, warm brass pier lantern, and a gently bobbing painted rowboat
 * moored beside the dock.
 *
 * @param b The island builder.
 * @param unit The island radial scale unit, in meters.
 * @param stageSide The stage side `S`, in meters.
 */
function addJettyAndRowboat(b: IslandBuilder, unit: number, stageSide: number): void {
  const jettyAngle = (48 * Math.PI) / 180;
  const shoreR = islandShoreRadius(jettyAngle, unit);
  const startR = shoreR - 1.05;
  const length = 3.15 + 0.12 * unit;
  const deckY = ISLAND_WATER_Y + 0.42;
  const origin: Vec3 = [Math.sin(jettyAngle) * startR, deckY, Math.cos(jettyAngle) * startR];
  const anchor: readonly [number, number] = [0, 0];
  const frame = makeFrame(origin, jettyAngle, anchor);

  // Hand-laid flat coastal flagstones leading gracefully from the stage rim onto the wooden jetty.
  const stoneLight = srgb(ISLAND_COLORS.rockLight);
  const stoneDark = srgb(ISLAND_COLORS.rockDark);
  const stepStart = Math.max(stageSide * 0.56, startR - 2.3);
  const stepCount = 5;
  for (let i = 0; i < stepCount; i++) {
    const f = i / stepCount;
    const sr = stepStart + (startR - stepStart) * f;
    const sa = jettyAngle + Math.sin(f * Math.PI) * 0.06;
    const sx = Math.sin(sa) * sr;
    const sz = Math.cos(sa) * sr;
    const sy = islandBedHeight(sx, sz, unit);
    const sFrame = makeFrame([sx, sy, sz], sa + i * 0.5, anchor);
    b.addCone(
      b.terrain,
      sFrame,
      -0.04,
      0.055,
      0.32,
      0.28,
      6,
      i % 2 === 0 ? stoneLight : stoneDark,
      0,
      true,
    );
  }

  const plankLight = srgb(ISLAND_COLORS.timber);
  const plankDark = srgb(ISLAND_COLORS.timberDark);
  const rope = srgb(ISLAND_COLORS.rope);
  const slate = srgb(ISLAND_COLORS.navySlate);
  const halfW = 0.72;

  // Longitudinal timber deck stringers.
  b.addBox(b.terrain, frame, [-halfW + 0.08, -0.1, 0], [-halfW + 0.18, 0, length], plankDark);
  b.addBox(b.terrain, frame, [halfW - 0.18, -0.1, 0], [halfW - 0.08, 0, length], plankDark);

  // Individual weathered timber deck planks with slight handcrafted color and width rhythm.
  const plankCount = Math.round(length / 0.28);
  for (let i = 0; i < plankCount; i++) {
    const z0 = (i / plankCount) * length;
    const z1 = ((i + 0.86) / plankCount) * length;
    const tone = 0.25 + 0.75 * plankHash(i, 719);
    const col = mixRgb(plankDark, plankLight, 0.45 + 0.55 * tone);
    b.addBox(b.terrain, frame, [-halfW, 0, z0], [halfW, 0.065, z1], col);
  }

  // Timber mooring pilings driven into the seabed + reef foam entries around outer pilings.
  const pilingZs = [0.6, length * 0.5, length - 0.22] as const;
  for (const [pi, pz] of pilingZs.entries()) {
    for (const sx of [-1, 1]) {
      const px = sx * (halfW + 0.04);
      const topH = pi === 2 ? 0.52 : 0.28;
      const pFrame = makeFrame(toWorld(frame, px, 0, pz), jettyAngle, anchor);
      b.addCone(b.terrain, pFrame, -1.8, topH, 0.11, 0.095, 6, plankDark, 0, true);
      if (pi >= 1) {
        const wPos = toWorld(frame, px, 0, pz);
        b.reefs.push([wPos[0], wPos[2], 0.34]);
      }
    }
  }

  // Tall lantern post & warm glowing brass maritime lantern at the seaward end of the jetty.
  const lpX = -halfW - 0.04;
  const lpZ = length - 0.22;
  b.addBox(
    b.terrain,
    frame,
    [lpX - 0.05, 0.04, lpZ - 0.05],
    [lpX + 0.05, 1.56, lpZ + 0.05],
    plankDark,
  );
  b.addBox(b.terrain, frame, [lpX - 0.04, 1.48, lpZ - 0.04], [lpX + 0.34, 1.55, lpZ + 0.04], slate);
  const lampPos = toWorld(frame, lpX + 0.26, 1.32, lpZ);
  b.addGem(b.solidLights, lampPos, 0.125, ISLAND_COLORS.lantern, anchor);
  b.warmSources.push({ position: lampPos, radius: 3.6, color: [1.3, 0.72, 0.22] });
  b.solidGlows.push({
    center: lampPos,
    anchor: null,
    radius: 1.05,
    color: [0.58, 0.33, 0.09],
    pulse: 1.6,
  });

  // Coiled rope accent near the seaward mooring bollard.
  const coilFrame = makeFrame(toWorld(frame, halfW - 0.24, 0.065, length - 0.55), 0, anchor);
  b.addCone(b.terrain, coilFrame, 0, 0.07, 0.18, 0.13, 8, rope, 0, true);

  // Charming painted low-poly wooden rowboat gently bobbing proudly on the clear cove water.
  const boatOrigin = toWorld(frame, -halfW - 1.02, ISLAND_WATER_Y - deckY + 0.16, length - 1.15);
  addRowboat(b, boatOrigin, jettyAngle - 0.32, 0.98);
}

/**
 * Adds a charming painted low-poly wooden rowboat moored beside the jetty, animated smoothly by
 * the ocean swells in its vertex shader.
 *
 * @param b The island builder.
 * @param origin Waterline pivot `(x, y, z)`, in meters.
 * @param yaw Orientation around +Y, in radians.
 * @param scale Size factor.
 */
function addRowboat(b: IslandBuilder, origin: Vec3, yaw: number, scale: number): void {
  const frame = makeFrame(origin, yaw, [origin[0], origin[2]]);
  const pivot: readonly [number, number, number, number] = [origin[0], origin[1], origin[2], 1.2];
  const hull = srgb(ISLAND_COLORS.sailCream);
  const stripe = srgb(ISLAND_COLORS.lighthouseRed);
  const trim = srgb(ISLAND_COLORS.navySlate);
  const wood = srgb(ISLAND_COLORS.timber);
  const p = (x: number, y: number, z: number): Vec3 =>
    toWorld(frame, x * scale, y * scale, z * scale);

  // Cross-sections along the boat length from stern (-z) to pointed bow (+z).
  const sections: readonly (readonly [
    z: number,
    wBot: number,
    wTop: number,
    yBot: number,
    yTop: number,
  ])[] = [
    [-1.08, 0.24, 0.42, -0.04, 0.34],
    [-0.45, 0.42, 0.62, -0.1, 0.32],
    [0.32, 0.38, 0.58, -0.09, 0.34],
    [0.92, 0.14, 0.28, -0.02, 0.42],
    [1.24, 0.0, 0.03, 0.08, 0.48],
  ];

  for (let i = 0; i < sections.length - 1; i++) {
    const s0 = sections[i];
    const s1 = sections[i + 1];
    if (!s0 || !s1) {
      continue;
    }
    const [z0, wb0, wt0, yb0, yt0] = s0;
    const [z1, wb1, wt1, yb1, yt1] = s1;
    const ym0 = yb0 + (yt0 - yb0) * 0.68;
    const ym1 = yb1 + (yt1 - yb1) * 0.68;
    const wm0 = wb0 + (wt0 - wb0) * 0.72;
    const wm1 = wb1 + (wt1 - wb1) * 0.72;

    // Starboard (+x) and port (-x) cream outer hull + festive terracotta gunwale stripe (CCW outward).
    b.addFloatQuad(
      [p(wb1, yb1, z1), p(wb0, yb0, z0), p(wm0, ym0, z0), p(wm1, ym1, z1)],
      hull,
      pivot,
    );
    b.addFloatQuad(
      [p(wm1, ym1, z1), p(wm0, ym0, z0), p(wt0, yt0, z0), p(wt1, yt1, z1)],
      stripe,
      pivot,
    );
    b.addFloatQuad(
      [p(-wb0, yb0, z0), p(-wb1, yb1, z1), p(-wm1, ym1, z1), p(-wm0, ym0, z0)],
      hull,
      pivot,
    );
    b.addFloatQuad(
      [p(-wm0, ym0, z0), p(-wm1, ym1, z1), p(-wt1, yt1, z1), p(-wt0, yt0, z0)],
      stripe,
      pivot,
    );
    // Warm cedar inner planking floor and inner hull sides facing upward and inward (+Y).
    b.addFloatQuad(
      [
        p(-wb0, yb0 + 0.16, z0),
        p(-wb1, yb1 + 0.16, z1),
        p(wb1, yb1 + 0.16, z1),
        p(wb0, yb0 + 0.16, z0),
      ],
      wood,
      pivot,
    );
    b.addFloatQuad(
      [p(wb0, yb0 + 0.16, z0), p(wb1, yb1 + 0.16, z1), p(wt1, yt1, z1), p(wt0, yt0, z0)],
      wood,
      pivot,
    );
    b.addFloatQuad(
      [p(-wb1, yb1 + 0.16, z1), p(-wb0, yb0 + 0.16, z0), p(-wt0, yt0, z0), p(-wt1, yt1, z1)],
      wood,
      pivot,
    );
  }
  // Flat stern transom closing the aft end.
  b.addFloatQuad(
    [p(-0.24, -0.04, -1.08), p(0.24, -0.04, -1.08), p(0.42, 0.34, -1.08), p(-0.42, 0.34, -1.08)],
    trim,
    pivot,
  );
  // Two wooden thwart benches and resting oars inside the rowboat (upward-facing +Y).
  for (const bz of [-0.42, 0.24]) {
    b.addFloatQuad(
      [
        p(-0.48, 0.3, bz - 0.1),
        p(-0.48, 0.3, bz + 0.1),
        p(0.48, 0.3, bz + 0.1),
        p(0.48, 0.3, bz - 0.1),
      ],
      wood,
      pivot,
    );
  }
  b.addFloatQuad(
    [p(0.14, 0.33, -0.78), p(0.18, 0.35, 0.72), p(0.24, 0.35, 0.72), p(0.2, 0.33, -0.78)],
    wood,
    pivot,
  );
}

/**
 * Adds a graceful sunlit white-sailed sailboat gently bobbing out on the distant ocean.
 *
 * @param b The island builder.
 * @param position Waterline position `(x, y, z)`.
 * @param yaw Heading angle, in radians.
 * @param scale Size factor.
 * @param phase Wave bobbing phase offset.
 */
function addSailboat(
  b: IslandBuilder,
  position: Vec3,
  yaw: number,
  scale: number,
  phase: number,
): void {
  const frame = makeFrame(position, yaw, [position[0], position[2]]);
  const pivot: readonly [number, number, number, number] = [
    position[0],
    position[1],
    position[2],
    phase,
  ];
  const hull = srgb(ISLAND_COLORS.navySlate);
  const sail = srgb(ISLAND_COLORS.sailCream);
  const mast = srgb(ISLAND_COLORS.timberDark);
  const p = (x: number, y: number, z: number): Vec3 =>
    toWorld(frame, x * scale, y * scale, z * scale);

  // Sleek low-poly hull.
  b.addFloatQuad(
    [p(-0.4, 0.0, -1.2), p(0.4, 0.0, -1.2), p(0.48, 0.38, -1.15), p(-0.48, 0.38, -1.15)],
    hull,
    pivot,
  );
  b.addFloatQuad(
    [p(0.4, 0.0, -1.2), p(0.0, 0.05, 1.45), p(0.0, 0.52, 1.55), p(0.48, 0.38, -1.15)],
    hull,
    pivot,
  );
  b.addFloatQuad(
    [p(0.0, 0.05, 1.45), p(-0.4, 0.0, -1.2), p(-0.48, 0.38, -1.15), p(0.0, 0.52, 1.55)],
    hull,
    pivot,
  );
  b.addFloatTri(
    [p(-0.48, 0.38, -1.15), p(0.48, 0.38, -1.15), p(0.0, 0.52, 1.55)],
    srgb(ISLAND_COLORS.timber),
    pivot,
  );

  // Slender mast + crisp backlit triangular mainsail and jib (double-sided for all orbit views).
  b.addFloatQuad(
    [p(-0.03, 0.38, 0.0), p(0.03, 0.38, 0.0), p(0.02, 3.1, 0.0), p(-0.02, 3.1, 0.0)],
    mast,
    pivot,
  );
  const main: readonly [Vec3, Vec3, Vec3] = [
    p(0.0, 0.65, 0.05),
    p(0.24, 0.72, -1.12),
    p(0.0, 2.95, 0.02),
  ];
  const jib: readonly [Vec3, Vec3, Vec3] = [
    p(0.0, 0.7, 0.14),
    p(0.18, 0.74, 1.38),
    p(0.0, 2.6, 0.06),
  ];
  b.addFloatTri(main, sail, pivot);
  b.addFloatTri([main[0], main[2], main[1]], sail, pivot);
  b.addFloatTri(jib, sail, pivot);
  b.addFloatTri([jib[0], jib[2], jib[1]], sail, pivot);
}

/**
 * Adds a small cluster of sunny coastal wildflowers and tufted sea grass around the island meadow.
 *
 * @param b The island builder.
 * @param position World ground position `(x, y, z)`.
 * @param seed Deterministic color and tuft seed.
 */
function addCoastalTuft(b: IslandBuilder, position: Vec3, seed: number): void {
  const anchor: readonly [number, number] = [0, 0];
  const frame = makeFrame(position, seed * 1.7, anchor);
  const grass = srgb(seed % 2 === 0 ? ISLAND_COLORS.grassLight : ISLAND_COLORS.grassWarm);
  const blossomHex =
    seed % 3 === 0
      ? ISLAND_COLORS.flowerWhite
      : seed % 3 === 1
        ? ISLAND_COLORS.flowerGold
        : ISLAND_COLORS.flowerCoral;
  const blossom = srgb(blossomHex);

  // 4 slender crossed low-poly grass blades fanning gracefully outward.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + seed;
    const h = 0.22 + 0.1 * plankHash(seed * 13 + i, 617);
    const lean = 0.14;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const px = -dz * 0.04;
    const pz = dx * 0.04;
    const p0 = toWorld(frame, -px, -0.02, -pz);
    const p1 = toWorld(frame, px, -0.02, pz);
    const tip = toWorld(frame, dx * lean, h, dz * lean);
    b.addTri(b.terrain, [p0, p1, tip], grass, anchor);
    b.addTri(b.terrain, [p1, p0, tip], grass, anchor);
  }
  if (seed % 2 === 0) {
    b.addGem(b.terrain, toWorld(frame, 0.04, 0.22, 0.03), 0.042, blossom, anchor);
    b.addGem(b.terrain, toWorld(frame, -0.06, 0.19, -0.04), 0.036, blossom, anchor);
  }
}

/**
 * Adds warm coastal concert trim hugging the outside of the octagonal wooden stage skirt:
 * weathered wooden mooring posts at each corner, draped hemp rope swags, flat stepping stones,
 * and warm glowing amber beach lanterns strictly outside `stageOutline` and below `y = -0.04 m`.
 *
 * @param b The island builder.
 * @param stageSide The stage side `S`, in meters.
 */
function addStageCoastalTrim(b: IslandBuilder, stageSide: number): void {
  const outline = stageOutline(stageSide, 0);
  const floorY = -STAGE_THICKNESS;
  const postWood = srgb(ISLAND_COLORS.timberDark);
  const capWood = srgb(ISLAND_COLORS.timber);
  const rope = srgb(ISLAND_COLORS.rope);
  const stone = srgb(ISLAND_COLORS.rockLight);
  const anchor: readonly [number, number] = [0, 0];

  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] ?? [0, 0];
    const c = outline[(i + 1) % outline.length] ?? [0, 0];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const edgeLen = Math.hypot(dx, dz) || 1;
    const nx = -dz / edgeLen;
    const nz = dx / edgeLen;

    // Weathered mooring bollard nestled outside each octagonal corner.
    const bx = a[0] + nx * 0.16;
    const bz = a[1] + nz * 0.16;
    const postFrame = makeFrame([bx, floorY, bz], 0, anchor);
    b.addCone(b.terrain, postFrame, -0.06, 0.28, 0.085, 0.075, 6, postWood, 0, true);
    b.addCone(b.terrain, postFrame, 0.26, 0.31, 0.088, 0.06, 6, capWood, 0, true);

    // Warm glowing amber beach lantern resting on a low coastal stone beside the stage corners.
    if (i % 2 === 0) {
      const lx = a[0] + nx * 0.42;
      const lz = a[1] + nz * 0.42;
      const lFrame = makeFrame([lx, floorY, lz], i, anchor);
      b.addCone(b.terrain, lFrame, -0.05, 0.06, 0.16, 0.14, 6, stone, 0, true);
      const lampPos: Vec3 = [lx, floorY + 0.15, lz];
      b.addGem(b.solidLights, lampPos, 0.072, ISLAND_COLORS.lantern, anchor);
      b.addCone(b.terrain, lFrame, 0.21, 0.28, 0.095, 0, 6, srgb(ISLAND_COLORS.navySlate));
      b.warmSources.push({ position: lampPos, radius: 2.2, color: [0.88, 0.48, 0.15] });
      b.solidGlows.push({
        center: lampPos,
        anchor: null,
        radius: 0.56,
        color: [0.38, 0.22, 0.06],
        pulse: 1.9 + i * 0.3,
      });
    }

    // Gently draped hemp rope swags along the long edges of the wooden stage skirt.
    if (edgeLen > stageSide * 0.35) {
      const swags = Math.max(2, Math.round(edgeLen / 2.6));
      for (let g = 0; g < swags; g++) {
        const u0 = g / swags;
        const u1 = (g + 1) / swags;
        const steps = 6;
        for (let k = 0; k < steps; k++) {
          const f0 = k / steps;
          const f1 = (k + 1) / steps;
          const t0 = u0 + (u1 - u0) * f0;
          const t1 = u0 + (u1 - u0) * f1;
          const y0 = -0.11 - 0.13 * 4 * f0 * (1 - f0);
          const y1 = -0.11 - 0.13 * 4 * f1 * (1 - f1);
          const out = 0.09;
          const r = 0.022;
          const x0 = a[0] + dx * t0 + nx * out;
          const z0 = a[1] + dz * t0 + nz * out;
          const x1 = a[0] + dx * t1 + nx * out;
          const z1 = a[1] + dz * t1 + nz * out;
          b.addQuad(
            b.terrain,
            [
              [x0, y0 - r, z0],
              [x1, y1 - r, z1],
              [x1, y1 + r, z1],
              [x0, y0 + r, z0],
            ],
            rope,
            anchor,
          );
          if (k === 3) {
            const bulbPos: Vec3 = [
              (x0 + x1) * 0.5 + nx * 0.02,
              (y0 + y1) * 0.5 - 0.03,
              (z0 + z1) * 0.5 + nz * 0.02,
            ];
            b.addGem(b.solidLights, bulbPos, 0.032, ISLAND_COLORS.lantern, anchor);
            b.solidGlows.push({
              center: bulbPos,
              anchor: null,
              radius: 0.32,
              color: [0.32, 0.19, 0.055],
              pulse: 2.1 + g * 0.4,
            });
          }
        }
      }
    }
  }
}

/**
 * Evaluates baked golden-hour coastal lighting at one world point: luminous coastal cerulean sky
 * ambient, warm golden late-afternoon sunlight sculpting every low-poly facet, turquoise sea
 * bounce on undersides, and soft warm amber bounce from nearby lighthouse and beach lanterns.
 *
 * @param point World vertex position.
 * @param normal Unit face normal.
 * @param wet Wetness factor along the tideline (0 = matte land, 1 = wet darkened shore).
 * @param sun Unit vector toward the coastal sun.
 * @param sources Local warm lantern bounce sources.
 * @returns Linear RGB lighting multiplier.
 */
function bakeIslandLight(
  point: Vec3,
  normal: Vec3,
  wet: number,
  sun: Vec3,
  sources: readonly IslandWarmSource[],
): Rgb {
  const [x, y, z] = point;
  const [nx, ny, nz] = normal;

  // Clear coastal cerulean sky dome above + subtle aquamarine sea bounce from below.
  const skyShare = 0.5 + 0.5 * ny;
  let lr = 0.09 + 0.14 * skyShare;
  let lg = 0.19 + 0.24 * skyShare;
  let lb = 0.29 + 0.42 * skyShare;

  // Warm late-afternoon golden sun sculpting every low-poly cliff, pine bough, and lighthouse face.
  const sunDot = Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]);
  const sunWrap = clamp01((nx * sun[0] + ny * sun[1] + nz * sun[2]) * 0.5 + 0.5);
  lr += 1.08 * sunDot + 0.14 * sunWrap;
  lg += 0.72 * sunDot + 0.09 * sunWrap;
  lb += 0.36 * sunDot + 0.05 * sunWrap;

  // Subtle wet-sand darkening along the tide line so the beach feels freshly lapped by waves.
  const wetDark = 1 - wet * 0.24;
  lr *= wetDark;
  lg *= wetDark;
  lb *= wetDark;

  // Soft warm amber bounce from the lighthouse beacon, pier lantern, and stage-edge lamps.
  for (const src of sources) {
    const dx = src.position[0] - x;
    const dy = src.position[1] - y;
    const dz = src.position[2] - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const maxR = src.radius * 2.1;
    if (d2 > maxR * maxR) {
      continue;
    }
    const dist = Math.sqrt(d2) || 1e-3;
    const facing = clamp01(((nx * dx + ny * dy + nz * dz) / dist) * 0.72 + 0.32);
    const atten = 1 / (1 + d2 / (src.radius * src.radius * 0.32));
    const cut = 1 - smoothstep((dist - src.radius * 1.2) / src.radius);
    const factor = atten * facing * cut;
    lr += src.color[0] * factor;
    lg += src.color[1] * factor;
    lb += src.color[2] * factor;
  }

  return [lr, lg, lb];
}

/** Packs raw island triangles into vertex buffers with optional baked golden-hour lighting. */
function packIslandTris(
  tris: readonly RawIslandTri[],
  lit: boolean,
  sun: Vec3,
  sources: readonly IslandWarmSource[],
): IslandMesh {
  const count = tris.length * 3;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const anchors = new Float32Array(count * 2);
  let vi = 0;
  for (const tri of tris) {
    for (let c = 0; c < 3; c++) {
      const corner = tri.corners[c] ?? tri.corners[0];
      const [br, bg, bb] = tri.colors[c] ?? tri.colors[0];
      positions[vi * 3] = corner[0];
      positions[vi * 3 + 1] = corner[1];
      positions[vi * 3 + 2] = corner[2];
      if (lit) {
        const [lr, lg, lb] = bakeIslandLight(corner, tri.normal, tri.wet, sun, sources);
        colors[vi * 3] = br * lr;
        colors[vi * 3 + 1] = bg * lg;
        colors[vi * 3 + 2] = bb * lb;
      } else {
        colors[vi * 3] = br;
        colors[vi * 3 + 1] = bg;
        colors[vi * 3 + 2] = bb;
      }
      anchors[vi * 2] = tri.anchor[0];
      anchors[vi * 2 + 1] = tri.anchor[1];
      vi++;
    }
  }
  return { positions, colors, anchors };
}

/** Packs floating boats and sailboats with per-vertex wave pivot attributes. */
function packFloatingTris(
  items: readonly {
    readonly tri: RawIslandTri;
    readonly pivot: readonly [number, number, number, number];
  }[],
  sun: Vec3,
  sources: readonly IslandWarmSource[],
): FloatingMesh {
  const count = items.length * 3;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const pivots = new Float32Array(count * 4);
  let vi = 0;
  for (const { tri, pivot } of items) {
    for (let c = 0; c < 3; c++) {
      const corner = tri.corners[c] ?? tri.corners[0];
      const [br, bg, bb] = tri.colors[c] ?? tri.colors[0];
      const [lr, lg, lb] = bakeIslandLight(corner, tri.normal, 0, sun, sources);
      positions[vi * 3] = corner[0];
      positions[vi * 3 + 1] = corner[1];
      positions[vi * 3 + 2] = corner[2];
      colors[vi * 3] = br * lr;
      colors[vi * 3 + 1] = bg * lg;
      colors[vi * 3 + 2] = bb * lb;
      pivots[vi * 4] = pivot[0];
      pivots[vi * 4 + 1] = pivot[1];
      pivots[vi * 4 + 2] = pivot[2];
      pivots[vi * 4 + 3] = pivot[3];
      vi++;
    }
  }
  return { positions, colors, pivots };
}

/**
 * Builds the procedural geometry, coastal lighting, reef foam positions, bobbing boats, and glow
 * halos of the sunlit small island around a stage of side `stageSide` (design 4.5).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The built island data.
 */
export function buildIsland(stageSide: number): IslandData {
  const unit = islandUnit(stageSide);
  const scale = 0.78 + 0.22 * (unit / 10);
  const b = new IslandBuilder();

  addIslandLandmass(b, stageSide, unit);
  addStageCoastalTrim(b, stageSide);

  // Back-right rocky headland (~138 deg) supporting the picturesque coastal lighthouse.
  const lhAngle = (138 * Math.PI) / 180;
  const lhR = islandShoreRadius(lhAngle, unit) * 0.87;
  const lhX = Math.sin(lhAngle) * lhR;
  const lhZ = Math.cos(lhAngle) * lhR;
  const lhBaseY = ISLAND_WATER_Y + 0.56;
  addBoulder(
    b,
    b.terrain,
    [lhX, ISLAND_WATER_Y - 0.25, lhZ],
    2.1 * scale,
    1.12 * scale,
    1.85 * scale,
    0.5,
    11,
    [0, 0],
  );
  addBoulder(
    b,
    b.terrain,
    [lhX + 1.15 * scale, ISLAND_WATER_Y - 0.35, lhZ - 0.55 * scale],
    1.35 * scale,
    0.82 * scale,
    1.2 * scale,
    1.4,
    12,
    [0, 0],
  );
  addLighthouse(b, [lhX, lhBaseY + 0.22 * scale, lhZ], lhAngle + Math.PI, 0.94 * scale);

  // Two slender Mediterranean coastal cypresses framing the lighthouse keeper's cottage.
  for (const [i, [deg, rf, ch]] of (
    [
      [152, 0.86, 2.85 * scale],
      [147, 0.83, 2.25 * scale],
    ] as const
  ).entries()) {
    const rad = (deg * Math.PI) / 180;
    const r = islandShoreRadius(rad, unit) * rf;
    const cx = Math.sin(rad) * r;
    const cz = Math.cos(rad) * r;
    addCoastalCypress(b, [cx, islandBedHeight(cx, cz, unit) - 0.04, cz], ch, i + 1);
  }

  // Back-left rocky headland (~222 deg) cradling sculpted wind-swept coastal maritime pines.
  const pineSpots: readonly (readonly [deg: number, rFrac: number, h: number, lean: number])[] = [
    [224, 0.84, 3.65 * scale, 0.9],
    [238, 0.86, 2.95 * scale, 1.1],
    [208, 0.88, 2.75 * scale, 0.7],
    [118, 0.86, 2.55 * scale, 0.6],
    [262, 0.84, 2.45 * scale, 1.0],
  ];
  for (const [i, [deg, rf, h, lean]] of pineSpots.entries()) {
    const rad = (deg * Math.PI) / 180;
    const r = islandShoreRadius(rad, unit) * rf;
    const px = Math.sin(rad) * r;
    const pz = Math.cos(rad) * r;
    const py = islandBedHeight(px, pz, unit) - 0.04;
    addCoastalPine(b, [px, py, pz], h, lean, i + 1);
  }

  // Rounded coastal heather & rosemary shrubs tucked organically beside boulders and pine trunks.
  const shrubSpots: readonly (readonly [deg: number, rf: number, rad: number])[] = [
    [216, 0.85, 0.44 * scale],
    [232, 0.85, 0.4 * scale],
    [248, 0.86, 0.38 * scale],
    [160, 0.86, 0.42 * scale],
    [126, 0.86, 0.44 * scale],
    [108, 0.86, 0.36 * scale],
  ];
  for (const [i, [deg, rf, radSize]] of shrubSpots.entries()) {
    const rad = (deg * Math.PI) / 180;
    const r = islandShoreRadius(rad, unit) * rf;
    const sx = Math.sin(rad) * r;
    const sz = Math.cos(rad) * r;
    addCoastalShrub(b, [sx, islandBedHeight(sx, sz, unit) - 0.04, sz], radSize, i + 1);
  }

  // Tapered sun-bleached driftwood log with pebble cluster resting naturally on the sandy cove.
  const driftA = (322 * Math.PI) / 180;
  const driftR = islandShoreRadius(driftA, unit) * 0.94;
  const driftPos: Vec3 = [
    Math.sin(driftA) * driftR,
    ISLAND_WATER_Y + 0.16,
    Math.cos(driftA) * driftR,
  ];
  const driftFrame = makeFrame(driftPos, driftA + 1.1, [0, 0]);
  const logTimber = srgb(ISLAND_COLORS.timber);
  const logDark = srgb(ISLAND_COLORS.timberDark);
  const logSides = 6;
  const logLen = 0.72 * scale;
  const capBack = toWorld(driftFrame, 0, 0.07, -logLen);
  const capFront = toWorld(driftFrame, 0, 0.06, logLen);
  for (let i = 0; i < logSides; i++) {
    const a0 = (i / logSides) * Math.PI * 2;
    const a1 = ((i + 1) / logSides) * Math.PI * 2;
    const r0 = 0.125 * scale;
    const r1 = 0.08 * scale;
    const p00 = toWorld(driftFrame, Math.cos(a0) * r0, Math.sin(a0) * r0 + 0.07, -logLen);
    const p10 = toWorld(driftFrame, Math.cos(a1) * r0, Math.sin(a1) * r0 + 0.07, -logLen);
    const p01 = toWorld(driftFrame, Math.cos(a0) * r1, Math.sin(a0) * r1 + 0.06, logLen);
    const p11 = toWorld(driftFrame, Math.cos(a1) * r1, Math.sin(a1) * r1 + 0.06, logLen);
    b.addQuad(b.terrain, [p00, p10, p11, p01], i % 2 === 0 ? logTimber : logDark, [0, 0]);
    b.addTri(b.terrain, [capBack, p10, p00], logDark, [0, 0]);
    b.addTri(b.terrain, [capFront, p01, p11], logDark, [0, 0]);
  }
  addBoulder(
    b,
    b.terrain,
    toWorld(driftFrame, 0.32, -0.06, -0.25),
    0.24 * scale,
    0.15 * scale,
    0.2 * scale,
    0.4,
    91,
    [0, 0],
  );

  // Sculpted shoreline coastal boulders and half-submerged tidepool rocks (registering surf foam!).
  const boulderSpecs: readonly (readonly [
    deg: number,
    rFrac: number,
    rx: number,
    ry: number,
    rz: number,
    reef: boolean,
  ])[] = [
    [224, 0.98, 1.55, 0.95, 1.35, true],
    [238, 1.04, 1.15, 0.72, 1.05, true],
    [266, 0.99, 1.25, 0.68, 1.0, true],
    [280, 1.12, 0.95, 0.56, 0.85, true],
    [194, 1.02, 1.1, 0.62, 0.92, true],
    [154, 1.05, 1.2, 0.74, 1.0, true],
    [126, 1.04, 1.35, 0.82, 1.1, true],
    [108, 1.14, 0.92, 0.54, 0.8, true],
    [28, 1.04, 0.88, 0.44, 0.74, true],
    [332, 1.03, 0.98, 0.48, 0.82, true],
    [212, 0.89, 1.05, 0.62, 0.88, false],
    [146, 0.9, 0.95, 0.55, 0.85, false],
  ];
  for (const [i, [deg, rf, rx, ry, rz, reef]] of boulderSpecs.entries()) {
    const rad = (deg * Math.PI) / 180;
    const r = islandShoreRadius(rad, unit) * rf;
    const bx = Math.sin(rad) * r;
    const bz = Math.cos(rad) * r;
    const by = islandBedHeight(bx, bz, unit) - 0.24;
    addBoulder(
      b,
      b.terrain,
      [bx, by, bz],
      rx * scale,
      ry * scale,
      rz * scale,
      rad + i,
      i + 20,
      [0, 0],
    );
    if (reef) {
      b.reefs.push([bx, bz, Math.max(rx, rz) * scale * 0.92]);
    }
  }

  // Weathered timber jetty, stone stepping path & bobbing rowboat in the front-right turquoise cove.
  addJettyAndRowboat(b, unit, stageSide);

  // Tufted coastal grasses & sunny wildflowers dotting the sunlit meadow rim around the stage.
  for (let i = 0; i < 28; i++) {
    const deg = i * 13.1 + 7;
    if (deg > 42 && deg < 66) {
      continue;
    }
    const rad = (deg * Math.PI) / 180;
    const rf = 0.74 + 0.12 * plankHash(i, 929);
    const r = islandShoreRadius(rad, unit) * rf;
    const tx = Math.sin(rad) * r;
    const tz = Math.cos(rad) * r;
    const ty = islandBedHeight(tx, tz, unit);
    if (ty > ISLAND_WATER_Y + 0.24) {
      addCoastalTuft(b, [tx, ty, tz], i + 3);
    }
  }

  // Distant painterly rocky archipelago sea-stacks & graceful white-sailed sailboats on the sea.
  const distantIslets: readonly (readonly [
    deg: number,
    dist: number,
    rx: number,
    ry: number,
    rz: number,
  ])[] = [
    [172, 2.85 * unit, 2.6, 2.4, 2.1],
    [186, 3.15 * unit, 1.9, 1.65, 1.7],
    [252, 2.95 * unit, 2.4, 2.0, 2.0],
    [104, 3.05 * unit, 2.2, 1.85, 1.8],
  ];
  for (const [i, [deg, dist, rx, ry, rz]] of distantIslets.entries()) {
    const rad = (deg * Math.PI) / 180;
    const ix = Math.sin(rad) * dist;
    const iz = Math.cos(rad) * dist;
    addBoulder(b, b.terrain, [ix, ISLAND_WATER_Y - 0.55, iz], rx, ry, rz, rad, i + 70, [0, 0]);
    if (i % 2 === 0) {
      addBoulder(
        b,
        b.terrain,
        [ix + 1.4, ISLAND_WATER_Y - 0.65, iz - 0.8],
        rx * 0.55,
        ry * 0.52,
        rz * 0.55,
        rad + 1,
        i + 80,
        [0, 0],
      );
    }
  }

  // Two graceful distant sunlit sailboats gently rocking across the golden sea vista.
  const boat1A = (165 * Math.PI) / 180;
  addSailboat(
    b,
    [Math.sin(boat1A) * 2.05 * unit, ISLAND_WATER_Y + 0.04, Math.cos(boat1A) * 2.05 * unit],
    0.85,
    0.82,
    0.4,
  );
  const boat2A = (202 * Math.PI) / 180;
  addSailboat(
    b,
    [Math.sin(boat2A) * 2.35 * unit, ISLAND_WATER_Y + 0.04, Math.cos(boat2A) * 2.35 * unit],
    -0.75,
    0.72,
    2.6,
  );

  const sunLen = Math.hypot(...SUN_DIRECTION) || 1;
  const sun: Vec3 = [
    SUN_DIRECTION[0] / sunLen,
    SUN_DIRECTION[1] / sunLen,
    SUN_DIRECTION[2] / sunLen,
  ];
  return {
    terrain: packIslandTris(b.terrain, true, sun, b.warmSources),
    landmarks: packIslandTris(b.landmarks, true, sun, b.warmSources),
    landmarkLights: packIslandTris(b.landmarkLights, false, sun, b.warmSources),
    solidLights: packIslandTris(b.solidLights, false, sun, b.warmSources),
    floating: packFloatingTris(b.floatingTris, sun, b.warmSources),
    landmarkGlows: b.landmarkGlows,
    solidGlows: b.solidGlows,
    reefs: b.reefs,
  };
}

const ISLAND_CUTAWAY_VERTEX = /* glsl */ `
attribute vec2 anchor;
uniform vec2 uCameraDirection;
uniform float uCutaway;
varying vec3 vColor;
void main() {
  vColor = color;
  if (dot(normalize(anchor), uCameraDirection) > uCutaway) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const ISLAND_PLAIN_VERTEX = /* glsl */ `
varying vec3 vColor;
void main() {
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const ISLAND_FLOATING_VERTEX = /* glsl */ `
attribute vec4 pivot;
uniform float uTime;
varying vec3 vColor;
void main() {
  vColor = color;
  float phase = pivot.w;
  float bob = sin(uTime * 1.45 + phase) * 0.048;
  float roll = sin(uTime * 1.15 + phase * 1.7) * 0.052;
  float pitch = cos(uTime * 1.32 + phase * 0.9) * 0.036;

  vec3 rel = position - pivot.xyz;
  float cr = cos(roll);
  float sr = sin(roll);
  vec3 r1 = vec3(rel.x * cr - rel.y * sr, rel.x * sr + rel.y * cr, rel.z);
  float cp = cos(pitch);
  float sp = sin(pitch);
  vec3 r2 = vec3(r1.x, r1.y * cp - r1.z * sp, r1.y * sp + r1.z * cp);

  vec3 worldPos = pivot.xyz + r2 + vec3(0.0, bob, 0.0);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(worldPos, 1.0);
}
`;

const ISLAND_COLOR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

const ISLAND_GLOW_VERTEX = /* glsl */ `
attribute vec2 anchor;
attribute float glow;
attribute vec3 glowColor;
attribute float pulse;
uniform vec2 uCameraDirection;
uniform float uCutaway;
uniform float uUseCutaway;
uniform float uPixels;
uniform float uTime;
varying vec3 vGlowColor;
void main() {
  if (uUseCutaway > 0.5 && dot(normalize(anchor), uCameraDirection) > uCutaway) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(2.0 * glow * projectionMatrix[1][1] * uPixels * 0.5 / max(-view.z, 0.2), 1.0, 256.0);
  float dist = length(view.xyz);
  view.xyz *= 1.0 - min(glow * 0.5, max(dist - 0.2, 0.0)) / max(dist, 0.2);
  gl_Position = projectionMatrix * view;
  float shimmer = pulse > 0.0 ? 0.84 + 0.16 * sin(uTime * pulse + position.x * 2.1 + position.z * 3.3) : 1.0;
  vGlowColor = glowColor * shimmer;
}
`;

const ISLAND_GLOW_FRAGMENT = /* glsl */ `
varying vec3 vGlowColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float light = exp(-5.0 * d * d) * (1.0 - smoothstep(0.78, 1.0, d));
  gl_FragColor = vec4(vGlowColor * light, 1.0);
  #include <colorspace_fragment>
}
`;

/** Builds a BufferGeometry from a packed {@link IslandMesh}. */
function islandGeometry(mesh: IslandMesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('color', new BufferAttribute(mesh.colors, 3));
  geometry.setAttribute('anchor', new BufferAttribute(mesh.anchors, 2));
  return geometry;
}

/** Creates a vertex-color shader material with optional cutaway for tall island landmarks. */
function islandMaterial(cutaway: boolean): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: cutaway ? ISLAND_CUTAWAY_VERTEX : ISLAND_PLAIN_VERTEX,
    fragmentShader: ISLAND_COLOR_FRAGMENT,
    vertexColors: true,
    uniforms: cutaway
      ? {
          uCameraDirection: { value: new Vector2(0, 1) },
          uCutaway: { value: 2 },
        }
      : {},
  });
  material.allowOverride = false;
  return material;
}

/** Creates the GPU-bobbing mesh for the moored rowboat and distant sailboats. */
function createFloatingMesh(mesh: FloatingMesh): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('color', new BufferAttribute(mesh.colors, 3));
  geometry.setAttribute('pivot', new BufferAttribute(mesh.pivots, 4));
  const material = new ShaderMaterial({
    vertexShader: ISLAND_FLOATING_VERTEX,
    fragmentShader: ISLAND_COLOR_FRAGMENT,
    vertexColors: true,
    uniforms: { uTime: { value: 0 } },
  });
  material.allowOverride = false;
  const result = new Mesh(geometry, material);
  result.name = 'island-boats';
  return result;
}

/** Creates an additive glow halo points object for the island lighthouse and pier lanterns. */
function createIslandGlows(glows: readonly IslandGlow[], cutaway: boolean, name: string): Points {
  const positions = new Float32Array(glows.length * 3);
  const anchors = new Float32Array(glows.length * 2);
  const sizes = new Float32Array(glows.length);
  const colors = new Float32Array(glows.length * 3);
  const pulses = new Float32Array(glows.length);

  for (const [i, item] of glows.entries()) {
    positions.set(item.center, i * 3);
    anchors.set(item.anchor ?? [0, 1], i * 2);
    sizes[i] = item.radius;
    colors.set(item.color, i * 3);
    pulses[i] = item.pulse;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('anchor', new BufferAttribute(anchors, 2));
  geometry.setAttribute('glow', new BufferAttribute(sizes, 1));
  geometry.setAttribute('glowColor', new BufferAttribute(colors, 3));
  geometry.setAttribute('pulse', new BufferAttribute(pulses, 1));

  const material = new ShaderMaterial({
    vertexShader: ISLAND_GLOW_VERTEX,
    fragmentShader: ISLAND_GLOW_FRAGMENT,
    uniforms: {
      uCameraDirection: { value: new Vector2(0, 1) },
      uCutaway: { value: 2 },
      uUseCutaway: { value: cutaway ? 1 : 0 },
      uPixels: { value: 900 },
      uTime: { value: 0 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = new Points(geometry, material);
  points.name = name;
  return points;
}

/** The cutaway direction and cosine limit of tall island landmarks for one camera. */
interface IslandCutaway {
  /** Unit horizontal direction from island center to camera `(x, z)`. */
  readonly direction: readonly [number, number];
  /** Cosine limit above which tall outer landmarks drop out; 2 cuts nothing. */
  readonly limit: number;
}

/**
 * Calculates the gentle cutaway for tall outer island landmarks (lighthouse and coastal pines) so
 * low rear camera orbits stay unobstructed while the island landmass and ocean remain 360 degrees
 * solid (design 4.5).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param camera The camera world position.
 * @returns The horizontal camera direction and cosine cutaway limit.
 */
function islandCutaway(stageSide: number, camera: Vec3): IslandCutaway {
  const unit = islandUnit(stageSide);
  const distance = Math.hypot(camera[0], camera[2]);
  const radius = ISLAND.cutawayRadius * unit;
  const open = smoothstep((distance / radius - 0.85) / 0.15);
  const limit = 2 + (Math.cos(ISLAND.cutawayAngle) - 2) * open;
  return { direction: distance > 0 ? [camera[0] / distance, camera[2] / distance] : [0, 1], limit };
}

/**
 * Creates the sunlit small island venue around a stage (design 4.5): golden-hour coastal sky dome,
 * ultra-realistic stylized turquoise-to-sapphire ocean water, sculpted low-poly sandy cove and
 * rocky headlands, coastal lighthouse and keeper's cottage, wind-swept maritime pines, weathered
 * timber jetty with bobbing rowboat, stage-edge maritime lanterns, distant islets, and gliding
 * seabirds.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tier The initial quality tier.
 * @returns A group holding every object of the island scene.
 */
export function createIsland(stageSide: number, tier: QualityTier): Group {
  const data = buildIsland(stageSide);

  const sky = createIslandSky();
  const ocean = createIslandOcean(stageSide, tier, data.reefs);
  const terrain = new Mesh(islandGeometry(data.terrain), islandMaterial(false));
  terrain.name = 'island-terrain';
  const landmarks = new Mesh(islandGeometry(data.landmarks), islandMaterial(true));
  landmarks.name = 'island-landmarks';
  const landmarkLights = new Mesh(islandGeometry(data.landmarkLights), islandMaterial(true));
  landmarkLights.name = 'island-landmark-lights';
  const solidLights = new Mesh(islandGeometry(data.solidLights), islandMaterial(false));
  solidLights.name = 'island-solid-lights';
  const boats = createFloatingMesh(data.floating);
  const landmarkGlows = createIslandGlows(data.landmarkGlows, true, 'island-landmark-glows');
  const solidGlows = createIslandGlows(data.solidGlows, false, 'island-solid-glows');
  const seabirds = createSeabirds(stageSide);

  return new Group().add(
    sky,
    terrain,
    landmarks,
    landmarkLights,
    solidLights,
    boats,
    ocean,
    landmarkGlows,
    solidGlows,
    seabirds,
  );
}

/**
 * Updates the small island scene for one frame: ocean swells and caustics, smooth far-plane
 * horizon blend, bobbing boats, soaring seabirds, tall-landmark cutaway, and lantern glow pulses.
 *
 * @param island The group of {@link createIsland}.
 * @param stageSide The stage side `S`, in meters.
 * @param camera The camera position.
 * @param farPlane The active camera far clip distance, in meters.
 * @param pixels The drawing buffer height, in pixels.
 * @param timeSec The effect time, in seconds (0 with reduced motion).
 */
export function setIslandFrame(
  island: Group,
  stageSide: number,
  camera: Vector3,
  farPlane: number,
  pixels: number,
  timeSec: number,
): void {
  const { direction, limit } = islandCutaway(stageSide, [camera.x, camera.y, camera.z]);
  for (const child of island.children) {
    if (
      !(child instanceof Mesh || child instanceof Points) ||
      !(child.material instanceof ShaderMaterial)
    ) {
      continue;
    }
    const uniforms = child.material.uniforms;
    const camDir = uniforms['uCameraDirection']?.value;
    if (camDir instanceof Vector2) {
      camDir.set(...direction);
    }
    const cutaway = uniforms['uCutaway'];
    if (cutaway) {
      cutaway.value = limit;
    }
    const height = uniforms['uPixels'];
    if (height) {
      height.value = pixels;
    }
    const time = uniforms['uTime'];
    if (time) {
      time.value = timeSec;
    }
    const far = uniforms['uFarDist'];
    if (far) {
      far.value = farPlane;
    }
  }
}

/**
 * Updates the island ocean tessellation for a new quality tier (design 2.6).
 *
 * @param island The group of {@link createIsland}.
 * @param stageSide The stage side `S`, in meters.
 * @param tier The quality tier.
 */
export function setIslandTier(island: Group, stageSide: number, tier: QualityTier): void {
  for (const child of island.children) {
    if (child instanceof Mesh && child.name === 'island-ocean') {
      setIslandOceanTier(child, stageSide, tier);
    }
  }
}
