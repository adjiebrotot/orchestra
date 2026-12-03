import { MeshBuilder } from '../models/mesh.ts';
import type { Rgb } from '../models/mesh.ts';
import { STAGE_COLORS } from '../models/props.ts';
import {
  PLANK_LENGTH,
  PLANK_LINE_WIDTH,
  PLANK_WIDTH,
  plankColor,
  plankHash,
} from '../models/stage.ts';
import type { StageParts } from '../models/stage.ts';
import { hallRoom } from './hall.ts';
import type { HallRoom } from './hall-room.ts';
import type { StageStyle } from './stage.ts';
import { WALNUT_STAGE } from './stage.ts';

/** The box of the stage top of the hall: the least and the largest x, then z, in meters. */
type StageBox = readonly [x0: number, x1: number, z0: number, z1: number];

/**
 * Adds a rectangle of the stage top at y = 0, as two triangles that face up.
 *
 * @param builder The builder.
 * @param box The least and the largest x, then the least and the largest z.
 * @param color The linear color.
 */
function addTopRect(builder: MeshBuilder, box: StageBox, color: Rgb): void {
  const [x0, x1, z0, z1] = box;
  builder.add([x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0], { color });
}

/**
 * Adds the boards of the stage top of the hall: rows from the wall behind the stage to the front
 * edge, and in each row boards of several lengths from one side wall to the other, with a dark
 * line between two boards. The rows and the boards follow the rules of the planks of the stage
 * of the layout (`models/stage.ts`), so the boards have its tones and its lines.
 *
 * @param builder The builder.
 * @param box The area of the boards.
 */
function addBoards(builder: MeshBuilder, box: StageBox): void {
  const [left, right, back, front] = box;
  const half = PLANK_LINE_WIDTH / 2;
  const rows = Math.ceil((front - back) / PLANK_WIDTH - 1e-9);
  for (let row = 0; row < rows; row++) {
    const z0 = back + row * PLANK_WIDTH;
    const z1 = Math.min(z0 + PLANK_WIDTH, front);
    const isLast = row === rows - 1;
    const plankZ0 = row === 0 ? z0 : z0 + half;
    const plankZ1 = isLast ? z1 : z1 - half;
    if (!isLast) {
      addTopRect(builder, [left, right, plankZ1, z1 + half], STAGE_COLORS.seam);
    }
    // The first board of a row starts at a staggered place, before the left wall.
    let x0 = left - plankHash(row, -1) * (PLANK_LENGTH.min + PLANK_LENGTH.extra);
    for (let index = 0; x0 < right - 1e-9; index++) {
      const x1 = x0 + PLANK_LENGTH.min + PLANK_LENGTH.extra * plankHash(row, index);
      const plankLeft = x0 <= left ? left : x0 + half;
      const plankRight = x1 >= right ? right : x1 - half;
      if (plankRight > plankLeft) {
        addTopRect(builder, [plankLeft, plankRight, plankZ0, plankZ1], plankColor(row, index));
      }
      if (x1 < right) {
        addTopRect(builder, [plankRight, x1 + half, plankZ0, plankZ1], STAGE_COLORS.seam);
      }
      x0 = x1;
    }
  }
}

/**
 * Gives the area of the stage top of the hall: from the left wall to the right wall, and from the
 * wall behind the stage to the front edge.
 *
 * @param room The plan.
 * @returns The box.
 */
function stageBox(room: HallRoom): StageBox {
  return [room.x0, room.x1, room.z0, room.stageFront];
}

/**
 * Gives the parts of the stage of the concert hall (design 4.5, hall): boards across the full
 * width of the room. The top of the stage is at y = 0, as the podium of the layout. The board
 * lines, the boards, and the finish are the same as those of the walnut stage, so the stage has
 * no seam, no notch at a corner, and no overlap of two faces. The front of the stage and its edge
 * are in the shell of the hall (`addApron()`), so the mesh has no edge.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The top and the edge.
 */
export function hallStageParts(stageSide: number): StageParts {
  const room = hallRoom(stageSide);
  return {
    addTop: (builder) => {
      addBoards(builder, stageBox(room));
    },
    addEdge: () => {},
  };
}

/**
 * Gives the style of the stage of the concert hall (design 4.5, hall): the boards of
 * {@link hallStageParts} with the walnut surface.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The style.
 */
export function hallStage(stageSide: number): StageStyle {
  return { parts: hallStageParts(stageSide), surface: WALNUT_STAGE.surface };
}
