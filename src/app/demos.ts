import { DEFAULT_SCENE, isSceneId } from '../scene/venue.ts';
import type { SceneId } from '../scene/venue.ts';
import { DEFAULT_DEMO, DEMOS, PERF_60, isDemoId } from '../contract/demos.ts';
import type { DemoId, StageFile } from '../contract/demos.ts';
import { spokenTime } from './time-text.ts';

/**
 * Gives the `aria-label` of the row of a demo in the demo list (design 2.8): the title, the
 * composer, and the spoken length. A screen reader reads the texts of the row with no pause
 * between them, for example "printemps4:40Lili".
 *
 * @param id The demo.
 * @returns The label, for example "Symphony No. 8, Op. 93: II, Ludwig van Beethoven, 3 minutes 40
 *   seconds".
 */
export function demoRowLabel(id: DemoId): string {
  const demo = DEMOS[id];
  return `${demo.title}, ${demo.composer}, ${spokenTime(demo.lengthSec)}`;
}

/**
 * Selects the file of the URL hash `#demo=<id>` (design 2.2). Only on the dev server,
 * `#demo=perf-60` gives `perf-60.mid` (9.5).
 *
 * @param hash The hash of the URL, for example `#demo=beethoven-9`, or '' for none.
 * @param devServer True on the dev server.
 * @returns The file of the hash, or the default demo for a missing or unknown id.
 */
export function fileFromHash(hash: string, devServer: boolean): StageFile {
  const value = new URLSearchParams(hash.replace(/^#/u, '')).get('demo') ?? '';
  if (devServer && value === PERF_60) {
    return PERF_60;
  }
  return isDemoId(value) ? value : DEFAULT_DEMO;
}

/**
 * Gives the URL hash of a demo (design 2.2).
 *
 * @param id The demo.
 * @param film True to start the piece in Cinematic mode at the first play.
 * @param scene The venue around the stage. The default venue adds no parameter.
 * @returns The hash, for example `#demo=beethoven-9` or `#demo=beethoven-9&scene=christmas-town`.
 */
export function demoHash(id: DemoId, film = false, scene: SceneId = DEFAULT_SCENE): string {
  const parts = [`demo=${id}`];
  if (film) {
    parts.push('film=1');
  }
  if (scene !== DEFAULT_SCENE) {
    parts.push(`scene=${scene}`);
  }
  return `#${parts.join('&')}`;
}

/**
 * Tells if the URL hash asks for Cinematic mode at the first play: `film=1` (design 2.2).
 *
 * @param hash The hash of the URL, for example `#demo=beethoven-9&film=1`, or '' for none.
 * @returns True for `film=1`.
 */
export function filmFromHash(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/u, '')).get('film') === '1';
}

/**
 * Selects the venue of the URL hash `#scene=<id>` (design 2.2, 4.5).
 *
 * @param hash The hash of the URL, for example `#demo=beethoven-9&scene=christmas-town`, or ''.
 * @returns The venue of the hash, or {@link DEFAULT_SCENE} for a missing or unknown id.
 */
export function sceneFromHash(hash: string): SceneId {
  const value = new URLSearchParams(hash.replace(/^#/u, '')).get('scene') ?? '';
  return isSceneId(value) ? value : DEFAULT_SCENE;
}
