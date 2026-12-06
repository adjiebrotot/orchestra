/** The step of a packed coordinate, in meters. */
export const PACKED_STEP = 2.5e-4;

/** Packs a coordinate in meters into steps of {@link PACKED_STEP}, symmetric around 0. */
export function packCoordinate(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value) / PACKED_STEP) + 0;
}
