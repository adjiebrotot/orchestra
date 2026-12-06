// The look override of the dev server is the first import, so that it changes the look values
// before the other modules read them at their load (`src/app/look-override.ts`).
import { pageOfPath } from './app/pages.ts';
import { soloFromQuery } from './app/look-override.ts';
import { inject } from '@vercel/analytics';
import { App } from './app/app.ts';
import { ACCOUNTS, checkFeatureFlags } from './app/accounts.ts';
import { loadBodies } from './app/body-loads.ts';
import { filmFromHash, sceneFromHash } from './app/demos.ts';
import { DEFAULT_DEMO } from '@pawchestra/core/contract/demos.ts';
import type { DevHook } from './app/dev-hook.ts';
import { NO_WEBGL2_TEXT } from './app/messages.ts';
import { linkTarget } from './app/piece-link.ts';
import { yieldToMain } from '@pawchestra/render/slices.ts';
import { probeWebgl2 } from './app/webgl.ts';
import { isBodyName } from '@pawchestra/core/models/body.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import { watchPixelRatio } from '@pawchestra/render/pixel-ratio.ts';
import { startTierOf } from '@pawchestra/render/quality.ts';
import { StageScene } from '@pawchestra/render/stage-scene.ts';
import { showFullPageMessage } from './ui/full-page-message.ts';

/** True in the build of `pnpm deploy:vercel` (`vite.config.ts`, design 2.7). */
declare const PAWCHESTRA_ANALYTICS: boolean;

/**
 * The time after the first piece shows until the chunk `library` loads for the top nav, in ms
 * (design 2.3, 10.10). The first frames of the stage run before it.
 */
const LIBRARY_PRELOAD_MS = 2000;

/**
 * Makes the scene of the stage, or gives `null` for a browser with no WebGL2 (design 2.6). The
 * renderer can also fail to make its context, for example with no GPU. The probe, the renderer,
 * and the app each start in a later task, so that no task of the load blocks the page (design
 * 7.2).
 *
 * @param canvas The canvas of the stage.
 * @returns The scene, or `null` with no WebGL2.
 */
async function createScene(canvas: HTMLCanvasElement): Promise<StageScene | null> {
  await yieldToMain();
  const targetFormat = probeWebgl2(document.createElement('canvas'));
  if (targetFormat === null) {
    return null;
  }
  await yieldToMain();
  let scene: StageScene;
  try {
    scene = new StageScene(canvas, {
      tier: startTierOf(window),
      devicePixelRatio: window.devicePixelRatio,
      targetFormat,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
  } catch (error) {
    console.error(error);
    return null;
  }
  // The app with its UI starts in a later task too.
  await yieldToMain();
  return scene;
}

/**
 * Gives the smoke test the values of the page. Only the dev server calls it.
 *
 * @param app The app.
 * @param scene The 3D scene of the app.
 */
function installDevHook(app: App, scene: StageScene): void {
  const hook: DevHook = {
    get songTime() {
      return app.songTime;
    },
    get cameraMode() {
      return app.cameraMode;
    },
    get cameraPosition() {
      return scene.cameraPosition ?? [];
    },
    get cameraLook() {
      return scene.cameraLook ?? [];
    },
    get cameraFov() {
      return scene.cameraFov ?? 0;
    },
    get instruments() {
      return app.plan?.players.map((p) => p.instrument) ?? [];
    },
    rotation(player, bone) {
      const rotations = app.poses?.players[player]?.rotations;
      const i = boneIndex(bone) * 4;
      return rotations ? [...rotations.subarray(i, i + 4)] : [];
    },
  };
  window.pawchestra = hook;
}

/**
 * Starts the app on the canvas of the stage, and runs its frames.
 *
 * @param canvas The canvas of the stage.
 * @param scene The 3D scene on the canvas.
 */
function start(canvas: HTMLCanvasElement, scene: StageScene): void {
  const app = new App(canvas, scene);
  const resize = (): void => {
    scene.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
  };
  // The setting "Frame rate" can skip some frames of the browser (design 2.6).
  const frame = (nowMs: number): void => {
    if (app.frameDue(nowMs)) {
      app.frame();
    }
    requestAnimationFrame(frame);
  };
  window.addEventListener('resize', resize);
  watchPixelRatio(window, resize);
  // The first size comes after the layout of the page: a read of the canvas size before it
  // forces the layout inside this task (design 7.2).
  const firstSize = new ResizeObserver(() => {
    firstSize.disconnect();
    resize();
  });
  firstSize.observe(canvas);
  if (import.meta.env.DEV) {
    installDevHook(app, scene);
    soloFromQuery(app, scene);
  }
  // The path `/m/<id>` opens a piece of a library, and the URL hash `#demo=<id>` a demo (design
  // 2.2, 10.3). A change of the address shows its piece. It is no user gesture, so the first
  // screen waits for a click.
  window.addEventListener('popstate', () => {
    // A path of a page shows the page, and the piece stays (design 2.3).
    if (ACCOUNTS && app.followPath(location.pathname)) {
      return;
    }
    // The hash `#library` only opens the library, and the piece stays (design 10.2).
    if (!ACCOUNTS || !app.showHashPanel(location.hash)) {
      openAddress(app).catch(reportError);
    }
  });
  // The paths `/discover` and `/create` open their pages over the stage (design 2.3).
  if (ACCOUNTS) {
    app.showPage(pageOfPath(location.pathname, import.meta.env.BASE_URL, ACCOUNTS), false);
  }
  // The library opens after the first piece shows, because a new piece clears the message of a
  // failed sign-in.
  const hash = location.hash;
  openAddress(app)
    .then(() => {
      if (ACCOUNTS) {
        app.showHashPanel(hash);
        // The top nav shows "Sign in" or the account, so the chunk `library` loads soon after the
        // first piece shows, also on the stage (design 2.3, 10.10).
        setTimeout(() => {
          app.preloadLibrary();
        }, LIBRARY_PRELOAD_MS);
      }
      // The agent tools load after the first frame of the first piece, and only in a browser
      // with WebMCP, so that each other browser loads no byte of them (design 12.6).
      if ('modelContext' in document) {
        requestAnimationFrame(() => {
          import('./agent/main.ts')
            .then(({ startAgentTools }) => {
              startAgentTools(app.agentControls(), {
                scoreText: () => import('./agent/score-text.ts'),
                libraryTools: () => import('./agent/library-tools.ts'),
              });
            })
            .catch(reportError);
        });
      }
    })
    .catch(reportError);
  requestAnimationFrame(frame);
}

/**
 * Shows the piece of the address of the page (design 2.2, 10.3). `film=1` starts the piece in
 * Cinematic mode at the first play. The first screen waits for a click, because the browser
 * needs a user gesture.
 *
 * @param app The app.
 * @returns A promise that resolves when the piece shows, or when its load stops.
 */
async function openAddress(app: App): Promise<void> {
  app.setFilmAtPlay(filmFromHash(location.hash));
  app.setScene(sceneFromHash(location.hash));
  const target = linkTarget(location.pathname, location.hash, import.meta.env.DEV, ACCOUNTS);
  if ('piece' in target) {
    await app.openLink(target.piece);
  } else {
    await app.select(target.file, false);
  }
}

// The deploy build counts the page views with Vercel Web Analytics. The script comes from the
// site itself, at `/_vercel/insights/script.js` (design 2.7).
if (PAWCHESTRA_ANALYTICS) {
  inject({ mode: 'production' });
}

// The check of the launch flag starts at once, beside the build of the scene, so that a change
// of the flag loads the page again before the user acts (design 10.11).
checkFeatureFlags().catch(reportError);

// The script replaces the load state of index.html (design 2.8).
for (const element of document.querySelectorAll('.boot')) {
  element.remove();
}
const canvas = document.querySelector<HTMLCanvasElement>('#stage');
if (!canvas) {
  throw new Error('The page has no canvas with the id "stage".');
}
// The bodies of the default demo start to load at once, beside the start of the scene and the
// score build, so that the layout of the first piece does not wait for them (design 7.2). The
// attribute `data-cast` of the canvas names them (`INDEX_VALUES` of vite.config.ts). The build
// step of the bodies loads each body again and reports a failed load, so this load drops its
// errors.
const opened = linkTarget(location.pathname, location.hash, import.meta.env.DEV, ACCOUNTS);
if ('file' in opened && opened.file === DEFAULT_DEMO) {
  loadBodies((canvas.dataset['cast'] ?? '').split(' ').filter(isBodyName)).catch(() => undefined);
}
createScene(canvas)
  .then((scene) => {
    if (scene) {
      start(canvas, scene);
    } else {
      // The app has no WebGL1 fallback (design 2.6), so the message replaces the stage.
      canvas.hidden = true;
      showFullPageMessage(document.body, NO_WEBGL2_TEXT);
    }
  })
  .catch(reportError);
