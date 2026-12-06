import { gzipSync } from 'node:zlib';

/** Design 4.4, 7.2. */
interface BodyBudget {
  readonly triangles: number;
  /** In bytes after gzip. */
  readonly meshGzip: number;
}

/** Enforced by `pnpm body-module` against the 1 MB first-download limit (design 4.4, 7.2). */
export const BODY_BUDGET: BodyBudget = { triangles: 7_800, meshGzip: 49_000 };

/** The rhino and bear sources have about 5,700 faces against 3,500 for others; the hippo raise shapes add 1,175 bytes. */
const BODY_BUDGET_EXCEPTIONS: ReadonlyMap<string, BodyBudget> = new Map([
  ['rhino', { triangles: 12_000, meshGzip: 70_000 }],
  ['hippo', { triangles: 7_800, meshGzip: 50_000 }],
  ['bear', { triangles: 11_200, meshGzip: 59_000 }],
]);

export function bodyBudget(animal: string): BodyBudget {
  return BODY_BUDGET_EXCEPTIONS.get(animal) ?? BODY_BUDGET;
}

/** Matches `pnpm size` using the default zlib level (design 7.2). */
export function gzipSize(text: string): number {
  return gzipSync(text).byteLength;
}
