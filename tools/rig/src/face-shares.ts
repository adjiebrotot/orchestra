/**
 * Gives the share of the samples in which each named face of a body skin folds, for `--faces-of`
 * of `pnpm hold-fit` and `pnpm fold-probe`. The face indices are those of `pnpm fold-probe --faces`.
 */
import type { SampleSet } from './fold-probe.ts';

export interface FaceShare {
  readonly face: number;
  /** From 0 to 1, or `null` for a set with no sample. */
  readonly shares: Readonly<Record<SampleSet, number | null>>;
}

export function faceShares(
  samples: Readonly<Record<SampleSet, number>>,
  folds: (face: number) => Readonly<Record<SampleSet, number>> | undefined,
  faces: readonly number[],
): FaceShare[] {
  return faces.map((face) => {
    const own = folds(face);
    const share = (set: SampleSet): number | null =>
      samples[set] > 0 ? (own?.[set] ?? 0) / samples[set] : null;
    return { face, shares: { rest: share('rest'), play: share('play'), lift: share('lift') } };
  });
}

export function foldShareText(share: number | null): string {
  return share === null ? '-' : `${(100 * share).toFixed(1)}%`;
}

export function faceList(value: string, option: string): number[] {
  return value.split(',').map((text) => {
    const face = Number(text);
    if (text.trim() === '' || !Number.isInteger(face) || face < 0) {
      throw new Error(
        `The option ${option} takes the indices of faces, such as 617,618, and not "${value}".`,
      );
    }
    return face;
  });
}
