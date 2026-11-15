import { NO_WEBGL2_TEXT } from '../app/messages.ts';
import { yieldToMain } from '../app/slices.ts';
import { probeWebgl2 } from '../app/webgl.ts';
import { watchPixelRatio } from '../scene/pixel-ratio.ts';
import { startTierOf } from '../scene/quality.ts';
import { StageScene } from '../scene/stage-scene.ts';
import { showFullPageMessage } from '../ui/full-page-message.ts';
import { GameApp } from './game-app.ts';

/**
 * Makes the scene of the stage with no letterbox (design 2.9), or gives `null` for a browser with
 * no WebGL2 (design 2.6).
 *
 * @param canvas The canvas of the stage.
 * @returns The scene, or `null`.
 */
async function createScene(canvas: HTMLCanvasElement): Promise<StageScene | null> {
  await yieldToMain();
  const targetFormat = probeWebgl2(document.createElement('canvas'));
  if (targetFormat === null) {
    return null;
  }
  try {
    return new StageScene(canvas, {
      tier: startTierOf(window),
      devicePixelRatio: window.devicePixelRatio,
      targetFormat,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      letterbox: false,
    });
  } catch (error) {
    console.error(error);
    return null;
  }
}

/**
 * Starts the game and runs its frames.
 *
 * @param stage The canvas of the stage.
 * @param scene The 3D scene.
 */
function start(stage: HTMLCanvasElement, scene: StageScene): void {
  const game = new GameApp(stage, scene);
  const resize = (): void => {
    scene.resize(stage.clientWidth, stage.clientHeight, window.devicePixelRatio);
  };
  const frame = (nowMs: number): void => {
    game.frame(nowMs);
    requestAnimationFrame(frame);
  };
  window.addEventListener('resize', resize);
  watchPixelRatio(window, resize);
  const firstSize = new ResizeObserver(() => {
    firstSize.disconnect();
    resize();
  });
  firstSize.observe(stage);
  requestAnimationFrame(frame);
}

const stage = document.querySelector<HTMLCanvasElement>('#stage');
if (!stage) {
  throw new Error('The page has no canvas with the id "stage".');
}
createScene(stage)
  .then((scene) => {
    if (scene) {
      start(stage, scene);
    } else {
      stage.hidden = true;
      showFullPageMessage(document.body, NO_WEBGL2_TEXT);
    }
  })
  .catch(reportError);
