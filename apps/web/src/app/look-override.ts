import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import { applyLook, parseLook, soloSeats } from '@pawchestra/render/look-values.ts';
import type { StageScene } from '@pawchestra/render/stage-scene.ts';
import type { App } from './app.ts';

// Dev-only `?look=` override (design 9.3). First import of `src/main.ts` so it changes values
// before app modules load. The production build drops this code.
if (import.meta.env.DEV) {
  const text = new URLSearchParams(location.search).get('look');
  if (text) {
    for (const change of applyLook(parseLook(text))) {
      console.info(`look override ${change.path}: ${change.before} -> ${change.after}`);
    }
  }
}

/**
 * Solos the seats of `?solo=` after the first piece loads, because a new piece resets seat flags
 * (design 6.6). Only the dev server calls it.
 */
export function soloFromQuery(app: App, scene: StageScene): void {
  const text = new URLSearchParams(location.search).get('solo');
  if (text === null) {
    return;
  }

  // The scene keeps its layout private, so the solo reads the layout of each call of show().
  let layout: SceneLayout | null = null;
  const show = scene.show.bind(scene);
  scene.show = (prepared) => {
    layout = prepared.view.layout;
    show(prepared);
  };

  const wait = (): void => {
    const buttons = document.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Seats"] button[aria-label^="Solo "]',
    );
    if (!app.plan || !layout || buttons.length === 0) {
      requestAnimationFrame(wait);
      return;
    }
    const seats = soloSeats(text, layout.players);
    for (const seat of seats) {
      buttons[seat]?.click();
    }
    console.info(`look override solo ${text}: seats ${seats.join(', ')}`);
  };
  requestAnimationFrame(wait);
}
