import { gzipSync } from 'node:zlib';

/** The size limits of one body (design 4.4, 7.2). */
export interface BodyBudget {
  /** The most triangles of the mesh of the body module. */
  readonly triangles: number;
  /** The largest gzip size of the packed mesh (`mesh` of the body module), in bytes. */
  readonly meshGzip: number;
}

/**
 * The budget of a body (design 4.4, 7.2): a little above the largest Tripo body that is not in
 * {@link BODY_BUDGET_EXCEPTIONS}, the hippo with 7,582 triangles and a mesh of 48,005 bytes after
 * gzip. `pnpm body-module` stops above it. The bodies that the default demo casts are in the
 * first download, so their meshes count against the limit of 1 MB.
 */
export const BODY_BUDGET: BodyBudget = { triangles: 7_800, meshGzip: 49_000 };

/**
 * The bodies with a budget of their own. The Tripo P2 sources of the rhino and the bear have 5,703
 * and 5,646 faces, and each other source has about 3,500. So the rhino has 11,746 triangles and a
 * mesh of 68,138 bytes after gzip, and the bear has 11,055 triangles and a mesh of 57,715 bytes
 * after gzip. The three raise shapes of the bow arm of the hippo add 1,175 bytes to its mesh of
 * 48,135 bytes after gzip.
 */
export const BODY_BUDGET_EXCEPTIONS: ReadonlyMap<string, BodyBudget> = new Map([
  ['rhino', { triangles: 12_000, meshGzip: 70_000 }],
  ['hippo', { triangles: 7_800, meshGzip: 50_000 }],
  ['bear', { triangles: 11_200, meshGzip: 59_000 }],
]);

/**
 * Gives the budget of a body.
 *
 * @param animal The id of the animal, which is also the name of its body.
 * @returns The budget of its exception, or {@link BODY_BUDGET}.
 */
export function bodyBudget(animal: string): BodyBudget {
  return BODY_BUDGET_EXCEPTIONS.get(animal) ?? BODY_BUDGET;
}

/**
 * Gives the gzip size of a text, with the default level of Node zlib, as `pnpm size` measures the
 * first download (design 7.2).
 *
 * @param text The text, such as the packed mesh of a body.
 * @returns The size after gzip, in bytes.
 */
export function gzipSize(text: string): number {
  return gzipSync(text).byteLength;
}
