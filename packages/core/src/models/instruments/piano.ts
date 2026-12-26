import { MathUtils, Quaternion, Vector3 } from 'three';
import { INSTRUMENT_COLORS } from '../colors.ts';
import { toQuat, toVec3 } from '../tuples.ts';
import type { Vec3 } from '../tuples.ts';
import { MeshBuilder, transform } from '../mesh.ts';
import type { MeshData } from '../mesh.ts';
import { box, lathe, plate, prism, quad } from '../primitives.ts';
import type { OutlinePoint, ProfilePoint } from '../primitives.ts';
import { PieceBuilder, hold, pieceSize, placeCorners } from './piece.ts';
import type { InstrumentModel, KeyTurn } from './types.ts';

/**
 * The lift of the case, keys, lid, desk, and lyre bar over the floor, in meters before
 * {@link PIANO_SCALE} (design 4.6). With no lift at scale 1.24, the forearms of the polar bear
 * sloped 35° to 38° down to the keys. With this lift, they slope 4° to 10°, and the lid hides less
 * of the players behind it than a larger scale.
 */
const PIANO_LIFT = 0.17;

/**
 * In meters before {@link PIANO_SCALE} (design 4.6). The origin is on the floor below the middle
 * of the front edge of the keys. The player sits at +z, the case runs to -z, and the lowest key
 * is at -x.
 */
export const PIANO = {
  keyboardWidth: 1.24,
  keyTop: 0.7 + PIANO_LIFT,
  whiteKeyLength: 0.15,
  blackKeyLength: 0.09,
  whiteKeyGap: 0.001,
  /** Keeps the key slip 2 cm in front of the key bed so the key bed does not flash through. */
  keyOverhang: 0.017,
  keyDip: 0.01,
  /** The distance of the balance rail behind the front edge of the white keys. */
  balanceRail: 0.25,
  /** A0 to C8. */
  keys: [21, 108],
  caseWidth: 1.4,
  caseBottom: 0.62 + PIANO_LIFT,
  caseTop: 0.95 + PIANO_LIFT,
  /**
   * The angle of the short prop stick. At 25°, both hippos behind the piano show over the lid in
   * `bach-bwv1050` at 20 s. At 35°, the lid hides the face of the right hippo up to its ears.
   */
  lidAngle: 25 * MathUtils.DEG2RAD,
} as const;

/**
 * Scales the piano around its origin. A larger scale hides the hippos behind it in `bach-bwv1050`
 * at 20 s: with no lift and the lid at 35°, 1.30 hides their eyes and 1.36 hides all but their
 * ears.
 */
export const PIANO_SCALE = 1.16;

/**
 * The distance of the front of the keys in front of the floor point of the pianist, in head
 * heights `H`, before a further 0.05 m (design 4.6). At 0.9 H, the left shoulder folds up to 3
 * more faces. At 1.05 H or 1.1 H, only 89% or 72% of `bach-bwv1050` targets lie within 5 mm (99%
 * at 1.0 H).
 */
export const PIANO_FRONT_H = 1.0;

/**
 * Design 4.5. `pad`, `apron`, and `foot` are shares of the seat height. The other sizes are in
 * meters.
 */
export const PIANO_BENCH = {
  width: 0.75,
  depth: 0.35,
  /**
   * The least depth of the bench under a body, in meters, so the round haunch of the polar bear
   * stays supported above the 0.15 m fit zone without reaching forward into the sloped thighs.
   */
  bodyDepth: 0.32,
  pad: 0.26,
  apron: 0.1,
  foot: 0.12,
  /** The width of a leg at its top. It tapers to 0.8 of it at the foot. */
  leg: 0.065,
  inset: 0.015,
} as const;

type PianoPedal = 'soft' | 'sostenuto' | 'damper';

/** In meters before {@link PIANO_SCALE} (design 4.6). */
export const PIANO_PEDALS = {
  x: { soft: -0.072, sostenuto: 0, damper: 0.072 },
  tipZ: -0.05,
  length: 0.12,
  plateWidth: 0.045,
  plateLength: 0.07,
  shankWidth: 0.028,
  top: 0.06,
  thickness: 0.012,
  travel: 0.023,
  box: { width: 0.216, depth: 0.079, bottom: 0.015, top: 0.105 },
  bar: { width: 0.305, height: 0.05, depth: 0.06 },
  /** The soft and damper rods run inside the posts, so they are not drawn. */
  post: { boxX: 0.085, barX: 0.12, width: 0.045, depth: 0.03, rodRadius: 0.005, lift: 0.002 },
  brace: { x: 0.06, back: 0.45, radius: 0.008 },
} as const;

/** Pitch classes of the black keys in an octave from C. */
export const BLACK_KEYS: ReadonlySet<number> = new Set([1, 3, 6, 8, 10]);

/** In the piano axes (design 4.6): 1.4 m wide and 2.0 m long from the front of the keys. */
const CASE_PLAN = {
  front: -0.17,
  side: PIANO.caseWidth / 2,
  trebleEnd: -0.42,
  bassEnd: -1.5,
  curve: [
    [0.7, -0.42],
    [0.66, -0.62],
    [0.55, -0.82],
    [0.42, -1.02],
    [0.33, -1.22],
    [0.27, -1.42],
    [0.22, -1.62],
    [0.15, -1.8],
    [0.02, -1.93],
    [-0.2, -2.0],
    [-0.44, -1.97],
    [-0.61, -1.85],
    [-0.69, -1.68],
    [-0.7, -1.5],
  ],
  steps: 3,
} as const;

/** The point around which the outlines of the case are star-shaped. */
const CASE_CENTER: OutlinePoint = [-0.1, -1.0];

/** Returns a uniform Catmull-Rom curve through `points` (at least 2). */
function smoothCurve(
  points: readonly OutlinePoint[],
  before: OutlinePoint,
  after: OutlinePoint,
  steps: number,
): OutlinePoint[] {
  const all = [before, ...points, after];
  const out: OutlinePoint[] = [];
  for (let i = 1; i + 2 < all.length; i++) {
    const p0 = all[i - 1] ?? [0, 0];
    const p1 = all[i] ?? [0, 0];
    const p2 = all[i + 1] ?? [0, 0];
    const p3 = all[i + 2] ?? [0, 0];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const at = (k: 0 | 1): number =>
        0.5 *
        (2 * p1[k] +
          (p2[k] - p0[k]) * t +
          (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t +
          (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t);
      out.push([at(0), at(1)]);
    }
  }
  const last = points.at(-1);
  if (last) {
    out.push(last);
  }
  return out;
}

/**
 * The outline of the rim around {@link CASE_CENTER}, counterclockwise from +y. The last edge is the
 * front.
 */
const CASE_OUTLINE: readonly OutlinePoint[] = (() => {
  const plan = CASE_PLAN;
  const curve = smoothCurve(
    plan.curve,
    [plan.side, plan.trebleEnd + 0.2],
    [-plan.side, plan.bassEnd + 0.2],
    plan.steps,
  );
  const points: OutlinePoint[] = [[plan.side, plan.front], ...curve, [-plan.side, plan.front]];
  return points.map(([x, z]): OutlinePoint => [x - CASE_CENTER[0], z - CASE_CENTER[1]]);
})();

/** Moves each edge inward by `distance`, except the last edge by `lastDistance`. */
function insetOutline(
  outline: readonly OutlinePoint[],
  distance: number,
  lastDistance: number,
): OutlinePoint[] {
  const n = outline.length;
  const edge = (i: number) => {
    const [x0, z0] = outline[(i + n) % n] ?? [0, 0];
    const [x1, z1] = outline[(i + 1 + n) % n] ?? [0, 0];
    const length = Math.hypot(x1 - x0, z1 - z0);
    const normal: OutlinePoint = [(z1 - z0) / length, -(x1 - x0) / length];
    return { normal, distance: (i + n) % n === n - 1 ? lastDistance : distance };
  };
  return outline.map(([x, z], i): OutlinePoint => {
    const a = edge(i - 1);
    const b = edge(i);
    const det = a.normal[0] * b.normal[1] - a.normal[1] * b.normal[0];
    if (Math.abs(det) < 1e-6) {
      return [x + a.normal[0] * a.distance, z + a.normal[1] * a.distance];
    }
    const dx = (a.distance * b.normal[1] - b.distance * a.normal[1]) / det;
    const dz = (a.normal[0] * b.distance - b.normal[0] * a.distance) / det;
    return [x + dx, z + dz];
  });
}

/**
 * In meters, with depths below the rim top (design 4.5, 4.6). Overlapping faces that face the same
 * way stay at least 2 cm apart, or the hidden one is omitted, so far hall views do not flash.
 */
const PIANO_INSIDE = {
  rim: 0.05,
  soundboardDepth: 0.14,
  plateDepth: 0.09,
  plateThickness: 0.012,
  plateInset: 0.035,
  pins: { rows: [-0.205, -0.235], perRow: 40, width: 0.007, height: 0.018 },
  stringDepth: 0.06,
  stringFront: -0.26,
  /** `angle` is to -z toward +x, in degrees, at the first and the last string. */
  bass: { count: 20, from: -0.6, to: -0.38, width: 0.007, lift: 0.025, angle: [12, 16] },
  treble: { count: 48, from: -0.3, to: 0.6, width: 0.004, angle: [-3, -3] },
  hitchGap: 0.04,
  /** The highest keys of a real grand have no damper. */
  dampers: { along: 0.15, width: 0.018, height: 0.028, depth: 0.03, highestX: 0.36 },
  holes: { x: [-0.44, -0.22, 0, 0.22], z: -0.58, radius: 0.035, half: 0.045 },
} as const;

const RIM_INNER = insetOutline(CASE_OUTLINE, PIANO_INSIDE.rim, 0);

const PLATE_OUTLINE = insetOutline(RIM_INNER, PIANO_INSIDE.plateInset, 0);

export function isBlack(key: number): boolean {
  return BLACK_KEYS.has(key % 12);
}

function whiteKeysBelow(key: number): number {
  let count = 0;
  for (let k = PIANO.keys[0]; k < key; k++) {
    if (!isBlack(k)) {
      count++;
    }
  }
  return count;
}

function pianoKey(key: number): number {
  return Math.min(Math.max(Math.round(key), PIANO.keys[0]), PIANO.keys[1]);
}

/** Returns the finger target on top of a key in the piano axes, clamped to the keyboard range. */
export function pianoKeyPosition(key: number): Vec3 {
  const [x, y, z] = unscaledKeyPosition(key);
  return [x * PIANO_SCALE, y * PIANO_SCALE, z * PIANO_SCALE];
}

function unscaledKeyPosition(key: number): Vec3 {
  const p = PIANO;
  const k = pianoKey(key);
  const width = p.keyboardWidth / 52;
  const left = -p.keyboardWidth / 2;
  if (isBlack(k)) {
    return [left + whiteKeysBelow(k) * width, p.keyTop + 0.012, -0.1];
  }
  return [left + (whiteKeysBelow(k) + 0.5) * width, p.keyTop, -0.04];
}

/**
 * Makes a prism with no top face. The soundboard covers the case below it, and a hidden top near
 * the soundboard flashed through it.
 */
function openPrism(outline: readonly OutlinePoint[], bottom: number, top: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i] ?? [0, 0];
    const [x1, z1] = outline[(i + 1) % outline.length] ?? [0, 0];
    out.push(...quad([x0, bottom, z0], [x1, bottom, z1], [x1, top, z1], [x0, top, z0]));
    out.push(0, bottom, 0, x1, bottom, z1, x0, bottom, z0);
  }
  return out;
}

/** Makes the wall of the rim, open at the last (front) edge. */
function rimWall(
  outer: readonly OutlinePoint[],
  inner: readonly OutlinePoint[],
  bottom: number,
  top: number,
): number[] {
  const out: number[] = [];
  const corner = (points: readonly OutlinePoint[], i: number, y: number): Vec3 => {
    const [x, z] = points[i] ?? [0, 0];
    return [x, y, z];
  };
  const last = outer.length - 1;
  for (let i = 0; i < last; i++) {
    const [o0, o1, i0, i1] = [
      (y: number) => corner(outer, i, y),
      (y: number) => corner(outer, i + 1, y),
      (y: number) => corner(inner, i, y),
      (y: number) => corner(inner, i + 1, y),
    ];
    out.push(...quad(o0(bottom), o1(bottom), o1(top), o0(top)));
    out.push(...quad(i1(bottom), i0(bottom), i0(top), i1(top)));
    out.push(...quad(i0(top), o0(top), o1(top), i1(top)));
  }
  out.push(
    ...quad(
      corner(inner, 0, bottom),
      corner(outer, 0, bottom),
      corner(outer, 0, top),
      corner(inner, 0, top),
    ),
  );
  out.push(
    ...quad(
      corner(outer, last, bottom),
      corner(inner, last, bottom),
      corner(inner, last, top),
      corner(outer, last, top),
    ),
  );
  return out;
}

function exitDistance(
  outline: readonly OutlinePoint[],
  from: OutlinePoint,
  direction: OutlinePoint,
): number {
  let nearest = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i] ?? [0, 0];
    const [x1, z1] = outline[(i + 1) % outline.length] ?? [0, 0];
    const [ex, ez] = [x1 - x0, z1 - z0];
    const det = direction[0] * -ez + direction[1] * ex;
    if (Math.abs(det) < 1e-9) {
      continue;
    }
    const [rx, rz] = [x0 - from[0], z0 - from[1]];
    const t = (rx * -ez + rz * ex) / det;
    const s = (direction[0] * rz - direction[1] * rx) / det;
    if (t > 1e-6 && s >= 0 && s <= 1) {
      nearest = Math.min(nearest, t);
    }
  }
  return Number.isFinite(nearest) ? nearest : 0;
}

function flatStrip(from: OutlinePoint, to: OutlinePoint, width: number, y: number): number[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [sx, sz] = [
    (-(to[1] - from[1]) / length) * (width / 2),
    ((to[0] - from[0]) / length) * (width / 2),
  ];
  return quad(
    [from[0] - sx, y, from[1] - sz],
    [from[0] + sx, y, from[1] + sz],
    [to[0] + sx, y, to[1] + sz],
    [to[0] - sx, y, to[1] - sz],
  );
}

function quadToward(a: Vec3, b: Vec3, c: Vec3, d: Vec3, toward: Vec3): number[] {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const normal = [
    (u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0),
    (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0),
    (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0),
  ];
  const along =
    (normal[0] ?? 0) * toward[0] + (normal[1] ?? 0) * toward[1] + (normal[2] ?? 0) * toward[2];
  return along >= 0 ? quad(a, b, c, d) : quad(d, c, b, a);
}

/** Keeps the half of `outline` where `(p[axis] - value) * keep >= 0`. */
function clipOutline(
  outline: readonly OutlinePoint[],
  axis: 0 | 1,
  value: number,
  keep: 1 | -1,
): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  const inside = (p: OutlinePoint): boolean => (p[axis] - value) * keep >= 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i] ?? [0, 0];
    const q = outline[(i + 1) % outline.length] ?? [0, 0];
    if (inside(p)) {
      out.push(p);
    }
    if (inside(p) !== inside(q)) {
      const t = (value - p[axis]) / (q[axis] - p[axis]);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

function slab(
  outline: readonly OutlinePoint[],
  bottom: number,
  top: number,
  center?: OutlinePoint,
): number[] {
  const [cx, cz] = center ?? [
    outline.reduce((sum, [x]) => sum + x, 0) / outline.length,
    outline.reduce((sum, [, z]) => sum + z, 0) / outline.length,
  ];
  return placeCorners(
    prism(
      outline.map(([x, z]): OutlinePoint => [x - cx, z - cz]),
      bottom,
      top,
    ),
    transform([cx, 0, cz]),
  );
}

function plateWithHoles(bottom: number, top: number): number[] {
  const { holes } = PIANO_INSIDE;
  const [cx, cz] = CASE_CENTER;
  const z = holes.z - cz;
  const h = holes.half;
  const out: number[] = [];
  out.push(...slab(clipOutline(PLATE_OUTLINE, 1, z + h, 1), bottom, top));
  out.push(...slab(clipOutline(PLATE_OUTLINE, 1, z - h, -1), bottom, top, [0, 0]));
  const band = clipOutline(clipOutline(PLATE_OUTLINE, 1, z + h, -1), 1, z - h, 1);
  const xs = holes.x.map((x) => x - cx);
  let left = band;
  for (const x of xs) {
    out.push(...slab(clipOutline(left, 0, x - h, -1), bottom, top));
    left = clipOutline(left, 0, x + h, 1);
    const ring = (radius: number, k: number): Vec3 => {
      const angle = (k / 8) * 2 * Math.PI;
      const reach = radius / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
      const r = radius === h ? reach : radius;
      return [x + r * Math.cos(angle), top, z + r * Math.sin(angle)];
    };
    for (let k = 0; k < 8; k++) {
      const [a, b] = [ring(holes.radius, k), ring(holes.radius, k + 1)];
      out.push(...quadToward(a, b, ring(h, k + 1), ring(h, k), [0, 1, 0]));
      const inward: Vec3 = [x - (a[0] + b[0]) / 2, 0, z - (a[2] + b[2]) / 2];
      out.push(...quadToward(a, b, [b[0], bottom, b[2]], [a[0], bottom, a[2]], inward));
    }
  }
  out.push(...slab(left, bottom, top));
  return out;
}

interface PianoString {
  readonly front: OutlinePoint;
  readonly back: OutlinePoint;
  readonly width: number;
  readonly y: number;
  readonly bass: boolean;
}

function pianoStrings(): PianoString[] {
  const inside = PIANO_INSIDE;
  const [cx, cz] = CASE_CENTER;
  const edge = PLATE_OUTLINE.map(([x, z]): OutlinePoint => [x + cx, z + cz]);
  const stringY = PIANO.caseTop - inside.stringDepth;
  const out: PianoString[] = [];
  for (const group of [inside.bass, inside.treble]) {
    const bass = group === inside.bass;
    for (let i = 0; i < group.count; i++) {
      const share = i / (group.count - 1);
      const x = group.from + (group.to - group.from) * share;
      const angle =
        (group.angle[0] + (group.angle[1] - group.angle[0]) * share) * MathUtils.DEG2RAD;
      const direction: OutlinePoint = [Math.sin(angle), -Math.cos(angle)];
      const front: OutlinePoint = [x, inside.stringFront];
      const length = exitDistance(edge, front, direction) - inside.hitchGap;
      out.push({
        front,
        back: [x + direction[0] * length, inside.stringFront + direction[1] * length],
        width: group.width,
        y: stringY + (bass ? inside.bass.lift : 0),
        bass,
      });
    }
  }
  return out;
}

function addInside(piece: PieceBuilder, boardY: number): void {
  const inside = PIANO_INSIDE;
  const [cx, cz] = CASE_CENTER;
  const rimAt = transform([cx, 0, cz]);
  const top = PIANO.caseTop;
  const plateY = top - inside.plateDepth;
  const inner = CASE_PLAN.side - inside.rim;

  const boardTop = boardY + 0.005;
  const plateBottom = plateY - inside.plateThickness;
  piece.add(prism(RIM_INNER, boardY, boardTop), INSTRUMENT_COLORS.soundboard, rimAt);
  const front = CASE_PLAN.front;
  piece.add(
    quad(
      [-inner, boardTop, front],
      [inner, boardTop, front],
      [inner, plateBottom, front],
      [-inner, plateBottom, front],
    ),
    INSTRUMENT_COLORS.pianoCase,
    transform(),
    'polish',
  );
  piece.add(plateWithHoles(plateBottom, plateY), INSTRUMENT_COLORS.pianoPlate, rimAt, 'metal');

  const pins: number[] = [];
  const { pins: pin } = inside;
  for (const [row, z] of pin.rows.entries()) {
    for (let i = 0; i < pin.perRow; i++) {
      const x = -inner + 0.04 + ((i + row / 2) / pin.perRow) * (2 * inner - 0.08);
      const half = pin.width / 2;
      const pinTop = plateY + pin.height;
      pins.push(
        ...placeCorners(postSides(plateY, pinTop, half, half), transform([x, 0, z])),
        ...quad(
          [x - half, pinTop, z + half],
          [x + half, pinTop, z + half],
          [x + half, pinTop, z - half],
          [x - half, pinTop, z - half],
        ),
      );
    }
  }
  piece.add(pins, INSTRUMENT_COLORS.pianoStrings, transform(), 'metal');

  const strings = pianoStrings();
  const bassWire: number[] = [];
  const steelWire: number[] = [];
  const dampers: number[] = [];
  const d = inside.dampers;
  for (const [i, string] of strings.entries()) {
    (string.bass ? bassWire : steelWire).push(
      ...flatStrip(string.front, string.back, string.width, string.y),
    );
    if (i % 2 === 1 || string.front[0] > d.highestX) {
      continue;
    }
    const [dx, dz] = [string.back[0] - string.front[0], string.back[1] - string.front[1]];
    const share = d.along / Math.hypot(dx, dz);
    dampers.push(
      ...placeCorners(
        box(d.width, d.height, d.depth),
        transform([
          string.front[0] + dx * share,
          string.y + 0.002 + d.height / 2,
          string.front[1] + dz * share,
        ]),
      ),
    );
  }
  piece.add(steelWire, INSTRUMENT_COLORS.pianoStrings, transform(), 'string');
  piece.add(bassWire, INSTRUMENT_COLORS.pianoBassStrings, transform(), 'string');
  piece.add(dampers, INSTRUMENT_COLORS.pianoCase, transform(), 'polish');
}

function addLyre(piece: PieceBuilder): void {
  const { box: base, bar, post, brace } = PIANO_PEDALS;
  const dark = INSTRUMENT_COLORS.pianoCase;
  const z = PIANO_PEDALS.tipZ - PIANO_PEDALS.length - base.depth / 2;
  const barBottom = PIANO.caseBottom - bar.height;
  piece.add(
    box(base.width, base.top - base.bottom, base.depth),
    dark,
    transform([0, (base.top + base.bottom) / 2, z]),
    'polish',
  );
  piece.add(
    box(bar.width, bar.height, bar.depth),
    dark,
    transform([0, barBottom + bar.height / 2, z]),
    'polish',
  );
  for (const side of [-1, 1]) {
    // The tilted post starts above the box, so that no corner goes into the box.
    piece.bar(
      [side * post.boxX, base.top + post.lift, z],
      [side * post.barX, barBottom, z],
      post.width,
      post.depth,
      dark,
      'polish',
    );
    piece.rod(
      [side * brace.x, base.top - brace.radius, z - base.depth / 2],
      [side * brace.x, PIANO.caseBottom, z - brace.back],
      brace.radius,
      6,
      dark,
      'polish',
    );
  }
  const rodX = PIANO_PEDALS.x.sostenuto;
  piece.rod([rodX, base.top, z], [rodX, barBottom, z], post.rodRadius, 10, dark, 'polish');
}

function addPedal(piece: PieceBuilder, pedal: PianoPedal): void {
  const p = PIANO_PEDALS;
  const x = p.x[pedal];
  const y = p.top - p.thickness / 2;
  const color = INSTRUMENT_COLORS.brass;
  piece.add(
    box(p.plateWidth, p.thickness, p.plateLength),
    color,
    transform([x, y, p.tipZ - p.plateLength / 2]),
    'metal',
  );
  // The shank starts inside the box, so that no gap shows when the damper pedal goes down.
  const shankFront = p.tipZ - p.plateLength;
  const shankBack = p.tipZ - p.length - p.box.depth / 2;
  piece.add(
    box(p.shankWidth, p.thickness, shankFront - shankBack),
    color,
    transform([x, y, (shankFront + shankBack) / 2]),
    'metal',
  );
}

/** Gives the middle of the front top edge of a pedal at rest, in the piano axes. */
export function pianoPedalTip(pedal: PianoPedal): Vec3 {
  const p = PIANO_PEDALS;
  return [p.x[pedal] * PIANO_SCALE, p.top * PIANO_SCALE, p.tipZ * PIANO_SCALE];
}

/**
 * The distance behind the front edge of a black key, in meters. The claws of the polar bear hang
 * about 3 cm in front of the target, so without it they stop over the white keys.
 */
const BLACK_KEY_INSET = 0.05;

/**
 * Gives the point of a key that the paw aims at, in the piano axes (design 5.3): the front edge
 * of a white key, or {@link BLACK_KEY_INSET} behind the front edge of a black key.
 */
export function pianoKeyFront(key: number): Vec3 {
  const p = PIANO;
  const [x, y] = pianoKeyPosition(key);
  if (!isBlack(pianoKey(key))) {
    return [x, y, 0];
  }
  return [x, y, -(p.whiteKeyLength - p.blackKeyLength) * PIANO_SCALE - BLACK_KEY_INSET];
}

/** Adds the 88 keys as separate parts in MIDI order (design 4.6, 5.3). */
function addKeys(piece: PieceBuilder): void {
  const p = PIANO;
  const width = p.keyboardWidth / 52;
  for (let k = p.keys[0]; k <= p.keys[1]; k++) {
    const [x] = unscaledKeyPosition(k);
    if (isBlack(k)) {
      piece.key(
        k,
        box(0.012, 0.012, p.blackKeyLength),
        INSTRUMENT_COLORS.blackKeys,
        transform([x, p.keyTop + 0.006, -p.whiteKeyLength + p.blackKeyLength / 2]),
      );
    } else {
      piece.key(
        k,
        box(width - p.whiteKeyGap, 0.02, p.whiteKeyLength),
        INSTRUMENT_COLORS.whiteKeys,
        transform([x, p.keyTop - 0.01, -p.whiteKeyLength / 2]),
      );
    }
  }
}

/** The pivot line of the keys along the balance rail (design 4.6, 5.3). */
const PIANO_KEY_TURN: KeyTurn = {
  pivot: [0, (PIANO.keyTop - 0.02) * PIANO_SCALE, -PIANO.balanceRail * PIANO_SCALE],
  axis: [1, 0, 0],
  angle: Math.atan(PIANO.keyDip / PIANO.balanceRail),
};

/** In meters before {@link PIANO_SCALE} (design 4.6). */
const PIANO_FRONT = {
  fallboard: { gap: 0.014, height: 0.105, thickness: 0.03 },
  fallboardFront: -0.14,
  keySlip: { height: 0.04, thickness: 0.012, drop: 0.024 },
  keyBed: { height: 0.06, drop: 0.02 },
  cheek: { width: 0.08, rise: 0.05 },
  rail: { z: -0.27, depth: 0.05, height: 0.03 },
  desk: { width: 0.76, height: 0.27, thickness: 0.016, lean: 18 * MathUtils.DEG2RAD },
  deskFront: -0.255,
  ledge: { height: 0.018, depth: 0.035 },
  sheet: { width: 0.44, height: 0.21 },
} as const;

/** In meters before {@link PIANO_SCALE} (design 4.6). */
const PIANO_LID = {
  thickness: 0.025,
  flapZ: -0.4,
  propZ: -0.42,
  propInset: 0.06,
  propRadius: 0.011,
  hinges: [-0.35, -0.95, -1.55],
  hinge: { length: 0.07, radius: 0.007, out: 0.009, down: 0.008 },
} as const;

/** In meters before {@link PIANO_SCALE} (design 4.6). */
const PIANO_LEGS: readonly OutlinePoint[] = [
  [-0.62, -0.3],
  [0.62, -0.3],
  [-0.15, -1.8],
];

function legProfile(height: number): ProfilePoint[] {
  return [
    [0.05, 0],
    [0.05, 0.03],
    [0.034, 0.07],
    [0.046, height - 0.08],
    [0.062, height - 0.07],
    [0.062, height],
  ];
}

function deskLean(): Quaternion {
  return new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -PIANO_FRONT.desk.lean);
}

function onDesk(x: number, up: number, out: number): Vec3 {
  const edge = new Vector3(0, PIANO.caseTop, PIANO_FRONT.deskFront);
  return toVec3(new Vector3(x, up, out).applyQuaternion(deskLean()).add(edge));
}

/** Gives the lower left, the lower right, the upper right, and the upper left corner. */
function sheetCorners(out: number): [Vec3, Vec3, Vec3, Vec3] {
  const { ledge, sheet } = PIANO_FRONT;
  const [x0, x1] = [-sheet.width / 2, sheet.width / 2];
  const top = ledge.height + sheet.height;
  return [
    onDesk(x0, ledge.height, out),
    onDesk(x1, ledge.height, out),
    onDesk(x1, top, out),
    onDesk(x0, top, out),
  ];
}

/**
 * Gives the corners of the sheet music in the axes of the piano piece, for `buildSheets()` of
 * `models/stage.ts` (design 4.5, 4.6).
 */
export function pianoSheetCorners(): [Vec3, Vec3, Vec3, Vec3] {
  const scaled = (point: Vec3): Vec3 => [
    point[0] * PIANO_SCALE,
    point[1] * PIANO_SCALE,
    point[2] * PIANO_SCALE,
  ];
  const [a, b, c, d] = sheetCorners(0);
  return [scaled(a), scaled(b), scaled(c), scaled(d)];
}

function addFront(piece: PieceBuilder): void {
  const p = PIANO;
  const f = PIANO_FRONT;
  const dark = INSTRUMENT_COLORS.pianoCase;
  const front = CASE_PLAN.front;
  const half = p.keyboardWidth / 2;

  // The key bed stands back from the keys, so that a pressed key face does not lie on it.
  const bedFront = -p.keyOverhang;
  piece.add(
    box(p.keyboardWidth, f.keyBed.height, bedFront - front),
    dark,
    transform([0, p.keyTop - f.keyBed.drop - f.keyBed.height / 2, (front + bedFront) / 2]),
    'polish',
  );
  const slip = f.keySlip;
  piece.add(
    box(p.keyboardWidth, slip.height, slip.thickness),
    dark,
    transform([0, p.keyTop - slip.drop - slip.height / 2, slip.thickness / 2]),
    'polish',
  );
  const cheek = f.cheek;
  const cheekHeight = cheek.rise + f.keyBed.drop + f.keyBed.height;
  for (const side of [-1, 1]) {
    piece.add(
      box(cheek.width, cheekHeight, -front),
      dark,
      transform([
        side * (half + cheek.width / 2),
        p.keyTop + cheek.rise - cheekHeight / 2,
        front / 2,
      ]),
      'polish',
    );
  }
  const fall = f.fallboard;
  piece.add(
    box(p.keyboardWidth, fall.height, fall.thickness),
    dark,
    transform([0, p.keyTop + fall.gap + fall.height / 2, f.fallboardFront - fall.thickness / 2]),
    'polish',
  );

  const rail = f.rail;
  piece.add(
    box(2 * (CASE_PLAN.side - PIANO_INSIDE.rim), rail.height, rail.depth),
    dark,
    transform([0, p.caseTop - rail.height / 2, rail.z]),
    'polish',
  );
  const desk = f.desk;
  const lean = deskLean();
  // The sheet sits in a frame cutout: a sheet on top of the desk flashed through in far views.
  const ledge = f.ledge;
  const sheet = f.sheet;
  const t = desk.thickness;
  const sheetTop = ledge.height + sheet.height;
  const side = (desk.width - sheet.width) / 2;
  const deskPart = (width: number, height: number, x: number, up: number): number[] =>
    placeCorners(box(width, height, t), transform(onDesk(x, up, -t / 2), toQuat(lean)));
  const sheetFace = (out: number, toward: Vec3): number[] => {
    const [lowerLeft, lowerRight, upperRight, upperLeft] = sheetCorners(out);
    return quadToward(
      lowerLeft,
      lowerRight,
      upperRight,
      upperLeft,
      toVec3(new Vector3(...toward).applyQuaternion(lean)),
    );
  };
  piece.add(
    [
      ...deskPart(side, desk.height, -(sheet.width + side) / 2, desk.height / 2),
      ...deskPart(side, desk.height, (sheet.width + side) / 2, desk.height / 2),
      ...deskPart(sheet.width, ledge.height, 0, ledge.height / 2),
      ...deskPart(sheet.width, desk.height - sheetTop, 0, (sheetTop + desk.height) / 2),
      ...sheetFace(-t, [0, 0, -1]),
    ],
    dark,
    transform(),
    'polish',
  );
  piece.add(sheetFace(0, [0, 0, 1]), INSTRUMENT_COLORS.sheet);
  piece.add(
    box(desk.width, ledge.height, ledge.depth),
    dark,
    transform([0, p.caseTop + ledge.height / 2, f.deskFront + ledge.depth / 2]),
    'polish',
  );
}

function addLid(piece: PieceBuilder): void {
  const p = PIANO;
  const l = PIANO_LID;
  const dark = INSTRUMENT_COLORS.pianoCase;
  const hingeX = -CASE_PLAN.side;
  const flapZ = l.flapZ - CASE_CENTER[1];
  const main = CASE_OUTLINE.map(([x, z]): OutlinePoint => [x, Math.min(z, flapZ)]);
  const flapDepth = l.flapZ - CASE_PLAN.front;
  const lid = [
    ...placeCorners(prism(main, 0, l.thickness), transform([CASE_CENTER[0] - hingeX, 0, 0])),
    ...placeCorners(
      box(2 * CASE_PLAN.side, l.thickness, -flapDepth),
      transform([CASE_PLAN.side, 1.5 * l.thickness, flapZ + flapDepth / 2]),
    ),
  ];
  piece.add(
    lid,
    dark,
    transform(
      [hingeX, p.caseTop, CASE_CENTER[1]],
      toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), p.lidAngle)),
    ),
    'polish',
  );
  // Each knuckle stands outside the rim, so that no flat face lies on the rim.
  const knuckle = l.hinge;
  for (const z of l.hinges) {
    const at: Vec3 = [hingeX - knuckle.out, p.caseTop - knuckle.down, z];
    piece.rod(
      [at[0], at[1], z - knuckle.length / 2],
      [at[0], at[1], z + knuckle.length / 2],
      knuckle.radius,
      12,
      INSTRUMENT_COLORS.brass,
      'metal',
    );
  }

  const reach = 2 * CASE_PLAN.side - l.propInset;
  const foot: Vec3 = [CASE_PLAN.side - PIANO_INSIDE.rim / 2, p.caseTop, l.propZ];
  const head: Vec3 = [
    hingeX + reach * Math.cos(p.lidAngle),
    p.caseTop + reach * Math.sin(p.lidAngle),
    l.propZ,
  ];
  piece.rod(foot, head, l.propRadius, 12, dark, 'polish');
}

/** Builds the grand piano (design 4.6). The celesta and the organs use it too. */
export function buildPiano(): InstrumentModel {
  const p = PIANO;
  const dark = INSTRUMENT_COLORS.pianoCase;
  const piece = new PieceBuilder(PIANO_SCALE);

  const rimAt = transform([CASE_CENTER[0], 0, CASE_CENTER[1]]);
  const boardY = p.caseTop - PIANO_INSIDE.soundboardDepth;
  piece.add(openPrism(CASE_OUTLINE, p.caseBottom, boardY), dark, rimAt, 'polish');
  piece.add(rimWall(CASE_OUTLINE, RIM_INNER, boardY, p.caseTop), dark, rimAt, 'polish');
  addInside(piece, boardY);
  addLid(piece);
  addFront(piece);
  addKeys(piece);

  for (const [x, z] of PIANO_LEGS) {
    piece.add(lathe(legProfile(p.caseBottom), 28), dark, transform([x, 0, z]), 'polish');
  }
  addLyre(piece);
  addPedal(piece, 'soft');
  addPedal(piece, 'sostenuto');
  const damper = new PieceBuilder(PIANO_SCALE);
  addPedal(damper, 'damper');

  // At 0.55 H + 0.05 m, the keys go into the belly of the polar bear. At 1.37 H, the elbows
  // stretch past 110°. At `PIANO_FRONT_H`, the elbows stay in the 90° to 110° of
  // `docs/reference/piano-technique.md` 1 and the forearms stay under the belly limit.
  const instrument = piece.build(
    'instrument',
    hold('floor', [0, 0, -PIANO_FRONT_H], undefined, [0, 0, -0.05]),
  );
  const lowHand = pianoKeyPosition(48);
  const highHand = pianoKeyPosition(72);
  const s = PIANO_SCALE;
  return {
    id: 'piano',
    parent: 'root',
    pieces: [instrument, damper.build('slide', hold('instrument'))],
    grips: {
      palmL: { bone: 'instrument', at: [lowHand[0], (p.keyTop + 0.04) * s, -0.06 * s] },
      palmR: { bone: 'instrument', at: [highHand[0], (p.keyTop + 0.04) * s, -0.06 * s] },
      mouth: null,
      chin: null,
    },
    targets: [
      {
        kind: 'keyboard',
        bone: 'instrument',
        from: pianoKeyPosition(p.keys[0]),
        to: pianoKeyPosition(p.keys[1]),
        normal: [0, 1, 0],
        keys: p.keys,
      },
    ],
    size: pieceSize(instrument),
    keyTurn: PIANO_KEY_TURN,
  };
}

/** Gives the four sides of a tapered square post with no caps. */
function postSides(bottom: number, top: number, lower: number, upper: number): number[] {
  const ring = (half: number, y: number): Vec3[] => [
    [half, y, half],
    [half, y, -half],
    [-half, y, -half],
    [-half, y, half],
  ];
  const low = ring(lower, bottom);
  const high = ring(upper, top);
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    out.push(
      ...quad(low[i] ?? [0, 0, 0], low[j] ?? [0, 0, 0], high[j] ?? [0, 0, 0], high[i] ?? [0, 0, 0]),
    );
  }
  return out;
}

/**
 * Builds the piano bench in meters (design 4.5, 4.6), facing -z. `front` is the reach of the
 * front edge in front of the origin.
 */
export function buildPianoBench(
  seatHeight: number,
  depth: number = PIANO_BENCH.depth,
  front: number = depth / 2,
): MeshData {
  const b = PIANO_BENCH;
  const builder = new MeshBuilder();
  const color = INSTRUMENT_COLORS.pianoCase;
  const pad = b.pad * seatHeight;
  const apron = b.apron * seatHeight;
  const padBottom = seatHeight - pad;
  const halfX = b.width / 2;
  const halfZ = depth / 2;
  const middle = halfZ - front;
  const seat: OutlinePoint[] = [
    [halfX, halfZ],
    [halfX, -halfZ],
    [-halfX, -halfZ],
    [-halfX, halfZ],
  ];
  builder.add(
    plate(seat, [
      [1, padBottom],
      [1, padBottom + 0.7 * pad],
      [0.96, seatHeight],
    ]),
    { color, at: transform([0, 0, middle]), finish: 'lacquer' },
  );
  builder.add(box(b.width - 2 * b.inset, apron, depth - 2 * b.inset), {
    color,
    at: transform([0, padBottom - apron / 2, middle]),
    finish: 'lacquer',
  });
  const legTop = padBottom - apron;
  const foot = b.foot * seatHeight;
  const half = b.leg / 2;
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const at = transform([
        (x * (b.width - 2 * b.inset - b.leg)) / 2,
        0,
        middle + (z * (depth - 2 * b.inset - b.leg)) / 2,
      ]);
      builder.add(postSides(foot, legTop, 0.8 * half, half), { color, at, finish: 'lacquer' });
      builder.add(postSides(0, foot, 0.72 * half, 0.8 * half), {
        color: INSTRUMENT_COLORS.brass,
        at,
        finish: 'metal',
      });
    }
  }
  return builder.build();
}
