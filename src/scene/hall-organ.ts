import { Vector2 } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { addBox, addFacing, addPrism, framePoint } from './hall-mesh.ts';
import type { TriangleList, WallFrame } from './hall-mesh.ts';
import { addBands } from './hall-order.ts';
import type { EntablatureBand } from './hall-order.ts';
import { FIXED_KIND, HALL_KIND, ORGAN_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * One section of the case of the organ: a tower that stands out of the case on three faces, or a
 * flat on one face. The values are parts of the hall unit.
 */
export interface CaseSection {
  /** The width of the section along the case. */
  readonly width: number;
  /** How far the front of a tower stands out of the plane of the flats. 0 marks a flat. */
  readonly out: number;
  /** The part of the width that the front face of a tower takes. */
  readonly front: number;
  /** The number of pipes on each face, from the left. */
  readonly pipes: readonly number[];
  /** The length of the pipe at the middle of the section, from its foot to its top. */
  readonly length: number;
  /**
   * The change of the length from one pipe to the next, away from the middle: less than 0 for a
   * tower, whose tops rise to a peak, and more than 0 for a flat, whose tops fall to a valley.
   */
  readonly step: number;
  /** The height of the top of the section under its cornice, above the foot of the pipes. */
  readonly top: number;
}

/**
 * The organ on the wall behind the stage (design 4.5, hall), as the crown of the room: a case of
 * dark red wood with gilded pipes, symmetric about the stage axis, as the organs of the great
 * halls. From the left, the case has an outer tower, a flat, the tall middle tower, a flat, and an
 * outer tower. The towers stand out of the case, and the tops of their pipes rise to a peak, while
 * the tops of the pipes of the flats fall to a valley. Gilded pipe shades of pierced carving fill
 * the space over the pipes. A cornice tops each section, and the middle tower ends with its
 * cornice, with no crest. A gilded urn stands on each outer tower
 * (`docs/reference/hall-reference.md`, "The organ"). The values are parts of the hall unit.
 */
export const ORGAN = {
  /** The organ spans this distance on each side of the stage axis. */
  halfWidth: 0.405,
  /** The height of the top of the ledge above the floor: the foot of the case. */
  base: 0.4,
  /** The ledge under the case: its height, and how far it stands out from the wall. */
  ledge: { height: 0.12, depth: 0.08 },
  /** The distance of the dark back of the case from the wall, and of the plane of the flats. */
  back: 0.01,
  plane: 0.035,
  /** The width of a post between two sections, and how far it stands out of the plane. */
  post: { width: 0.016, out: 0.012 },
  /**
   * The sections of the right half, from the middle outward. The middle tower stands on the
   * stage axis, and the left half mirrors the others.
   */
  sections: [
    { width: 0.198, out: 0.06, front: 0.6, pipes: [3, 5, 3], length: 0.52, step: -0.01, top: 0.58 },
    { width: 0.126, out: 0, front: 1, pipes: [9], length: 0.24, step: 0.018, top: 0.34 },
    { width: 0.126, out: 0.05, front: 0.6, pipes: [2, 3, 2], length: 0.44, step: -0.012, top: 0.5 },
  ] satisfies readonly CaseSection[],
  /**
   * A pipe: the height of its conical foot and of its mouth, the part of its place that it fills,
   * how far it stands in front of its face, and the color of its polished tin in linear values: a
   * light warm silver, which the shader also uses for the shine of the pipe.
   */
  pipe: { foot: 0.045, mouth: 0.012, share: 0.86, depth: 0.003, tin: [0.62, 0.59, 0.52] },
  /** The gap between the top of a pipe and the pipe shade over it. */
  shadeGap: 0.004,
  /** The bands under the pipes, from the top of the ledge: a band of wood and a gilded fillet. */
  impost: [
    { height: 0.014, out: 0.008, color: 'wood', kind: HALL_KIND.ornament },
    { height: 0.006, out: 0.011, color: 'gold', kind: HALL_KIND.ornament },
  ] satisfies readonly EntablatureBand[],
  /** The height of the corbel under the foot of a tower, under the top of the ledge. */
  corbel: 0.04,
  /** The bands of the cornice on each section: a fascia, a gilded bead, a corona, a gilded cyma. */
  cornice: [
    { height: 0.01, out: 0.006, color: 'wood', kind: HALL_KIND.ornament },
    { height: 0.004, out: 0.01, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.014, out: 0.016, color: 'wood', kind: HALL_KIND.ornament },
    { height: 0.006, out: 0.02, color: 'gold', kind: HALL_KIND.gilt },
  ] satisfies readonly EntablatureBand[],
} as const;

/** The part of the organ that stands into the hall, as parts of the hall unit (design 5.6). */
export interface OrganBounds {
  /** How far the case stands out of the wall behind the stage. */
  readonly depth: number;
  /** The height of the lowest point of the case above the floor: the foot of the ledge. */
  readonly foot: number;
}

/**
 * Gives how far the organ stands into the hall (design 5.6), so that the room of the cameras stays
 * in front of it. The front is a corner of a cornice. A tower has slanted faces, and the cornice of
 * each face reaches past its corner by the reach of the cornice and stands out of the face by it
 * (`addCase()`). Thus the corner of the cornice at the front of a tower stands out the most.
 *
 * @returns The depth and the foot, as parts of the hall unit.
 */
export function organBounds(): OrganBounds {
  const reach = ORGAN.cornice.at(-1)?.out ?? 0;
  let depth: number = ORGAN.ledge.depth;
  for (const section of ORGAN.sections) {
    const side = ((1 - section.front) * section.width) / 2;
    const slant = Math.hypot(side, section.out);
    const corner = slant > 0 ? (reach * (section.out + side)) / slant : reach;
    depth = Math.max(depth, ORGAN.plane + section.out + corner);
  }
  return { depth, foot: ORGAN.base - ORGAN.ledge.height };
}

/** The uniforms of the shell shader for the pipes of the organ. */
export interface OrganUniforms {
  /** The height of the foot of a pipe and of its mouth, as parts of the hall unit. */
  readonly uPipe: { value: Vector2 };
}

/** A section of the case on the plan, in meters from the stage axis and from the wall. */
interface PlacedSection {
  /** The section. */
  readonly section: CaseSection;
  /** The corners of its faces on the plan, from the left: x and the distance from the wall. */
  readonly corners: readonly (readonly [number, number])[];
}

/** The sections of the case on the plan, and the x of the middle of each post. */
interface CasePlan {
  /** The sections, from the left. */
  readonly sections: readonly PlacedSection[];
  /** The x of the middle of each post, beside each section. */
  readonly posts: readonly number[];
}

/** A face of a section on the plan: its frame, from its first corner, and its length. */
interface CaseFace {
  /** The frame of the face. */
  readonly frame: WallFrame;
  /** The length of the face, in meters. */
  readonly length: number;
}

/**
 * Gives the uniforms that the shell shader needs to draw the pipes.
 *
 * @returns The uniforms.
 */
export function organUniforms(): OrganUniforms {
  return { uPipe: { value: new Vector2(ORGAN.pipe.foot, ORGAN.pipe.mouth) } };
}

/**
 * Gives the sections of the case from the left, with the corners of their faces on the plan.
 *
 * @param unit The hall unit, in meters.
 * @returns The sections, and the x of the middle of each post between them.
 */
function placeSections(unit: number): CasePlan {
  const right: PlacedSection[] = [];
  const posts: number[] = [];
  const plane = ORGAN.plane * unit;
  const post = ORGAN.post.width * unit;
  let at = 0;
  for (const [k, section] of ORGAN.sections.entries()) {
    const width = section.width * unit;
    const from = k === 0 ? -width / 2 : at;
    const to = from + width;
    const middle = (from + to) / 2;
    const corners: [number, number][] =
      section.out > 0
        ? [
            [from, plane],
            [middle - (section.front * width) / 2, plane + section.out * unit],
            [middle + (section.front * width) / 2, plane + section.out * unit],
            [to, plane],
          ]
        : [
            [from, plane],
            [to, plane],
          ];
    right.push({ section, corners });
    posts.push(to + post / 2);
    at = to + post;
  }
  const left = right
    .slice(1)
    .toReversed()
    .map((placed) => ({
      section: placed.section,
      corners: placed.corners.toReversed().map(([x, d]) => [-x, d] as const),
    }));
  return { sections: [...left, ...right], posts: [...posts.map((x) => -x), ...posts] };
}

/**
 * Gives the frame of a face of a section, from one corner to the next on the plan.
 *
 * @param z0 The z of the wall behind the stage.
 * @param a The first corner.
 * @param b The second corner.
 * @returns The frame, and the length of the face.
 */
function faceFrame(
  z0: number,
  a: readonly [number, number],
  b: readonly [number, number],
): CaseFace {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  const along: [number, number] = [dx / length, dz / length];
  return {
    frame: { origin: [a[0], z0 + a[1]], along, inward: [-along[1], along[0]] },
    length,
  };
}

/**
 * Adds a quad on a face, with a local height for each corner. Each corner is a place along the
 * face and a height.
 *
 * @param list The triangles of the shell.
 * @param frame The frame of the face.
 * @param corners The corners from the bottom left, counterclockwise as seen from the room.
 * @param depth The distance in front of the face.
 * @param color The color.
 * @param kind The kind of the faces.
 * @param locals The local height of each corner.
 */
function addFaceQuad(
  list: TriangleList,
  frame: WallFrame,
  corners: readonly (readonly [number, number])[],
  depth: number,
  color: Rgb,
  kind: number,
  locals: readonly number[],
): void {
  const points = corners.map(([s, y]) => framePoint(frame, s, depth, y));
  const [a, b, c, d] = points;
  const [la = 0, lb = 0, lc = 0, ld = 0] = locals;
  if (!a || !b || !c || !d) {
    return;
  }
  const anchor: [number, number] = [
    (a[0] + b[0] + c[0] + d[0]) / 4,
    (a[2] + b[2] + c[2] + d[2]) / 4,
  ];
  list.add([a, b, c], color, anchor, kind, [la, lb, lc]);
  list.add([a, c, d], color, anchor, kind, [la, lc, ld]);
}

/**
 * Adds the pipes and the pipe shades of one section. A pipe is a conical foot and a round body,
 * and the shader draws its mouth. The local height of a pipe is the height above its foot, and of
 * a shade the height above the top of the pipe under it, in hall units.
 *
 * @param list The triangles of the shell.
 * @param placed The section on the plan.
 * @param z0 The z of the wall behind the stage.
 * @param foot The height of the foot of the pipes.
 * @param unit The hall unit.
 * @param palette The colors.
 */
function addPipes(
  list: TriangleList,
  placed: PlacedSection,
  z0: number,
  foot: number,
  unit: number,
  palette: HallPalette,
): void {
  const { section, corners } = placed;
  const count = section.pipes.reduce((sum, n) => sum + n, 0);
  const center = (count - 1) / 2;
  const top = foot + section.top * unit;
  const pipeKind = HALL_KIND.pipe + FIXED_KIND;
  const shadeKind = HALL_KIND.tracery + ORGAN_KIND;
  const footHeight = ORGAN.pipe.foot * unit;
  let index = 0;
  for (const [face, pipes] of section.pipes.entries()) {
    const a = corners[face];
    const b = corners[face + 1];
    if (!a || !b) {
      continue;
    }
    const { frame, length } = faceFrame(z0, a, b);
    const pitch = length / pipes;
    const half = (pitch * ORGAN.pipe.share) / 2;
    for (let k = 0; k < pipes; k++, index++) {
      const s = (k + 0.5) * pitch;
      const height = (section.length + section.step * Math.abs(index - center)) * unit;
      const mouth = foot + footHeight;
      const tip = foot + height;
      const toe = half * 0.36;
      const h = (y: number): number => (y - foot) / unit;
      addFaceQuad(
        list,
        frame,
        [
          [s - toe, foot],
          [s + toe, foot],
          [s + half, mouth],
          [s - half, mouth],
        ],
        ORGAN.pipe.depth * unit,
        ORGAN.pipe.tin,
        pipeKind,
        [0, 0, h(mouth), h(mouth)],
      );
      addFaceQuad(
        list,
        frame,
        [
          [s - half, mouth],
          [s + half, mouth],
          [s + half, tip],
          [s - half, tip],
        ],
        ORGAN.pipe.depth * unit,
        ORGAN.pipe.tin,
        pipeKind,
        [h(mouth), h(mouth), h(tip), h(tip)],
      );
      const low = tip + ORGAN.shadeGap * unit;
      const over = (top - low) / unit;
      addFaceQuad(
        list,
        frame,
        [
          [s - pitch / 2, low],
          [s + pitch / 2, low],
          [s + pitch / 2, top],
          [s - pitch / 2, top],
        ],
        0,
        palette.caseWood,
        shadeKind,
        [0, 0, over, over],
      );
    }
  }
}

/**
 * Adds the case of one section: the dark back, the impost under the pipes, the corbel and the
 * soffit under a tower, the cornice, the top over a tower, and a gilded shaft at each front
 * corner of a tower.
 *
 * @param list The triangles of the shell.
 * @param placed The section on the plan.
 * @param room The plan.
 * @param palette The colors.
 */
function addCase(
  list: TriangleList,
  placed: PlacedSection,
  room: HallRoom,
  palette: HallPalette,
): void {
  const { unit, z0 } = room;
  const { section, corners } = placed;
  const base = room.floorY + ORGAN.base * unit;
  const impost = ORGAN.impost.reduce((sum, band) => sum + band.height, 0) * unit;
  const foot = base + impost;
  const top = foot + section.top * unit;
  const cornice = ORGAN.cornice.reduce((sum, band) => sum + band.height, 0) * unit;
  const reach = (ORGAN.cornice.at(-1)?.out ?? 0) * unit;
  const first = corners[0];
  const last = corners.at(-1);
  if (!first || !last) {
    return;
  }
  const [woodR, woodG, woodB] = palette.caseWood;
  const back: Rgb = [woodR * 0.18, woodG * 0.18, woodB * 0.18];
  const backZ = z0 + ORGAN.back * unit;
  addFacing(
    list,
    [
      [first[0], base, backZ],
      [last[0], base, backZ],
      [last[0], top, backZ],
      [first[0], top, backZ],
    ],
    back,
    HALL_KIND.organCase + ORGAN_KIND,
    [0, 0, 1],
  );
  const tower = section.out > 0;
  const low = tower ? base - ORGAN.corbel * unit : base;
  for (let face = 0; face + 1 < corners.length; face++) {
    const a = corners[face];
    const b = corners[face + 1];
    if (!a || !b) {
      continue;
    }
    const { frame, length } = faceFrame(z0, a, b);
    // A face of a tower reaches past its corners by the reach of the cornice, so that the faces
    // meet at the corners with no gap.
    const run = tower ? ([-reach, length + reach] as const) : ([0, length] as const);
    if (tower) {
      addPrism(
        list,
        frame,
        { s: run, d: [-0.004 * unit, 0.004 * unit], y: [low, base] },
        palette.caseWood,
        HALL_KIND.ornament + ORGAN_KIND,
      );
    }
    addBands(list, frame, run, base, ORGAN.impost, unit, palette, ORGAN_KIND);
    addBands(list, frame, run, top, ORGAN.cornice, unit, palette, ORGAN_KIND);
    // A gilded shaft at the front corner of a tower, between two faces.
    if (tower && face > 0) {
      const [x, , z] = framePoint(frame, 0, 0.004 * unit, 0);
      const w = 0.004 * unit;
      addBox(
        list,
        [x - w, foot, z - w],
        [x + w, top, z + w],
        palette.gold,
        HALL_KIND.ornament + ORGAN_KIND,
      );
    }
  }
  if (tower) {
    // The soffit under the corbel and the top over the cornice: fans over the plan of the tower.
    const middle: Vec3 = [(first[0] + last[0]) / 2, 0, z0 + first[1]];
    for (let face = 0; face + 1 < corners.length; face++) {
      const a = corners[face];
      const b = corners[face + 1];
      if (!a || !b) {
        continue;
      }
      const at = (p: readonly [number, number], y: number): Vec3 => [p[0], y, z0 + p[1]];
      const yTop = top + cornice;
      list.add(
        [[middle[0], yTop, middle[2]], at(a, yTop), at(b, yTop)],
        palette.caseWood,
        [middle[0], middle[2]],
        HALL_KIND.ornament + ORGAN_KIND,
        [1, 1, 1],
      );
      list.add(
        [[middle[0], low, middle[2]], at(b, low), at(a, low)],
        palette.caseWood,
        [middle[0], middle[2]],
        HALL_KIND.ornament + ORGAN_KIND,
        [0, 0, 0],
      );
    }
  }
}

/**
 * Adds a gilded urn on the top of an outer tower: a plinth, a body, a neck, a lid, and a knob.
 *
 * @param list The triangles of the shell.
 * @param at The x, the height of the foot, and the z of the middle of the urn.
 * @param unit The hall unit.
 * @param palette The colors.
 */
function addUrn(list: TriangleList, at: Vec3, unit: number, palette: HallPalette): void {
  const [x, y0, z] = at;
  let y = y0;
  for (const [half, height] of [
    [0.014, 0.01],
    [0.018, 0.028],
    [0.008, 0.008],
    [0.012, 0.006],
    [0.005, 0.012],
  ] as const) {
    const w = half * unit;
    addBox(
      list,
      [x - w, y, z - w],
      [x + w, y + height * unit, z + w],
      palette.gold,
      HALL_KIND.gilt + ORGAN_KIND,
    );
    y += height * unit;
  }
}

/**
 * Adds the organ (design 4.5, hall): the ledge on the wall behind the stage, the sections of the
 * case with their pipes and pipe shades, a post of wood between two sections, and an urn on each
 * outer tower. The faces are fixed: the organ stands on a wall
 * high over the stage, so it never hides a player. The pipes have the offset {@link FIXED_KIND},
 * because their own wash lights them. Each other face of the case has the offset
 * {@link ORGAN_KIND}, so that the wash of the stage end lights it.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addOrgan(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, z0 } = room;
  const half = ORGAN.halfWidth * unit;
  const base = room.floorY + ORGAN.base * unit;
  const front: Vec3 = [0, 0, 1];
  const margin = 0.012 * unit;
  const impost = ORGAN.impost.reduce((sum, band) => sum + band.height, 0) * unit;
  const foot = base + impost;
  const cornice = ORGAN.cornice.reduce((sum, band) => sum + band.height, 0) * unit;
  const { sections, posts } = placeSections(unit);
  for (const placed of sections) {
    addCase(list, placed, room, palette);
    addPipes(list, placed, z0, foot, unit, palette);
  }
  // A post of wood between two sections and at each end, as tall as the taller section beside it,
  // with a gilded cap.
  const tops = sections.map((placed) => foot + placed.section.top * unit);
  const postHalf = (ORGAN.post.width * unit) / 2;
  const postOut = (ORGAN.plane + ORGAN.post.out) * unit;
  const edges = posts.toSorted((a, b) => a - b);
  for (const [k, x] of edges.entries()) {
    const height = Math.max(tops[k - 1] ?? 0, tops[k] ?? 0);
    addBox(
      list,
      [x - postHalf, base, z0],
      [x + postHalf, height, z0 + postOut],
      palette.caseWood,
      HALL_KIND.ornament + ORGAN_KIND,
      ['-z', '-y'],
    );
    addBox(
      list,
      [x - postHalf - 0.002 * unit, height, z0],
      [x + postHalf + 0.002 * unit, height + cornice, z0 + postOut + 0.004 * unit],
      palette.caseWood,
      HALL_KIND.ornament + ORGAN_KIND,
      ['-z', '-y'],
    );
  }
  // An urn on each outer tower. The middle tower ends with its cornice.
  for (const placed of [sections[0], sections.at(-1)]) {
    const a = placed?.corners[0];
    const b = placed?.corners.at(-1);
    if (!placed || !a || !b) {
      continue;
    }
    const top = foot + placed.section.top * unit + cornice;
    addUrn(
      list,
      [(a[0] + b[0]) / 2, top, z0 + (ORGAN.plane + placed.section.out / 2) * unit],
      unit,
      palette,
    );
  }
  // The ledge under the case: its front, and its gilded top.
  const ledgeLow = base - ORGAN.ledge.height * unit;
  const ledgeZ = z0 + ORGAN.ledge.depth * unit;
  addFacing(
    list,
    [
      [-half - margin, ledgeLow, ledgeZ],
      [half + margin, ledgeLow, ledgeZ],
      [half + margin, base, ledgeZ],
      [-half - margin, base, ledgeZ],
    ],
    palette.caseWood,
    HALL_KIND.ledge,
    front,
  );
  addFacing(
    list,
    [
      [-half - margin, base, z0 + ORGAN.back * unit],
      [half + margin, base, z0 + ORGAN.back * unit],
      [half + margin, base, ledgeZ],
      [-half - margin, base, ledgeZ],
    ],
    palette.gold,
    HALL_KIND.rail,
    [0, 1, 0],
  );
}
