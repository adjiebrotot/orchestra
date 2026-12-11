import { MathUtils, Quaternion, Vector3 } from 'three';
import { INSTRUMENT_COLORS, SCENE_COLORS } from '../colors.ts';
import { transform } from '../mesh.ts';
import { toQuat, toVec3 } from '../tuples.ts';
import type { Vec3 } from '../tuples.ts';
import { box } from '../primitives.ts';
import { PieceBuilder, hold, pieceSize } from './piece.ts';
import type { InstrumentModel } from './types.ts';

/**
 * Sizes and hold of the choir folder (design 4.6). The spine runs along y through the origin and
 * the covers open toward +z. Tunable via `--set folder.<key>=<value>`
 * (`tools/rig/src/hold-sets.ts`).
 */
export const CHOIR_FOLDER = {
  /**
   * One cover width, in meters. Grips at 0.19 m from the spine pushed the flippers into the chest,
   * and less deep at 0.23 m.
   */
  width: 0.2,
  /** In meters. */
  height: 0.27,
  /** Angle of each cover from the x-y plane, in radians. */
  open: 15 * MathUtils.DEG2RAD,
  /**
   * Below the head center, in head heights, as low as the penguin flippers reach past the belly.
   */
  drop: 1.25,
  /**
   * Forward of the head center, in head heights. At 1.1 H, the palms missed the grips. At 0.74 H,
   * the miss is almost zero.
   */
  forward: 0.74,
  /** Lean back toward the eyes, in radians. */
  tilt: 35 * MathUtils.DEG2RAD,
  /**
   * Grip inset from the outer edge of each cover, in meters (negative is outside the edge). At
   * +3 cm on a 0.26 m cover, the flippers pierced the cover. At -3 cm with 1 cm forward, the tips
   * stood off it.
   */
  gripIn: -0.02,
  /** Grip offset in front of the cover plane, in meters. At 2 cm, the palms missed. */
  gripFront: 0,
};

/** Design 4.6. */
export function buildChoirFolder(): InstrumentModel {
  const f = CHOIR_FOLDER;
  const piece = new PieceBuilder();
  const outer: Vec3[] = [];
  for (const side of [-1, 1]) {
    // Each cover turns around the spine, so that its outer edge comes to the singer.
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -side * f.open);
    const rotation = toQuat(turn);
    const middle = new Vector3((side * f.width) / 2, 0, 0).applyQuaternion(turn);
    piece.add(
      box(f.width, f.height, 0.006),
      INSTRUMENT_COLORS.folder,
      transform(toVec3(middle), rotation),
    );
    const page = new Vector3((side * (f.width - 0.02)) / 2, 0, 0.005).applyQuaternion(turn);
    piece.add(
      box(f.width - 0.03, f.height - 0.03, 0.004),
      SCENE_COLORS.sheet,
      transform(toVec3(page), rotation),
    );
    outer.push(
      toVec3(
        new Vector3(side * (f.width - f.gripIn), -f.height / 4, -f.gripFront).applyQuaternion(turn),
      ),
    );
  }
  const instrument = piece.build(
    'instrument',
    hold(
      'head',
      [0, -f.drop, -f.forward],
      toQuat(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -f.tilt)),
    ),
  );
  const [left = [0, 0, 0], right = [0, 0, 0]] = outer;
  return {
    id: 'choir-folder',
    parent: 'chest',
    pieces: [instrument],
    grips: {
      palmL: { bone: 'instrument', at: left },
      palmR: { bone: 'instrument', at: right },
      mouth: null,
      chin: null,
    },
    targets: [],
    size: pieceSize(instrument),
  };
}

/** The margin of a logo inside the edges of a cover of the choir folder, in meters. */
const LOGO_MARGIN = 0.02;

/** The gap of a logo in front of the outer face of a cover, in meters. */
const LOGO_GAP = 0.0015;

/**
 * Gives the corners of a logo on the outer face of a cover of the choir folder (design 4.5,
 * folder logo), in the axes of the folder piece. The logo keeps the aspect of its image and fits
 * inside the cover with a margin.
 *
 * @param side -1 for the front cover, at the left of the singer, or 1 for the back cover.
 * @param aspect The height over the width of the image.
 * @returns The corners at the lower left, the lower right, the upper right, and the upper left, as
 *   a viewer in front of the singer sees the cover.
 */
export function folderLogoCorners(side: -1 | 1, aspect: number): [Vec3, Vec3, Vec3, Vec3] {
  const f = CHOIR_FOLDER;
  const roomW = f.width - 2 * LOGO_MARGIN;
  const roomH = f.height - 2 * LOGO_MARGIN;
  const fit = Math.min(roomW, roomH / Math.max(0.05, aspect));
  const hw = fit / 2;
  const hh = (fit * aspect) / 2;
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -side * f.open);
  const cx = (side * f.width) / 2;
  const z = -0.003 - LOGO_GAP;
  // A viewer at -z sees the +x side at the left.
  const corner = (x: number, y: number): Vec3 =>
    toVec3(new Vector3(cx + x, y, z).applyQuaternion(turn));
  return [corner(hw, -hh), corner(-hw, -hh), corner(-hw, hh), corner(hw, hh)];
}
