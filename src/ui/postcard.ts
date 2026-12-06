import type { SceneId } from '@pawchestra/render/venue.ts';
import type { ScreenBox, ViewFrame } from '@pawchestra/core/shots/frame.ts';
import { createElement } from './dom.ts';
import { SCENE_PICTURES } from './settings.ts';

/** A change of the venue that the postcard shows (design 2.8). */
export interface VenueChange {
  /**
   * A copy of the last frame of the stage, for the front of the card (`copyFrame()`), or `null`
   * when the stage drew no frame in time, for example during a build.
   */
  readonly frame: HTMLCanvasElement | null;
  /**
   * The frame of the camera on the canvas at the copy, or `null`. The card copies the part of the
   * frame around its middle, where the camera puts the stage.
   */
  readonly view: ViewFrame | null;
  /** The new venue, for the picture on the back of the card. */
  readonly venue: SceneId;
}

/**
 * The picture on the back of the card for each venue (design 2.8): the frame of the picture of the
 * setting "Scene", 1280 × 800 px, in `public/scenes/postcards/` (`pnpm scene-pictures`).
 */
const POSTCARD_PICTURES: Readonly<Record<SceneId, string>> = {
  hall: 'scenes/postcards/hall.webp',
  'christmas-town': 'scenes/postcards/christmas-town.webp',
  'sunny-island': 'scenes/postcards/sunny-island.webp',
};

/** The times of the steps of the postcard, in milliseconds (design 2.8). */
const POSTCARD_MS = {
  /** The frame shrinks into a card with a white border, and the stage around it goes dark. */
  shrink: 600,
  /** The card turns over to the picture of the new venue. */
  turn: 750,
  /** The shortest time that the turned card stays, so that a short build still shows it. */
  hold: 450,
  /** The card grows back until it fills the window, and the dark goes. */
  grow: 700,
  /** The card fades into the live view. */
  fade: 450,
  /** The time from the start of the growth to the start of the fade. */
  fadeDelay: 350,
} as const;

/** The curves of the steps (design 2.8). */
const POSTCARD_EASE = {
  /** A fast start and a soft stop, as a card that a hand puts down. */
  shrink: 'cubic-bezier(0.3, 0.7, 0.2, 1)',
  /** A soft start and a soft stop. */
  turn: 'ease-in-out',
  /** A slow start, so that the card first lifts and then grows fast. */
  grow: 'cubic-bezier(0.5, 0, 0.2, 1)',
  /** A fast start, so that the live view comes soon. */
  fade: 'ease-out',
} as const;

/** The largest width and height of the card, as a part of the width and the height of the window. */
const CARD_SCALE = 0.6;

/** The largest part of the free box that the card fills. */
const CARD_FIT = 0.86;

/**
 * The smallest size of a card with the shape of the window that fits in the free box, as a part
 * of the window. A smaller free box, such as the strip above the open sheet of a phone, gets the
 * fade in place of the postcard.
 */
const MIN_CARD_SCALE = 0.3;

/** The width of the white border, as a part of the shorter side of the card. */
const BORDER = 0.03;

/** The tilt of the card in degrees: to the left before the turn, and to the right after it. */
const TILT_DEG = 2;

/**
 * At the middle of the turn, the card grows by this part of its size and rises by this part of
 * its height, as a card that a hand lifts to turn it.
 */
const TURN_LIFT = {
  /** The growth, as a part of the size of the card. */
  grow: 0.1,
  /** The rise, as a part of the height of the card. */
  rise: 0.03,
} as const;

/**
 * The distance of the eye from the card, as a part of the width of the window. A shorter distance
 * makes the near edge of the turning card too large.
 */
const PERSPECTIVE = 1.5;

/** The step of the postcard. */
type PostcardStep = 'idle' | 'covering' | 'covered' | 'opening';

/** A pose of the card. The card first covers the part of the frame that it copies. */
interface CardPose {
  /** The move of the center of the card to the right of its first place, in CSS pixels. */
  readonly x: number;
  /** The move of the center of the card below its first place, in CSS pixels. */
  readonly y: number;
  /** The size of the card, as a part of its first size. */
  readonly scale: number;
  /** The tilt in the plane of the window, in degrees. */
  readonly tilt: number;
  /** The turn about the vertical axis, in degrees: 0 shows the front, and 180 the back. */
  readonly turn: number;
}

/** The card at its first place, where it covers the part of the frame that it copies. */
const FULL_FRONT: CardPose = { x: 0, y: 0, scale: 1, tilt: 0, turn: 0 };

/**
 * Gives the CSS transform of a pose.
 *
 * @param pose The pose.
 * @returns A keyframe with the transform.
 */
function poseFrame(pose: CardPose): Keyframe {
  return {
    transform:
      `translate(${pose.x}px, ${pose.y}px) scale(${pose.scale}) ` +
      `rotateZ(${pose.tilt}deg) rotateY(${pose.turn}deg)`,
  };
}

/**
 * Gives the CSS transform that scales a picture inside its face.
 *
 * @param scale The scale on x and on y.
 * @returns The transform.
 */
function scaleText(scale: readonly [number, number]): string {
  return `scale(${scale[0]}, ${scale[1]})`;
}

/**
 * Gives a keyframe that scales a picture inside its face.
 *
 * @param scale The scale on x and on y.
 * @returns The keyframe.
 */
function scaleFrame(scale: readonly [number, number]): Keyframe {
  return { transform: scaleText(scale) };
}

/** The picture of a face that fills it, with no border. */
const NO_BORDER: readonly [number, number] = [1, 1];

/**
 * Waits for the end of an animation.
 *
 * @param animation The animation.
 * @returns A promise that resolves with true at the end, or with false when a cancel stops it.
 */
function ended(animation: Animation): Promise<boolean> {
  return animation.finished.then(
    () => true,
    () => false,
  );
}

/**
 * Waits for the next frame of the page.
 *
 * @returns A promise that resolves in the next frame.
 */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

/**
 * Waits for a time.
 *
 * @param ms The time in milliseconds.
 * @returns A promise that resolves after the time.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Gives the part of the window that the card copies (design 2.8): the largest box of the free part
 * with the middle of the camera frame at its middle. The camera puts the stage at that middle, so
 * the stage stands in the middle of the card, and no panel shows on it. With no camera frame, or
 * with its middle outside the free part, the card copies the full free part.
 *
 * @param free The part of the window that no panel covers, in CSS pixels.
 * @param view The frame of the camera at the copy, or `null`.
 * @returns The box, in CSS pixels.
 */
function copiedBox(free: ScreenBox, view: ViewFrame | null): ScreenBox {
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
 * Copies a part of a copy of the canvas into a new canvas.
 *
 * @param frame The copy of the full canvas.
 * @param box The part, in CSS pixels.
 * @param width The width of the canvas, in CSS pixels.
 * @param height The height of the canvas, in CSS pixels.
 * @returns The copy of the part, or `null` when the page cannot make a 2D canvas.
 */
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
 * Copies the frame that the stage drew last into a new canvas, for the front of the postcard
 * (design 2.8). Call it in the task of the render: the WebGL canvas keeps no copy of a frame after
 * the page shows it.
 *
 * @param canvas The canvas of the stage.
 * @returns The copy, or `null` when the page cannot make a 2D canvas.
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
 * The postcard of a change of the venue (design 2.8). The part of the last frame of the stage that
 * no panel covers shrinks into a card with a white border, and the stage around it goes dark. The
 * card turns over to a picture of the new venue and stays while the app builds the venue. Then it
 * grows back until it covers that part again, and fades into the live view.
 *
 * The steps animate only the transform and the opacity, so the compositor runs them while a build
 * blocks the page. The card stands above the canvas and below the rest of the page. A screen
 * reader skips it, and it takes no pointer.
 */
export class Postcard {
  /** The element of the postcard, which `UI` puts after the canvas. */
  readonly element: HTMLElement;
  /** The dark layer over the stage around the card. */
  readonly #backdrop: HTMLElement;
  /** The layer that gives the turn its depth, and fades at the end. */
  readonly #view: HTMLElement;
  /** The card with its two faces. */
  readonly #card: HTMLElement;
  /** The front face, which holds the copy of the frame. */
  readonly #front: HTMLElement;
  /** The picture of the new venue on the back face. */
  readonly #picture: HTMLImageElement;
  /** True when the user asks for reduced motion (design 2.5). */
  readonly #still: MediaQueryList;
  /** The window, for its size. */
  readonly #target: Window;
  /** The pictures that `preload()` loads, kept so that the page keeps them in its memory. */
  readonly #preloads: HTMLImageElement[] = [];
  /** The step of the postcard. */
  #step: PostcardStep = 'idle';
  /** The current cover, which resolves when the card covers the stage. */
  #covered: Promise<void> = Promise.resolve();
  /** The time at which the turned card can open, from `performance.now()`. */
  #openAt = 0;
  /** The pose of the turned card. */
  #turned: CardPose = FULL_FRONT;
  /** The rise of the card at the middle of the turn, in CSS pixels. */
  #rise = 0;
  /** The scale of a picture inside its face, which shows the border. */
  #border: readonly [number, number] = NO_BORDER;
  /** A number that each new cover increases, so that a step of an old cover does nothing. */
  #run = 0;

  /**
   * Creates the postcard, hidden.
   *
   * @param target The window.
   */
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
    this.#picture = createElement('img');
    this.#picture.alt = '';
    this.#picture.decoding = 'async';
    back.append(this.#picture);
    this.#card.append(this.#front, back);
    this.#view.append(this.#card);
    this.element.append(this.#backdrop, this.#view);
  }

  /**
   * Loads the pictures of all venues one time, so that the back of the card is ready at the turn.
   * The pointer or the focus on the setting "Scene" calls it.
   */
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
   * Freezes the part of the frame around the stage into a card ({@link copiedBox}), and turns the
   * card over to the picture of the new venue. While a card is on its way to the turn or turned,
   * a new venue only changes the picture.
   *
   * @param change The copy of the frame, the frame of the camera, and the new venue.
   * @param free The part of the window that no panel covers. The card stands in its middle.
   * @returns A promise that resolves when the dark covers the stage and the turn runs on the
   *   compositor, so that a build can block the page. It is `null` when the postcard cannot cover
   *   the stage: with no copy of a frame and no card, with a free box that is too small, or with
   *   reduced motion.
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
    this.#picture.style.transform = scaleText(this.#border);
    this.#front.replaceChildren(frame);
    this.element.hidden = false;
    this.#step = 'covering';
    this.#covered = this.#runCover(run, frame);
    return this.#covered;
  }

  /**
   * Grows the card back over the part of the frame that it copied after the shortest stay, fades
   * it into the live view, and then hides it. It does nothing when no card covers the stage.
   */
  uncover(): void {
    if (this.#step !== 'covering' && this.#step !== 'covered') {
      return;
    }
    const run = this.#run;
    this.#runUncover(run).catch(reportError);
  }

  /**
   * Runs the shrink, and starts the turn.
   *
   * @param run The number of the cover.
   * @param frame The copy of the frame on the front.
   * @returns A promise that resolves when the card covers the stage.
   */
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

  /**
   * Waits for the end of the stay, grows the card, fades it, and hides it.
   *
   * @param run The number of the cover.
   */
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
      this.#picture,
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

  /**
   * Shows the picture of a venue on the back of the card. The small picture of the setting
   * "Scene" shows behind it until it loads.
   *
   * @param venue The venue.
   */
  #showPicture(venue: SceneId): void {
    const base = import.meta.env.BASE_URL;
    this.#picture.style.backgroundImage = `url("${base}${SCENE_PICTURES[venue]}")`;
    this.#picture.src = `${base}${POSTCARD_PICTURES[venue]}`;
  }

  /**
   * Plays an animation that keeps its last frame.
   *
   * @param element The element.
   * @param keyframes The keyframes.
   * @param duration The time in milliseconds.
   * @param easing The curve.
   * @param wait The wait before the start, in milliseconds.
   * @returns The animation.
   */
  #play(
    element: Element,
    keyframes: Keyframe[],
    duration: number,
    easing: string,
    wait = 0,
  ): Animation {
    return element.animate(keyframes, { duration, easing, delay: wait, fill: 'both' });
  }

  /** Stops each animation, hides the postcard, and lets the copy of the frame go. */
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
