import type { SceneId } from '@pawchestra/render/venue.ts';
import type { ScreenBox, ViewFrame } from '@pawchestra/core/shots/frame.ts';
import { defaultView } from '@pawchestra/core/shots/view.ts';
import { createElement } from './dom.ts';
import { SCENE_PICTURES } from './settings.ts';

/** A change of the venue that the postcard shows (design 2.8). */
export interface VenueChange {
  readonly frame: HTMLCanvasElement | null;
  readonly view: ViewFrame | null;
  readonly venue: SceneId;
}

/**
 * The capture of the postcard pictures (design 2.8). A picture is the box of {@link copiedBox} of
 * a window of `window` px with the open drawer, so it has room around the view middle for a larger
 * or smaller window. `view` is the frame of the camera at the capture, and the box has its left
 * and top edges at 0. `pnpm scene-pictures` fails when the app gives another geometry: copy the
 * values of its message here, and make the pictures again. All sizes are in CSS pixels.
 */
export const POSTCARD_CAPTURE = {
  window: { width: 2560, height: 1440 },
  view: { scale: 0.6925773165841376, x: 1104, y: 606.1268963836409 },
  picture: { width: 2208, height: 1212 },
} as const satisfies {
  readonly window: { readonly width: number; readonly height: number };
  readonly view: ViewFrame;
  readonly picture: { readonly width: number; readonly height: number };
};

/** The pictures in `public/scenes/postcards/` (`pnpm scene-pictures`, design 2.8). */
const POSTCARD_PICTURES: Readonly<Record<SceneId, string>> = {
  hall: 'scenes/postcards/hall.webp',
  'wood-hall': 'scenes/postcards/wood-hall.webp',
  'christmas-town': 'scenes/postcards/christmas-town.webp',
  'sunny-island': 'scenes/postcards/sunny-island.webp',
};

/** In milliseconds (design 2.8). */
const POSTCARD_MS = {
  shrink: 600,
  turn: 750,
  hold: 450,
  grow: 700,
  fade: 450,
  fadeDelay: 350,
} as const;

/** The easing curves of the steps (design 2.8). */
const POSTCARD_EASE = {
  shrink: 'cubic-bezier(0.3, 0.7, 0.2, 1)',
  turn: 'ease-in-out',
  grow: 'cubic-bezier(0.5, 0, 0.2, 1)',
  fade: 'ease-out',
} as const;

const CARD_SCALE = 0.6;

const CARD_FIT = 0.86;

/**
 * A smaller free box, such as the strip above the open sheet of a phone, gets the fade in place
 * of the postcard.
 */
const MIN_CARD_SCALE = 0.3;

const BORDER = 0.03;

const TILT_DEG = 2;

const TURN_LIFT = {
  grow: 0.1,
  rise: 0.03,
} as const;

/**
 * The distance of the eye from the card, as a part of the width of the window. A shorter distance
 * makes the near edge of the turning card too large.
 */
const PERSPECTIVE = 1.5;

type PostcardStep = 'idle' | 'covering' | 'covered' | 'opening';

interface CardPose {
  /** In CSS pixels from the starting center. */
  readonly x: number;
  /** In CSS pixels from the starting center. */
  readonly y: number;
  readonly scale: number;
  /** In degrees. */
  readonly tilt: number;
  /** In degrees around the vertical axis: 0 shows the front, and 180 shows the back. */
  readonly turn: number;
}

const FULL_FRONT: CardPose = { x: 0, y: 0, scale: 1, tilt: 0, turn: 0 };

function poseFrame(pose: CardPose): Keyframe {
  return {
    transform:
      `translate(${pose.x}px, ${pose.y}px) scale(${pose.scale}) ` +
      `rotateZ(${pose.tilt}deg) rotateY(${pose.turn}deg)`,
  };
}

function scaleText(scale: readonly [number, number]): string {
  return `scale(${scale[0]}, ${scale[1]})`;
}

function scaleFrame(scale: readonly [number, number]): Keyframe {
  return { transform: scaleText(scale) };
}

const NO_BORDER: readonly [number, number] = [1, 1];

function ended(animation: Animation): Promise<boolean> {
  return animation.finished.then(
    () => true,
    () => false,
  );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Gives the largest box inside `free` centered on the camera frame middle, in CSS pixels, so that
 * the stage stands in the middle of the card with no panel on it (design 2.8). The tool
 * `scene-pictures.ts` calls it to crop the postcard pictures.
 */
export function copiedBox(free: ScreenBox, view: ViewFrame | null): ScreenBox {
  if (!view) {
    return free;
  }
  const halfWidth = Math.min(view.x - free.left, free.right - view.x);
  const halfHeight = Math.min(view.y - free.top, free.bottom - view.y);
  if (halfWidth <= 0 || halfHeight <= 0) {
    return free;
  }
  return {
    left: view.x - halfWidth,
    top: view.y - halfHeight,
    right: view.x + halfWidth,
    bottom: view.y + halfHeight,
  };
}

/**
 * Gives the size of the stage on the screen, in CSS pixels for a stage of one meter. The vertical
 * field of view is fixed, so the frame of the camera has the height of the canvas times
 * `scale`. The camera also moves with the aspect of the window (landscape and portrait rules of
 * `defaultView()`, design 4.5), so the size is the frame height over the default distance.
 */
function stageSize(width: number, height: number, scale: number): number {
  return (height * scale) / defaultView(1, width, height).distance;
}

/**
 * Places the picture so that its view middle stands on the view middle of the window, with the
 * size of the stage that the live view shows (design 2.8). The place is in CSS pixels from the
 * top left corner of `box`. A box that the picture cannot cover, such as the box of a window much
 * wider than the capture window, makes the picture larger until it covers the box.
 */
function placePicture(box: ScreenBox, view: ViewFrame | null, width: number, height: number) {
  const boxWidth = box.right - box.left;
  const boxHeight = box.bottom - box.top;
  const from = POSTCARD_CAPTURE.view;
  const picture = POSTCARD_CAPTURE.picture;
  const live = view ?? {
    scale: from.scale,
    x: box.left + boxWidth / 2,
    y: box.top + boxHeight / 2,
  };
  const middleX = live.x - box.left;
  const middleY = live.y - box.top;
  const ratio =
    stageSize(width, height, live.scale) /
    stageSize(POSTCARD_CAPTURE.window.width, POSTCARD_CAPTURE.window.height, from.scale);
  const least = Math.max(
    middleX / from.x,
    (boxWidth - middleX) / (picture.width - from.x),
    middleY / from.y,
    (boxHeight - middleY) / (picture.height - from.y),
  );
  const scale = Math.max(ratio, least);
  return {
    left: middleX - from.x * scale,
    top: middleY - from.y * scale,
    width: picture.width * scale,
    height: picture.height * scale,
  };
}

function cropFrame(
  frame: HTMLCanvasElement,
  box: ScreenBox,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  const scaleX = frame.width / width;
  const scaleY = frame.height / height;
  const left = Math.round(box.left * scaleX);
  const top = Math.round(box.top * scaleY);
  const part = createElement('canvas');
  part.width = Math.max(1, Math.round(box.right * scaleX) - left);
  part.height = Math.max(1, Math.round(box.bottom * scaleY) - top);
  const context = part.getContext('2d', { alpha: false });
  if (!context) {
    return null;
  }
  context.drawImage(frame, left, top, part.width, part.height, 0, 0, part.width, part.height);
  return part;
}

/**
 * Copies the last stage frame for the front of the postcard (design 2.8). Call this in the task
 * of the render: the WebGL canvas keeps no copy of a frame after the page shows it.
 */
export function copyFrame(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const copy = createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const context = copy.getContext('2d', { alpha: false });
  if (!context) {
    return null;
  }
  context.drawImage(canvas, 0, 0);
  return copy;
}

/**
 * The postcard transition for a change of venue (design 2.8). The steps animate only the
 * transform and the opacity, so the compositor runs them while a build blocks the page.
 */
export class Postcard {
  readonly element: HTMLElement;
  readonly #backdrop: HTMLElement;
  readonly #view: HTMLElement;
  readonly #card: HTMLElement;
  readonly #front: HTMLElement;
  /** Holds the border scale of the picture and the small picture behind it. */
  readonly #art: HTMLElement;
  readonly #picture: HTMLImageElement;
  readonly #still: MediaQueryList;
  readonly #target: Window;
  /** Kept in memory so the preloaded pictures stay cached. */
  readonly #preloads: HTMLImageElement[] = [];
  #step: PostcardStep = 'idle';
  #covered: Promise<void> = Promise.resolve();
  #openAt = 0;
  #turned: CardPose = FULL_FRONT;
  /** In CSS pixels. */
  #rise = 0;
  #border: readonly [number, number] = NO_BORDER;
  /** Each new cover increments this number, so a step of an old cover does nothing. */
  #run = 0;

  constructor(target: Window) {
    this.#target = target;
    this.#still = target.matchMedia('(prefers-reduced-motion: reduce)');
    this.element = createElement('div', 'postcard');
    this.element.setAttribute('aria-hidden', 'true');
    this.element.hidden = true;
    this.#backdrop = createElement('div', 'postcard-backdrop');
    this.#view = createElement('div', 'postcard-view');
    this.#card = createElement('div', 'postcard-card');
    this.#front = createElement('div', 'postcard-face');
    const back = createElement('div', 'postcard-face postcard-back');
    this.#art = createElement('div', 'postcard-art');
    this.#picture = createElement('img');
    this.#picture.alt = '';
    this.#picture.decoding = 'async';
    this.#art.append(this.#picture);
    back.append(this.#art);
    this.#card.append(this.#front, back);
    this.#view.append(this.#card);
    this.element.append(this.#backdrop, this.#view);
  }

  preload(): void {
    if (this.#preloads.length > 0) {
      return;
    }
    for (const path of Object.values(POSTCARD_PICTURES)) {
      const image = new Image();
      image.decoding = 'async';
      image.src = `${import.meta.env.BASE_URL}${path}`;
      this.#preloads.push(image);
    }
  }

  /**
   * Returns a promise that resolves when the dark covers the stage and the turn runs on the
   * compositor, or `null` when the postcard cannot run (reduced motion, no frame, or a small box).
   */
  cover(change: VenueChange, free: ScreenBox): Promise<void> | null {
    if (this.#still.matches) {
      return null;
    }
    if (this.#step === 'covering' || this.#step === 'covered') {
      this.#showPicture(change.venue);
      return this.#covered;
    }
    const width = this.#target.innerWidth;
    const height = this.#target.innerHeight;
    const freeWidth = free.right - free.left;
    const freeHeight = free.bottom - free.top;
    const fit = Math.min(
      CARD_SCALE,
      (CARD_FIT * freeWidth) / width,
      (CARD_FIT * freeHeight) / height,
    );
    const box = copiedBox(free, change.view);
    const boxWidth = box.right - box.left;
    const boxHeight = box.bottom - box.top;
    if (!change.frame || fit < MIN_CARD_SCALE || boxWidth < 1 || boxHeight < 1) {
      return null;
    }
    const scale = Math.min(
      (CARD_SCALE * width) / boxWidth,
      (CARD_SCALE * height) / boxHeight,
      (CARD_FIT * freeWidth) / boxWidth,
      (CARD_FIT * freeHeight) / boxHeight,
    );
    const frame = cropFrame(change.frame, box, width, height);
    if (!frame) {
      return null;
    }
    this.#reset();
    this.#showPicture(change.venue);
    const run = ++this.#run;
    const centerX = (free.left + free.right) / 2;
    const centerY = (free.top + free.bottom) / 2;
    this.#turned = {
      x: centerX - (box.left + box.right) / 2,
      y: centerY - (box.top + box.bottom) / 2,
      scale,
      tilt: TILT_DEG,
      turn: 180,
    };
    this.#rise = TURN_LIFT.rise * boxHeight * scale;
    const border = BORDER * Math.min(boxWidth, boxHeight);
    this.#border = [1 - (2 * border) / boxWidth, 1 - (2 * border) / boxHeight];
    this.#card.style.inset = `${box.top}px ${width - box.right}px ${height - box.bottom}px ${box.left}px`;
    this.#view.style.perspective = `${PERSPECTIVE * width}px`;
    this.#view.style.perspectiveOrigin = `${centerX}px ${centerY}px`;
    this.#art.style.transform = scaleText(this.#border);
    this.#placePicture(box, change.view, width, height);
    this.#front.replaceChildren(frame);
    this.element.hidden = false;
    this.#step = 'covering';
    this.#covered = this.#runCover(run, frame);
    return this.#covered;
  }

  uncover(): void {
    if (this.#step !== 'covering' && this.#step !== 'covered') {
      return;
    }
    const run = this.#run;
    this.#runUncover(run).catch(reportError);
  }

  async #runCover(run: number, frame: HTMLCanvasElement): Promise<void> {
    const turned = this.#turned;
    const tilted: CardPose = { ...turned, tilt: -TILT_DEG, turn: 0 };
    this.#play(this.#backdrop, [{ opacity: 0 }, { opacity: 1 }], POSTCARD_MS.shrink, 'ease-out');
    this.#play(
      frame,
      [scaleFrame(NO_BORDER), scaleFrame(this.#border)],
      POSTCARD_MS.shrink,
      POSTCARD_EASE.shrink,
    );
    const shrink = this.#play(
      this.#card,
      [poseFrame(FULL_FRONT), poseFrame(tilted)],
      POSTCARD_MS.shrink,
      POSTCARD_EASE.shrink,
    );
    await ended(shrink);
    if (run !== this.#run) {
      return;
    }
    const lifted: CardPose = {
      ...turned,
      scale: turned.scale * (1 + TURN_LIFT.grow),
      y: turned.y - this.#rise,
      tilt: 0,
      turn: 90,
    };
    this.#play(
      this.#card,
      [poseFrame(tilted), { ...poseFrame(lifted), offset: 0.5 }, poseFrame(turned)],
      POSTCARD_MS.turn,
      POSTCARD_EASE.turn,
    );
    this.#openAt = performance.now() + POSTCARD_MS.turn + POSTCARD_MS.hold;
    // The turn goes to the compositor with the next frame. A build that blocks the page before
    // that frame would stop the turn at its start.
    await nextFrame();
    await nextFrame();
    if (run === this.#run) {
      this.#step = 'covered';
    }
  }

  async #runUncover(run: number): Promise<void> {
    await this.#covered;
    const wait = this.#openAt - performance.now();
    if (wait > 0) {
      await delay(wait);
    }
    if (run !== this.#run || this.#step === 'opening') {
      return;
    }
    this.#step = 'opening';
    const full: CardPose = { ...FULL_FRONT, turn: 180 };
    this.#play(
      this.#art,
      [scaleFrame(this.#border), scaleFrame(NO_BORDER)],
      POSTCARD_MS.grow,
      POSTCARD_EASE.grow,
    );
    this.#play(this.#backdrop, [{ opacity: 1 }, { opacity: 0 }], POSTCARD_MS.grow, 'ease-in');
    this.#play(
      this.#card,
      [poseFrame(this.#turned), poseFrame(full)],
      POSTCARD_MS.grow,
      POSTCARD_EASE.grow,
    );
    const fade = this.#play(
      this.#view,
      [{ opacity: 1 }, { opacity: 0 }],
      POSTCARD_MS.fade,
      POSTCARD_EASE.fade,
      POSTCARD_MS.fadeDelay,
    );
    if ((await ended(fade)) && run === this.#run) {
      this.#reset();
    }
  }

  /** Shows the small scene picture behind the postcard picture until it loads. */
  #showPicture(venue: SceneId): void {
    const base = import.meta.env.BASE_URL;
    this.#art.style.backgroundImage = `url("${base}${SCENE_PICTURES[venue]}")`;
    this.#picture.src = `${base}${POSTCARD_PICTURES[venue]}`;
  }

  #placePicture(box: ScreenBox, view: ViewFrame | null, width: number, height: number): void {
    const place = placePicture(box, view, width, height);
    const style = this.#picture.style;
    style.left = `${place.left}px`;
    style.top = `${place.top}px`;
    style.width = `${place.width}px`;
    style.height = `${place.height}px`;
  }

  #play(
    element: Element,
    keyframes: Keyframe[],
    duration: number,
    easing: string,
    wait = 0,
  ): Animation {
    return element.animate(keyframes, { duration, easing, delay: wait, fill: 'both' });
  }

  #reset(): void {
    for (const animation of this.element.getAnimations({ subtree: true })) {
      animation.cancel();
    }
    this.#run += 1;
    this.#step = 'idle';
    this.element.hidden = true;
    this.#front.replaceChildren();
  }
}
