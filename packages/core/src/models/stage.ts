import { MathUtils, Quaternion, Vector3 } from 'three';
import { SCENE_COLORS } from './colors.ts';
import { toQuat, toVec3 } from './tuples.ts';
import type { Vec3 } from './tuples.ts';
import { MeshBuilder, applyTransform, transform } from './mesh.ts';
import type { MeshData, Rgb, Transform } from './mesh.ts';
import { pianoSheetCorners } from './instruments/piano.ts';
import type { ModelCache } from './model-cache.ts';
import { box, cylinder, quad } from './primitives.ts';
import type { SceneLayout } from './layout.ts';
import { STAGE_COLORS, addDesk, deskSheetCorners, standSheetCorners } from './props.ts';

/** In meters (design 4.5). The floor is at y = -STAGE_THICKNESS. */
export const STAGE_THICKNESS = 0.4;

/** In meters. */
export const PLANK_WIDTH = 0.14;

/** In meters. */
export const PLANK_LINE_WIDTH = 0.012;

/** In meters. */
export const PLANK_LENGTH = { min: 0.9, extra: 1.2 } as const;

/** The largest tone factor around the mean plank color. */
export const PLANK_TONE = 0.2;

/**
 * The share of the stage side cut from each corner (design 4.5). The demo footprints allow up to
 * 0.115 while keeping 0.3 m from the cut (`models/layout-scene.ts`).
 */
export const STAGE_CORNER_CUT = 0.1;

/** Design 4.5, in meters from the outline. */
export const STAGE_LIP = {
  width: 0.1,
  height: 0.045,
  drop: 0.06,
} as const;

/** Pairs of `[inset from outline, height above stage top]`, in meters. */
const LIP_PROFILE: readonly (readonly [number, number])[] = [
  [0, -STAGE_LIP.drop],
  [0, STAGE_LIP.height - 0.02],
  [0.02, STAGE_LIP.height],
  [0.065, STAGE_LIP.height],
  [STAGE_LIP.width, 0],
];

/** `[x, z]` on the stage top. */
export type FloorPoint = readonly [number, number];

/** Counterclockwise from above: front, right, back, and left sides, each followed by its corner cut. */
function octagon(half: number, cut: number): FloorPoint[] {
  const h = half;
  const c = cut;
  return [
    [-h + c, h],
    [h - c, h],
    [h, h - c],
    [h, -h + c],
    [h - c, -h],
    [-h + c, -h],
    [-h, -h + c],
    [-h, h - c],
  ];
}

export function stageOutline(side: number, inset = 0): FloorPoint[] {
  return insetOctagon(side / 2, STAGE_CORNER_CUT * side, inset);
}

function insetOctagon(half: number, cut: number, inset: number): FloorPoint[] {
  return octagon(half - inset, cut - (2 - Math.SQRT2) * inset);
}

function moved(points: readonly FloorPoint[], x: number, z: number): FloorPoint[] {
  return points.map(([px, pz]) => [px + x, pz + z]);
}

/** Tests whether `(x, z)` from the stage center keeps `margin` from all eight edges (design 4.5). */
export function keepsStageMargin(x: number, z: number, side: number, margin: number): boolean {
  const half = side / 2;
  return (
    Math.abs(x) <= half - margin + 1e-9 &&
    Math.abs(z) <= half - margin + 1e-9 &&
    Math.abs(x) + Math.abs(z) <= 2 * half - STAGE_CORNER_CUT * side - margin * Math.SQRT2 + 1e-9
  );
}

const SKIRT = { panel: 0.5, groove: 0.03 } as const;

/** The distance from the front edge of the stage to the podium center with no piano, in meters (design 4.5). */
export const PODIUM_FROM_FRONT = 1.0;

/** Width, height, and depth in meters (design 4.5). */
export const PODIUM_SIZE: Vec3 = [1.05, 0.35, 1.05];

const PODIUM_PLATE = 0.04;

/** Design 4.5, in meters. */
export const PODIUM_TRIM = {
  cut: 0.1,
  overhang: 0.02,
  topFrame: 0.07,
  groove: 0.012,
  sideFrame: 0.05,
  panelOut: 0.003,
} as const;

/** Design 4.5, in meters and radians. */
export const CONDUCTOR_STAND = {
  deskWidth: 0.6,
  deskDepth: 0.45,
  /** Above the podium top. At 1.10 m, the desk stood above the bear shoulders. */
  deskHeight: 0.8,
  tilt: 30 * MathUtils.DEG2RAD,
  /**
   * In front of the podium center (-z), keeping 8 cm from the podium front. At 0.35 m, the bear
   * belly went through the score; at 0.6 m, the base stood 4.5 cm inside the podium.
   */
  forward: 0.73,
  baseRadius: 0.12,
} as const;

/** Gives a stateless hash from 0 to 1. */
export function plankHash(a: number, b: number): number {
  let h = Math.imul(a + 0x9e37, 0x85ebca6b) ^ Math.imul(b + 0x7f4a, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** In linear values. */
export function plankColor(row: number, index: number): Rgb {
  const tone = 1 + PLANK_TONE * (2 * plankHash(row, index) - 1);
  const [r, g, b] = STAGE_COLORS.plank;
  return [r * tone, g * tone, b * tone];
}

/** Clips a convex polygon to `nx * x + nz * z <= limit`. */
function clipHalfPlane(
  points: readonly FloorPoint[],
  nx: number,
  nz: number,
  limit: number,
): FloorPoint[] {
  const out: FloorPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i] ?? [0, 0];
    const b = points[(i + 1) % points.length] ?? [0, 0];
    const da = nx * a[0] + nz * a[1] - limit;
    const db = nx * b[0] + nz * b[1] - limit;
    if (da <= 0) {
      out.push(a);
    }
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

interface PlankArea {
  readonly half: number;
  readonly diagonal: number;
}

function addTopPiece(
  builder: MeshBuilder,
  rect: readonly [number, number, number, number],
  area: PlankArea,
  color: Rgb,
): void {
  const [x0, x1, z0, z1] = rect;
  let points: FloorPoint[] = [
    [x0, z0],
    [x0, z1],
    [x1, z1],
    [x1, z0],
  ];
  for (const [nx, nz, limit] of [
    [1, 0, area.half],
    [-1, 0, area.half],
    [0, 1, area.half],
    [0, -1, area.half],
    [1, 1, area.diagonal],
    [1, -1, area.diagonal],
    [-1, 1, area.diagonal],
    [-1, -1, area.diagonal],
  ] as const) {
    points = clipHalfPlane(points, nx, nz, limit);
  }

  const first = points[0];
  let doubleArea = 0;
  for (let i = 0; i < points.length; i++) {
    const [ax, az] = points[i] ?? [0, 0];
    const [bx, bz] = points[(i + 1) % points.length] ?? [0, 0];
    doubleArea += ax * bz - bx * az;
  }
  if (!first || points.length < 3 || Math.abs(doubleArea) < 1e-12) {
    return;
  }
  const corners: number[] = [];
  for (let i = 1; i + 1 < points.length; i++) {
    const b = points[i] ?? first;
    const c = points[i + 1] ?? first;
    corners.push(first[0], 0, first[1], b[0], 0, b[1], c[0], 0, c[1]);
  }
  builder.add(corners, { color });
}

function addSkirt(builder: MeshBuilder, from: FloorPoint, to: FloorPoint): void {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const at = (d: number, y: number): Vec3 => [
    from[0] + ((to[0] - from[0]) * d) / length,
    y,
    from[1] + ((to[1] - from[1]) * d) / length,
  ];
  const bottom = -STAGE_THICKNESS;
  const top = -STAGE_LIP.drop;
  const step = SKIRT.panel + SKIRT.groove;
  for (let d = 0; d < length - 1e-9; d += step) {
    const panelEnd = Math.min(d + SKIRT.panel, length);
    builder.add(quad(at(d, bottom), at(panelEnd, bottom), at(panelEnd, top), at(d, top)), {
      color: STAGE_COLORS.skirt,
    });
    const grooveEnd = Math.min(d + step, length);
    if (grooveEnd > panelEnd) {
      builder.add(
        quad(at(panelEnd, bottom), at(grooveEnd, bottom), at(grooveEnd, top), at(panelEnd, top)),
        { color: STAGE_COLORS.groove },
      );
    }
  }
}

export interface Ring {
  /** In the order of {@link octagon}. */
  readonly points: readonly FloorPoint[];
  readonly y: number;
}

export function addBand(builder: MeshBuilder, from: Ring, to: Ring, color: Rgb): void {
  const count = from.points.length;
  const corners: number[] = [];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const a = from.points[i] ?? [0, 0];
    const b = from.points[j] ?? [0, 0];
    const c = to.points[j] ?? [0, 0];
    const d = to.points[i] ?? [0, 0];
    corners.push(
      ...quad([a[0], from.y, a[1]], [b[0], from.y, b[1]], [c[0], to.y, c[1]], [d[0], to.y, d[1]]),
    );
  }
  builder.add(corners, { color });
}

export function addCap(
  builder: MeshBuilder,
  points: readonly FloorPoint[],
  y: number,
  up: boolean,
  color: Rgb,
): void {
  const [ax, az] = points[0] ?? [0, 0];
  const corners: number[] = [];
  for (let i = 1; i + 1 < points.length; i++) {
    const [bx, bz] = points[up ? i : i + 1] ?? [0, 0];
    const [cx, cz] = points[up ? i + 1 : i] ?? [0, 0];
    corners.push(ax, y, az, bx, y, bz, cx, y, cz);
  }
  builder.add(corners, { color });
}

function addSlab(builder: MeshBuilder, side: number): void {
  const outline = stageOutline(side);
  for (let i = 0; i < outline.length; i++) {
    addSkirt(builder, outline[i] ?? [0, 0], outline[(i + 1) % outline.length] ?? [0, 0]);
  }
  addCap(builder, outline, -STAGE_THICKNESS, false, STAGE_COLORS.skirt);

  for (let k = 0; k + 1 < LIP_PROFILE.length; k++) {
    const [d0, y0] = LIP_PROFILE[k] ?? [0, 0];
    const [d1, y1] = LIP_PROFILE[k + 1] ?? [0, 0];
    addBand(
      builder,
      { points: stageOutline(side, d0), y: y0 },
      { points: stageOutline(side, d1), y: y1 },
      STAGE_COLORS.nosing,
    );
  }
}

function addPlanks(builder: MeshBuilder, side: number): void {
  const inner = side / 2 - STAGE_LIP.width;
  const [corner] = stageOutline(side, STAGE_LIP.width);
  const area: PlankArea = {
    half: inner,
    diagonal: Math.abs(corner?.[0] ?? 0) + Math.abs(corner?.[1] ?? 0),
  };
  const half = PLANK_LINE_WIDTH / 2;
  const rows = Math.ceil((2 * inner) / PLANK_WIDTH - 1e-9);
  for (let row = 0; row < rows; row++) {
    const z0 = -inner + row * PLANK_WIDTH;
    const z1 = Math.min(z0 + PLANK_WIDTH, inner);
    const isLast = row === rows - 1;
    const plankZ0 = row === 0 ? z0 : z0 + half;
    const plankZ1 = isLast ? z1 : z1 - half;
    if (!isLast) {
      addTopPiece(builder, [-inner, inner, plankZ1, z1 + half], area, STAGE_COLORS.seam);
    }
    let x0 = -inner - plankHash(row, -1) * (PLANK_LENGTH.min + PLANK_LENGTH.extra);
    for (let index = 0; x0 < inner - 1e-9; index++) {
      const x1 = x0 + PLANK_LENGTH.min + PLANK_LENGTH.extra * plankHash(row, index);
      const left = Math.max(x0, -inner);
      const right = Math.min(x1, inner);
      const plankLeft = x0 <= -inner ? left : left + half;
      const plankRight = x1 >= inner ? right : right - half;
      if (plankRight > plankLeft) {
        const rect = [plankLeft, plankRight, plankZ0, plankZ1] as const;
        addTopPiece(builder, rect, area, plankColor(row, index));
      }
      if (x1 < inner) {
        const rect = [plankRight, x1 + half, plankZ0, plankZ1] as const;
        addTopPiece(builder, rect, area, STAGE_COLORS.seam);
      }
      x0 = x1;
    }
  }
}

function addPodium(builder: MeshBuilder, podium: Vec3, stand = true): void {
  const [px, , pz] = podium;
  const [w, h] = PODIUM_SIZE;
  const trim = PODIUM_TRIM;
  const plate = PODIUM_PLATE;
  const body = h - plate;

  const bodyOutline = moved(insetOctagon(w / 2, trim.cut, trim.overhang), px, pz);
  addBand(
    builder,
    { points: bodyOutline, y: 0 },
    { points: bodyOutline, y: body },
    STAGE_COLORS.podium,
  );

  for (let i = 0; i < bodyOutline.length; i += 2) {
    const [ax, az] = bodyOutline[i] ?? [0, 0];
    const [bx, bz] = bodyOutline[i + 1] ?? [0, 0];
    const length = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
    const at = (along: number, y: number): Vec3 => [
      ax + ux * along - uz * trim.panelOut,
      y,
      az + uz * along + ux * trim.panelOut,
    ];
    const [from, to] = [trim.sideFrame, length - trim.sideFrame];
    const [low, high] = [trim.sideFrame, body - trim.sideFrame];
    builder.add(quad(at(from, low), at(to, low), at(to, high), at(from, high)), {
      color: STAGE_COLORS.podiumPanel,
    });
  }

  const plateOutline = moved(octagon(w / 2, trim.cut), px, pz);
  addBand(
    builder,
    { points: plateOutline, y: body },
    { points: plateOutline, y: h },
    STAGE_COLORS.podiumTop,
  );
  addCap(builder, plateOutline, body, false, STAGE_COLORS.podiumTop);
  const frameInner = moved(insetOctagon(w / 2, trim.cut, trim.topFrame), px, pz);
  const panel = moved(insetOctagon(w / 2, trim.cut, trim.topFrame + trim.groove), px, pz);
  addBand(
    builder,
    { points: plateOutline, y: h },
    { points: frameInner, y: h },
    STAGE_COLORS.podiumTop,
  );
  addBand(builder, { points: frameInner, y: h }, { points: panel, y: h }, STAGE_COLORS.seam);
  addCap(builder, panel, h, true, STAGE_COLORS.podiumTopPanel);

  if (!stand) {
    return;
  }

  const desk = CONDUCTOR_STAND;
  const top = h;
  const z = pz - desk.forward;
  const color = SCENE_COLORS.stand;
  const post = top + desk.deskHeight;
  builder.add(cylinder(desk.baseRadius, desk.baseRadius, 0.02, 6), {
    color,
    at: transform([px, 0, z]),
  });
  builder.add(box(0.025, post, 0.025), { color, at: transform([px, post / 2, z]) });
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -desk.tilt);
  const deskCenter = new Vector3(px, top + desk.deskHeight, z);
  addDesk(
    builder,
    box(desk.deskWidth, desk.deskDepth, 0.015),
    transform(toVec3(deskCenter), toQuat(tilt)),
  );
  const lift = new Vector3(0, 0, SCORE_PAGE.lift).applyQuaternion(tilt);
  for (const sign of [-1, 1]) {
    const page = box(2 * SCORE_PAGE.halfWidth, 2 * SCORE_PAGE.halfHeight, SCORE_PAGE.thickness);
    const center = new Vector3((sign * desk.deskWidth) / 4, 0, 0).add(lift).add(deskCenter);
    builder.add(page, {
      color: SCENE_COLORS.sheet,
      at: transform(toVec3(center), toQuat(tilt)),
    });
  }
}

/** In meters (design 4.5). */
const SCORE_PAGE = {
  halfWidth: CONDUCTOR_STAND.deskWidth / 4 - 0.015,
  halfHeight: CONDUCTOR_STAND.deskDepth / 2 - 0.03,
  thickness: 0.004,
  lift: 0.0095,
} as const;

function stagePlace(position: Vec3, facing: number): Transform {
  return transform(
    position,
    toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), facing)),
  );
}

/**
 * Gives the music sheet quads of a layout as 12 numbers for each sheet in {@link deskSheetCorners}
 * order (design 4.5).
 */
export function buildSheets(layout: SceneLayout, models: ModelCache): Float32Array {
  const corners: number[] = [];
  for (const at of layout.stands) {
    const place = stagePlace(at.position, at.facing);
    for (const corner of standSheetCorners(at.deskHeight)) {
      corners.push(...applyTransform(place, corner));
    }
  }
  for (const { cast, position, facing } of layout.players) {
    if (cast.instrument !== 'piano') {
      continue;
    }
    const model = models.get(cast.species, cast.instrument, cast.kettles, cast.support);
    const piano = model.pieces.find((placed) => placed.piece.bone === 'instrument');
    if (!piano) {
      continue;
    }
    const place = stagePlace(position, facing);
    for (const corner of pianoSheetCorners()) {
      corners.push(...applyTransform(place, applyTransform(piano.at, corner)));
    }
  }
  if (layout.conductor) {
    const desk = CONDUCTOR_STAND;
    const [px, , pz] = layout.podium;
    const deskCenter: Vec3 = [px, PODIUM_SIZE[1] + desk.deskHeight, pz - desk.forward];
    for (const sign of [-1, 1]) {
      const page = deskSheetCorners(deskCenter, desk.tilt, {
        middle: [(sign * desk.deskWidth) / 4, 0, SCORE_PAGE.lift + SCORE_PAGE.thickness / 2],
        halfWidth: SCORE_PAGE.halfWidth,
        halfHeight: SCORE_PAGE.halfHeight,
      });
      corners.push(...page.flat());
    }
  }
  return new Float32Array(corners);
}

/** The venue-supplied top and edge of the stage; the outline, y = 0 top, and podium stay fixed (design 4.5). */
export interface StageParts {
  readonly addTop: (builder: MeshBuilder, side: number) => void;
  /** Must stay inside the outline and within {@link STAGE_EDGE_ROOM} so it touches no player or prop. */
  readonly addEdge: (builder: MeshBuilder, side: number) => void;
}

/** In meters (`EDGE_MARGIN` of `models/layout-scene.ts`). */
export const STAGE_EDGE_ROOM = 0.3;

export const WALNUT_PARTS: StageParts = { addTop: addPlanks, addEdge: addSlab };

/**
 * Builds the static stage mesh centered on the origin at y = 0 with +z toward the audience
 * (design 4.2, 4.4, 4.5). Pass `null` for `podium` in a chamber group.
 */
export function buildStage(
  stageSide: number,
  podium: Vec3 | null,
  parts: StageParts = WALNUT_PARTS,
): MeshData {
  const builder = new MeshBuilder();
  parts.addEdge(builder, stageSide);
  parts.addTop(builder, stageSide);
  if (podium) {
    addPodium(builder, podium);
  }
  return builder.build();
}

/** Builds the podium at the origin with its bottom at y = 0 (design 4.5). */
export function buildPodium(stand = true): MeshData {
  const builder = new MeshBuilder();
  addPodium(builder, [0, 0, 0], stand);
  return builder.build();
}
