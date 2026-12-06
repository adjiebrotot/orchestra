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
   * One cover width, in meters. Grips at 0.19 m from the spine pushed the flippers 2.7 cm into the
   * chest; at 0.23 m that dropped to 1.5 cm.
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
   * Forward of the head center, in head heights. At 1.1 H, the palms missed the grips by 74 mm; at
   * 0.74 H, the miss is at most 1 mm.
   */
  forward: 0.74,
  /** Lean back toward the eyes, in radians. */
  tilt: 35 * MathUtils.DEG2RAD,
  /**
   * Grip inset from the outer edge of each cover, in meters (negative is outside the edge). At
   * +3 cm on a 0.26 m cover, the flippers pierced the cover; at -3 cm with 1 cm forward, the tips
   * stood off it.
   */
  gripIn: -0.02,
  /** Grip offset in front of the cover plane, in meters. At 2 cm, the palms missed by 5.5 mm. */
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
