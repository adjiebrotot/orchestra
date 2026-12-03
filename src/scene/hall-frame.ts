import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox } from './hall-mesh.ts';
import type { BoxFace, TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The gilded frame around the stage end (design 4.5, hall), as parts of the hall unit. The frame
 * stands on the wall behind the stage and holds the stage wall and the organ, as the frame of the
 * stage of Symphony Hall in Boston. It has a pier at each side, a lintel across the top with a
 * cornice, and a cartouche with a pediment in the middle.
 */
export const FRAME = {
  /** The distance from the stage axis to the inner edge of a pier. It stays outside the doors. */
  opening: 0.67,
  /** The width of a pier, and the height of the lintel. */
  border: 0.07,
  /** The height of the underside of the lintel above the floor. The organ stands under it. */
  lintel: 1.16,
  /** How far the piers and the lintel stand out from the wall. */
  depth: 0.045,
  /** The plinth of a pier: its height, and how far it is wider than the pier at each side. */
  plinth: { height: 0.06, extra: 0.01 },
  /** The bead on the inner edge: its width, and how far it stands out more than the pier. */
  bead: { width: 0.012, out: 0.016 },
  /** The two steps of the cornice over the lintel: their heights and how far each stands out more. */
  cornice: [
    { height: 0.012, out: 0.012 },
    { height: 0.008, out: 0.026 },
  ],
  /** The cartouche in the middle of the top: its half width, its height, and its extra depth. */
  cartouche: { half: 0.07, height: 0.08, out: 0.02 },
  /** The height of the pediment over the cartouche. */
  pediment: 0.05,
} as const;

/** The faces that rest on the wall or on the part below: the back and the foot. */
const BACK: readonly BoxFace[] = ['-z', '-y'];

/**
 * Adds the gilded frame around the stage end: the piers with their plinths and beads, the lintel
 * with its bead and its two-step cornice, and the cartouche with a pediment. The faces are fixed
 * ({@link FIXED_KIND}): they stand on the wall, so they never hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addFrame(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, floorY, z0 } = room;
  const gilt = HALL_KIND.gilt + FIXED_KIND;
  const block = HALL_KIND.ornament + FIXED_KIND;
  const frame = FRAME;
  const inner = frame.opening * unit;
  const outer = (frame.opening + frame.border) * unit;
  const depth = frame.depth * unit;
  const low = room.floorY + frame.lintel * unit;
  const high = low + frame.border * unit;
  const box = (
    x: readonly [number, number],
    y: readonly [number, number],
    out: number,
    color: Rgb,
    kind: number,
    skip: readonly BoxFace[] = BACK,
  ): void => {
    const min: Vec3 = [x[0], y[0], z0];
    const max: Vec3 = [x[1], y[1], z0 + out];
    addBox(list, min, max, color, kind, skip);
  };
  for (const side of [-1, 1]) {
    const [a, b] = side < 0 ? [-outer, -inner] : [inner, outer];
    box([a, b], [floorY, high], depth, palette.gold, gilt);
    // The bead on the inner edge of the pier, and the plinth at its foot.
    const bead = frame.bead.width * unit;
    const beadX: [number, number] = side < 0 ? [b, b + bead] : [a - bead, a];
    box(beadX, [floorY, low], depth + frame.bead.out * unit, palette.gold, block);
    const extra = frame.plinth.extra * unit;
    const plinthY: [number, number] = [floorY, floorY + frame.plinth.height * unit];
    box([a - extra, b + extra], plinthY, depth + extra, palette.plaster, block);
  }
  // The lintel across the top, and the bead under it.
  box([-outer, outer], [low, high], depth, palette.gold, gilt);
  const beadLow = frame.bead.width * unit;
  box([-inner, inner], [low - beadLow, low], depth + frame.bead.out * unit, palette.gold, block);
  // The cornice over the lintel.
  let top = high;
  for (const step of frame.cornice) {
    const next = top + step.height * unit;
    const out = depth + step.out * unit;
    box(
      [-outer - step.out * unit, outer + step.out * unit],
      [top, next],
      out,
      palette.plaster,
      block,
    );
    top = next;
  }
  // The cartouche with a pediment on the middle of the cornice.
  const half = frame.cartouche.half * unit;
  const cartouche = top + frame.cartouche.height * unit;
  box([-half, half], [top, cartouche], depth + frame.cartouche.out * unit, palette.gold, gilt);
  const front = z0 + depth + frame.cartouche.out * unit + 0.002 * unit;
  const apex = cartouche + frame.pediment * unit;
  list.add(
    [
      [-half * 1.15, cartouche, front],
      [half * 1.15, cartouche, front],
      [0, apex, front],
    ],
    palette.gold,
    [0, z0],
    gilt,
    [0, 0, 1],
  );
}
