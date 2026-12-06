import { INSTRUMENT_COLORS } from '../colors.ts';
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { transform } from '../mesh.ts';
import { toQuat, toVec3 } from '../tuples.ts';
import type { Vec3 } from '../tuples.ts';
import { icosphere } from '../primitives.ts';
import { PieceBuilder, hold, pieceSize } from './piece.ts';
import type { InstrumentModel } from './types.ts';

/** Tip distance from the grip, in meters (design 4.6). At 0.40 m, the baton looked short. */
export const BATON_TIP = 0.49;

/** Half length of the handle behind the grip, in meters. */
export const BATON_BUTT = 0.0256;

/** In meters. */
const HANDLE_RADIUS = 0.016;

/** Radii at the grip and the tip, in meters. At 3 mm, the stick was too thin on the stage. */
const BATON_RADII = [0.008, 0.0045] as const;

/** Turn toward the thumb in the plane of the palm (`conductor-technique.md`, section 7a). */
const STICK_TO_THUMB = 30 * MathUtils.DEG2RAD;

/**
 * Turn from the fingers toward the palm (`conductor-technique.md`, section 7a). In the plane of
 * the palm, the stick ran through the Tripo bear's paw out the claw tips and bent the wrist 41° to
 * 59° during the beat.
 */
const STICK_TO_PALM = 40 * MathUtils.DEG2RAD;

/** Unit direction of the stick in the bind pose, in model axes (design 4.6). */
export const BATON_ALONG: Vec3 = [
  -Math.sin(STICK_TO_PALM),
  -Math.cos(STICK_TO_PALM) * Math.cos(STICK_TO_THUMB),
  -Math.cos(STICK_TO_PALM) * Math.sin(STICK_TO_THUMB),
];

/** Unit top axis of the baton in the bind pose, turned 30° from +x toward the thumb. */
export const BATON_TOP: Vec3 = topOf(BATON_ALONG, 30);

function topOf(along: Vec3, degrees: number): Vec3 {
  const stick = new Vector3(...along);
  const angle = MathUtils.DEG2RAD * degrees;
  const top = new Vector3(Math.cos(angle), 0, -Math.sin(angle));
  return toVec3(top.addScaledVector(stick, -top.dot(stick)).normalize());
}

/**
 * Offset from the right palm point, in head heights. At (-0.08, 0.09, 0.02), the stick exited the
 * middle of the palm and ran 2 cm under the paw. Measured with `pnpm wind-grip conductor`.
 */
const BATON_GRIP: Vec3 = [0.0235, 0.09, -0.147];

/** Builds the baton with the grip at the origin and the stick along +x (design 4.6). */
export function buildBaton(): InstrumentModel {
  const color = INSTRUMENT_COLORS.baton;
  const piece = new PieceBuilder();
  piece.add(
    icosphere(HANDLE_RADIUS),
    color,
    transform([0, 0, 0], undefined, [BATON_BUTT / HANDLE_RADIUS, 1, 1]),
  );
  piece.taper([0.02, 0, 0], [BATON_TIP, 0, 0], BATON_RADII[0], BATON_RADII[1], 6, color);
  // The x axis of the baton turns along the fingers, and its y axis to the top.
  const xAxis = new Vector3(...BATON_ALONG);
  const yAxis = new Vector3(...BATON_TOP);
  const turn = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(xAxis, yAxis, new Vector3().crossVectors(xAxis, yAxis)),
  );
  const baton = piece.build('baton', hold('palmR', BATON_GRIP, toQuat(turn)));
  const tip = [BATON_TIP, 0, 0] as const;
  return {
    id: 'baton',
    parent: 'chest',
    pieces: [baton],
    grips: { palmL: null, palmR: { bone: 'baton', at: [0, 0, 0] }, mouth: null, chin: null },
    targets: [{ kind: 'tip', bone: 'baton', from: tip, to: tip, normal: [1, 0, 0], keys: null }],
    size: pieceSize(baton),
  };
}
