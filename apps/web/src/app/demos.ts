import { DEFAULT_SCENE, isSceneId } from '@pawchestra/render/venue.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import { DEFAULT_DEMO, DEMO_IDS, PERF_60, demoInfo } from '@pawchestra/core/contract/demos.ts';
import type { DemoId, StageFile } from '@pawchestra/core/contract/demos.ts';
import type { AnthemCut } from '@pawchestra/core/contract/anthems.ts';
import { spokenTime } from './time-text.ts';

/**
 * The demo of the featured card of the page "Discover" (design 2.3): the first demo of
 * `demos/demos.json`, because this fork has its own demo list.
 */
export const FEATURED_DEMO: DemoId = DEMO_IDS[0] ?? '';

/**
 * Gives the `aria-label` of a demo row (design 2.8). A screen reader reads the texts of the row
 * with no pause between them, for example "printemps4:40Lili".
 */
export function demoRowLabel(id: DemoId): string {
  const demo = demoInfo(id);
  const length = demo.lengthSec > 0 ? spokenTime(demo.lengthSec) : '';
  const parts = demo.anthem
    ? [demo.anthem.country, demo.title, anthemCutText(demo.anthem.cut), length]
    : [demo.title, demo.composer, length];
  return parts.filter((part) => part !== '').join(', ');
}

/** Gives the name of the category of an anthem file in the tab "Music" (design 2.8). */
export function anthemCutText(cut: AnthemCut): string {
  return cut === 'full' ? 'Full' : 'Chorus';
}

export function isDemoId(value: string): value is DemoId {
  return DEMO_IDS.some((id) => id === value);
}

/**
 * Gives the URL of the MIDI file of a demo: a file of the site, or for an anthem the file on the
 * anthem site (design 8.1, 8.2).
 */
export function demoUrl(id: DemoId, base: string): string {
  return demoInfo(id).anthem?.url ?? `${base}demos/${id}.mid`;
}

/**
 * Selects the file of `#demo=<id>` (design 2.2, 9.5). `#demo=perf-60` works only on the dev server.
 * Gives `null` for a site with no demo: then the first screen asks for a MIDI file.
 */
export function fileFromHash(hash: string, devServer: boolean): StageFile | null {
  const value = new URLSearchParams(hash.replace(/^#/u, '')).get('demo') ?? '';
  if (devServer && value === PERF_60) {
    return PERF_60;
  }
  return isDemoId(value) ? value : DEFAULT_DEMO;
}

/** Builds the optional `film=1` and `scene=<id>` hash segments (design 2.2, 10.3). */
export function hashOptions(film: boolean, scene: SceneId): string[] {
  const parts: string[] = [];
  if (film) {
    parts.push('film=1');
  }
  if (scene !== DEFAULT_SCENE) {
    parts.push(`scene=${scene}`);
  }
  return parts;
}

/** Gives the URL hash of a demo (design 2.2). */
export function demoHash(id: DemoId, film = false, scene: SceneId = DEFAULT_SCENE): string {
  return `#${[`demo=${id}`, ...hashOptions(film, scene)].join('&')}`;
}

export function filmFromHash(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/u, '')).get('film') === '1';
}

export function sceneFromHash(hash: string): SceneId {
  const value = new URLSearchParams(hash.replace(/^#/u, '')).get('scene') ?? '';
  return isSceneId(value) ? value : DEFAULT_SCENE;
}
