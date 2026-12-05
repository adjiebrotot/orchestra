import { Vector2, Vector3 } from 'three';

import { addFacing, addPrism } from './hall-mesh.ts';
import type { TriangleList, WallFrame } from './hall-mesh.ts';
import { ORDER, addBands, addOrderPilaster, orderLines } from './hall-order.ts';
import type { EntablatureBand } from './hall-order.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import { SPLAY } from './hall-splay.ts';
import { addNiche } from './hall-statues.ts';

/**
 * The crown of the room on the wall behind the stage (design 4.5, hall), as parts of the hall
 * unit: the decor over the stage wall, in the place of the organ of the real halls. The upper order
 * of the side walls runs on across the wall: a belt at the base line, a Corinthian pilaster at
 * each edge of a bay on a panelled pedestal, a niche with an urn in each side bay, and the
 * entablature over them. The middle bay holds a framed panel with a gilded trophy of music: a lyre
 * on crossed trumpets, hung from a ribbon with a bow. A trophy of instruments is a secular motif of
 * the music rooms of the 18th and 19th century (`docs/reference/hall-reference.md`, "Use in the
 * app").
 */
export const CROWN = {
  /** The number of bays between the pilasters: an odd number, with one bay in the middle. */
  bays: 3,
  /**
   * The pedestal under each pilaster, from the cornice of the stage wall to the belt: its half
   * width, how far it stands out of the wall, and the heights of its gilded base and of its cap.
   */
  pedestal: { half: 0.042, out: 0.034, base: 0.014, cap: 0.012 },
  /**
   * The panel of the trophy in the middle bay: its half width, the heights of its foot and of its
   * top above the floor, and the width and the depth of its gilded frame.
   */
  panel: { half: 0.082, foot: 0.68, top: 1.06, frame: 0.011, depth: 0.012 },
  /**
   * The hood over the panel, from its foot up: a fascia, a gilded bead, a corona, and a gilded
   * cyma. It reaches past the frame by the reach of its top band at each side.
   */
  hood: [
    { height: 0.008, out: 0.016, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.004, out: 0.02, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.01, out: 0.03, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.005, out: 0.034, color: 'gold', kind: HALL_KIND.ornament },
  ] satisfies readonly EntablatureBand[],
  /** The sill under the panel, from its foot up: a gilded bead and a fascia. */
  sill: [
    { height: 0.004, out: 0.016, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.01, out: 0.02, color: 'plaster', kind: HALL_KIND.ornament },
  ] satisfies readonly EntablatureBand[],
} as const;

/** The places of the parts of the crown along the wall behind the stage, in meters. */
export interface CrownPlan {
  /** The x of each pilaster, from the left. */
  readonly pilasters: readonly number[];
  /** The width of a bay between two pilasters. */
  readonly bay: number;
}

/**
 * Gives the places of the pilasters of the crown. The outer pilasters stand at the corners with the
 * slat walls, inside the wall by the half width of a pilaster, and the others divide the wall
 * between them into equal bays.
 *
 * @param room The plan.
 * @returns The places.
 */
export function crownPlan(room: HallRoom): CrownPlan {
  const half = Math.max(...ORDER.pilaster.map((block) => block.half));
  const outer = (SPLAY.inner - half) * room.unit;
  const bay = (2 * outer) / CROWN.bays;
  const pilasters = Array.from({ length: CROWN.bays + 1 }, (_, k) => -outer + k * bay);
  return { pilasters, bay };
}

/** The uniforms of the shell shader for the crown. */
export interface CrownUniforms {
  /**
   * The half width of the wall between the slat walls, and the width of a bay of the crown, in
   * meters.
   */
  readonly uCrown: { value: Vector2 };
  /**
   * The half width of the panel of the trophy, the height of its middle above the floor, and its
   * half height, in meters.
   */
  readonly uTrophy: { value: Vector3 };
}

/**
 * Gives the uniforms of the crown for the shell shader.
 *
 * @param room The plan.
 * @returns The uniforms.
 */
export function crownUniforms(room: HallRoom): CrownUniforms {
  const { unit } = room;
  const panel = CROWN.panel;
  return {
    uCrown: { value: new Vector2(SPLAY.inner * unit, crownPlan(room).bay) },
    uTrophy: {
      value: new Vector3(
        panel.half * unit,
        ((panel.foot + panel.top) / 2) * unit,
        ((panel.top - panel.foot) / 2) * unit,
      ),
    },
  };
}

/**
 * Adds the pedestal of a pilaster: a gilded base on the cornice of the stage wall, a die of dark
 * wood, and a gilded cap under the belt.
 *
 * @param list The triangles of the shell.
 * @param frame The frame of the wall behind the stage.
 * @param x The place of the pilaster.
 * @param span The height of the foot and of the top, in meters.
 * @param unit The hall unit.
 * @param palette The colors.
 */
function addPedestal(
  list: TriangleList,
  frame: WallFrame,
  x: number,
  span: readonly [number, number],
  unit: number,
  palette: HallPalette,
): void {
  const spec = CROWN.pedestal;
  const [foot, top] = span;
  const half = spec.half * unit;
  const out = spec.out * unit;
  const base = foot + spec.base * unit;
  const cap = top - spec.cap * unit;
  const kind = HALL_KIND.ornament + FIXED_KIND;
  const part = (grow: number, low: number, high: number, color: typeof palette.gold): void => {
    const h = half + grow * unit;
    addPrism(
      list,
      frame,
      { s: [x - h, x + h], d: [0, out + grow * unit], y: [low, high] },
      color,
      kind,
      ['back'],
    );
  };
  part(0.006, foot, base, palette.gold);
  part(0, base, cap, palette.caseWood);
  part(0.006, cap, top, palette.gold);
}

/**
 * Adds the panel of the trophy in the middle bay: a field that the shader draws with the trophy
 * (kind `trophy`), in a gilded frame of four bars.
 *
 * @param list The triangles of the shell.
 * @param frame The frame of the wall behind the stage.
 * @param floor The height of the floor.
 * @param unit The hall unit.
 * @param palette The colors.
 */
function addTrophyPanel(
  list: TriangleList,
  frame: WallFrame,
  floor: number,
  unit: number,
  palette: HallPalette,
): void {
  const spec = CROWN.panel;
  const half = spec.half * unit;
  const low = floor + spec.foot * unit;
  const high = floor + spec.top * unit;
  const bar = spec.frame * unit;
  const depth = spec.depth * unit;
  const field = 0.004 * unit;
  const at = (s: number, y: number): [number, number, number] => [
    frame.origin[0] + s,
    y,
    frame.origin[1] + field,
  ];
  addFacing(
    list,
    [at(-half, low), at(half, low), at(half, high), at(-half, high)],
    palette.fabric,
    HALL_KIND.trophy + FIXED_KIND,
    [0, 0, 1],
  );
  const gilt = HALL_KIND.gilt + FIXED_KIND;
  const bars: readonly (readonly [number, number, number, number])[] = [
    [-half - bar, half + bar, low - bar, low],
    [-half - bar, half + bar, high, high + bar],
    [-half - bar, -half, low, high],
    [half, half + bar, low, high],
  ];
  for (const [s0, s1, y0, y1] of bars) {
    addPrism(list, frame, { s: [s0, s1], d: [0, depth], y: [y0, y1] }, palette.gold, gilt, [
      'back',
    ]);
  }
  // The hood over the frame and the sill under it. Each reaches past the frame by its own reach.
  const hoodReach = Math.max(...CROWN.hood.map((band) => band.out)) * unit;
  const hoodRun = [-half - bar - hoodReach, half + bar + hoodReach] as const;
  addBands(list, frame, hoodRun, high + bar, CROWN.hood, unit, palette);
  const sillReach = Math.max(...CROWN.sill.map((band) => band.out)) * unit;
  const sillHeight = CROWN.sill.reduce((sum, band) => sum + band.height, 0) * unit;
  const sillRun = [-half - bar - sillReach, half + bar + sillReach] as const;
  addBands(list, frame, sillRun, low - bar - sillHeight, CROWN.sill, unit, palette);
}

/**
 * Adds the crown of the room on the wall behind the stage (design 4.5, hall): the belt, the
 * pedestals, the pilasters, the niches with their urns, and the panel of the trophy. The
 * entablature over the wall comes from `addOrder()`. The faces are fixed, and they take the
 * light of the crown of the shell shader.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addCrown(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, z0, floorY } = room;
  const lines = orderLines(room);
  const plan = crownPlan(room);
  const frame: WallFrame = { origin: [0, z0], along: [1, 0], inward: [0, 1] };
  const inner = SPLAY.inner * unit;
  const reach = Math.max(...ORDER.belt.map((band) => band.out)) * unit;
  const beltFoot = lines.base - lines.belt;
  addBands(list, frame, [-inner - reach, inner + reach], beltFoot, ORDER.belt, unit, palette);
  for (const x of plan.pilasters) {
    addPedestal(list, frame, x, [room.stageWallTop, beltFoot], unit, palette);
    addOrderPilaster(list, frame, x, [lines.base, lines.top], unit, palette);
  }
  for (let k = 0; k < CROWN.bays; k++) {
    const x = (plan.pilasters[k] ?? 0) + plan.bay / 2;
    if (Math.abs(x) < 1e-6) {
      addTrophyPanel(list, frame, floorY, unit, palette);
    } else {
      addNiche(list, { at: [x, z0], inward: [0, 1] }, floorY, unit, palette);
    }
  }
}
