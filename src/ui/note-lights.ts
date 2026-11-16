import {
  EMBER_RATE,
  EMBER_SEC,
  SILENT_COLOR,
  SPARK_SEC,
  TONE_COLORS,
  emberAt,
  firstNoteAfter,
  firstNoteAt,
  noteTrack,
  rollView,
  sparkAt,
  sparkCount,
} from '../app/note-lights.ts';
import type { NoteTrack, RollView } from '../app/note-lights.ts';
import type { Score } from '../score/types.ts';
import { createElement } from './dom.ts';

/** The index of the color of a silent seat, after the colors of {@link TONE_COLORS}. */
const SILENT_TONE = TONE_COLORS.length;

/** The color of the play line: `--accent` of `ui.css`. */
const HEAD_COLOR = '#e7b45a';

/** The largest ratio of the canvas pixels to the CSS pixels. A higher ratio shows no more. */
const MAX_PIXEL_RATIO = 2;

/** The free height above the highest key, in CSS pixels, for the embers that rise. */
const PAD_TOP = 14;

/** The free height below the lowest key, in CSS pixels, for the sparks that fall. */
const PAD_BOTTOM = 22;

/** The smallest height of the bar of a note, in CSS pixels. */
const BAR_MIN = 2.5;

/** The largest height of the bar of a note, in CSS pixels. */
const BAR_MAX = 6;

/** The height of a bar, as a share of the height of one key. Near keys overlap a little. */
const BAR_SHARE = 1.5;

/**
 * The opacity of the three parts of the bars: the part that passed the play line, a note that
 * comes, and the part of a held note that comes.
 */
const BAR_ALPHAS = [0.26, 0.62, 1] as const;

/** The soft light around a held note: its opacity, and its width as a multiple of the bar. */
const HELD_BLOOM = { alpha: 0.12, width: 3.2 } as const;

/** The size of the image of a light, in canvas pixels. */
const GLOW_PX = 64;

/** The size of a spark or an ember on the roll, as a multiple of its radius. */
const GLOW_SPREAD = 7;

/** The time constant of the flash of the flare at the start of a note, in seconds. */
const FLARE_DECAY_SEC = 0.14;

/** The state of the page that one frame of the note lights shows. */
export interface NoteLightsFrame {
  /** The score of the piece. */
  readonly score: Score;
  /** The song time, in seconds. */
  readonly songSec: number;
  /** True for each seat that sounds (design 6.6). A missing entry sounds. */
  readonly audible: readonly boolean[];
  /** True after the start of the piece. The lights fade in then. */
  readonly lit: boolean;
}

/** The places of the keys in the roll, in CSS pixels. */
interface KeyRows {
  /** The y of the middle of the lowest key. */
  readonly base: number;
  /** The height of one key. */
  readonly step: number;
  /** The lowest key. */
  readonly low: number;
  /** The height of the bar of a note. */
  readonly thick: number;
}

/**
 * Makes the image of a light: a white core in a soft disk of a color. The lights add to each
 * other on the roll.
 *
 * @param color The color, as `#rrggbb`.
 * @returns The image.
 * @throws Error if the browser gives no 2D context.
 */
function createGlow(color: string): HTMLCanvasElement {
  const canvas = createElement('canvas');
  canvas.width = GLOW_PX;
  canvas.height = GLOW_PX;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('The browser gives no 2D context.');
  }

  const half = GLOW_PX / 2;
  const fill = context.createRadialGradient(half, half, 0, half, half, half);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.16, color);
  fill.addColorStop(0.42, `${color}59`);
  fill.addColorStop(1, `${color}00`);
  context.fillStyle = fill;
  context.fillRect(0, 0, GLOW_PX, GLOW_PX);
  return canvas;
}

/**
 * The note lights at the bottom of the page (design 2.8): a roll of the notes of the piece, in
 * the color of the family of each seat. The notes move through a play line. A note that starts
 * throws sparks, and a held note has a flare and leaves embers. The song time alone gives each
 * frame, so the lights follow a seek, a pause, and the speed with no state. With reduced motion,
 * the roll shows pages that stay in their place, with no sparks and no embers.
 */
export class NoteLights {
  /** The strip at the bottom of the page, which holds the canvas. A screen reader skips it. */
  readonly element: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  /** The window, for the pixel ratio of the display. */
  readonly #target: Window;
  /** The image of the light of each color of {@link TONE_COLORS}. */
  readonly #glows: readonly HTMLCanvasElement[];
  /** The image of the glow of the play line. */
  readonly #headGlow: HTMLCanvasElement;
  /** The media query of reduced motion. */
  readonly #still: MediaQueryList;
  /** The scratch values of one spark or ember. Each call writes them before a read. */
  readonly #spot = new Float32Array(4);
  /** The indexes of the notes in the view of the frame. Each frame writes them before a read. */
  #visible = new Uint32Array(1024);
  /** The score of the track. */
  #score: Score | null = null;
  #track: NoteTrack | null = null;
  /** The width of the canvas, in CSS pixels, or 0 before the first layout. */
  #width = 0;
  /** The height of the canvas, in CSS pixels. */
  #height = 0;
  /** True while the strip shows its lights. */
  #lit = false;

  /**
   * Creates the strip with a hidden canvas.
   *
   * @param target The window of the page.
   * @throws Error if the browser gives no 2D context.
   */
  constructor(target: Window) {
    this.#target = target;
    this.element = createElement('div', 'note-lights');
    this.element.setAttribute('aria-hidden', 'true');
    this.element.hidden = true;
    this.#canvas = createElement('canvas');
    this.element.append(this.#canvas);
    const context = this.#canvas.getContext('2d');
    if (!context) {
      throw new Error('The browser gives no 2D context.');
    }
    this.#context = context;
    this.#glows = TONE_COLORS.map(createGlow);
    this.#headGlow = createGlow(HEAD_COLOR);
    this.#still = target.matchMedia('(prefers-reduced-motion: reduce)');
    // A frame reads the size from here, so that it does not make the browser do a layout.
    new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      this.#width = box?.width ?? 0;
      this.#height = box?.height ?? 0;
    }).observe(this.#canvas);
  }

  /**
   * Shows or hides the strip.
   *
   * @param shown True to show it.
   */
  setShown(shown: boolean): void {
    this.element.hidden = !shown;
  }

  /**
   * Draws the frame of a song time. A hidden strip draws nothing.
   *
   * @param frame The score, the song time, and the seats that sound.
   */
  draw(frame: NoteLightsFrame): void {
    if (this.element.hidden) {
      return;
    }
    if (frame.lit !== this.#lit) {
      this.#lit = frame.lit;
      this.element.classList.toggle('is-lit', frame.lit);
    }
    const width = this.#width;
    const height = this.#height;
    if (!frame.lit || width === 0 || height <= PAD_TOP + PAD_BOTTOM) {
      return;
    }
    if (frame.score !== this.#score) {
      this.#score = frame.score;
      this.#track = noteTrack(frame.score.notes, frame.score.seats);
    }
    const track = this.#track;
    if (!track) {
      return;
    }

    const context = this.#context;
    const ratio = Math.min(MAX_PIXEL_RATIO, this.#target.devicePixelRatio);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (this.#canvas.width !== pixelWidth || this.#canvas.height !== pixelHeight) {
      this.#canvas.width = pixelWidth;
      this.#canvas.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const still = this.#still.matches;
    const view = rollView(width, frame.songSec, still);
    const step = (height - PAD_TOP - PAD_BOTTOM) / (track.highPitch - track.lowPitch + 1);
    const rows: KeyRows = {
      base: height - PAD_BOTTOM - step / 2,
      step,
      low: track.lowPitch,
      thick: Math.min(BAR_MAX, Math.max(BAR_MIN, step * BAR_SHARE)),
    };
    this.#drawBars(track, frame, view, rows, width);
    this.#drawHead(view, height);
    this.#drawLights(track, frame, view, rows, still);
  }

  /**
   * Draws the bars of the notes in the view. The part of a note that passed the play line is
   * faint, a note that comes is soft, and a held note is bright. A silent seat is gray.
   *
   * @param track The track.
   * @param frame The song time and the seats that sound.
   * @param view The place of the song time in the roll.
   * @param rows The places of the keys.
   * @param width The width of the roll, in CSS pixels.
   */
  #drawBars(
    track: NoteTrack,
    frame: NoteLightsFrame,
    view: RollView,
    rows: KeyRows,
    width: number,
  ): void {
    const { songSec, audible } = frame;
    const { headX, speed } = view;
    const fromSec = songSec - headX / speed;
    const end = firstNoteAfter(track, songSec + (width - headX) / speed);
    let count = 0;
    for (let i = firstNoteAt(track, fromSec); i < end; i++) {
      if ((track.ends[i] ?? 0) < fromSec) {
        continue;
      }
      if (count === this.#visible.length) {
        const grown = new Uint32Array(count * 2);
        grown.set(this.#visible);
        this.#visible = grown;
      }
      this.#visible[count] = i;
      count += 1;
    }

    const context = this.#context;
    const cap = rows.thick / 2;
    context.lineCap = 'round';
    context.lineWidth = rows.thick;
    for (let tone = 0; tone <= SILENT_TONE; tone++) {
      context.strokeStyle = TONE_COLORS[tone] ?? SILENT_COLOR;
      for (const [part, alpha] of BAR_ALPHAS.entries()) {
        context.globalAlpha = alpha;
        context.beginPath();
        for (let n = 0; n < count; n++) {
          const i = this.#visible[n] ?? 0;
          const silent = audible[track.seats[i] ?? 0] === false;
          if ((silent ? SILENT_TONE : track.tones[i]) !== tone) {
            continue;
          }
          const startSec = track.starts[i] ?? 0;
          const endSec = track.ends[i] ?? 0;
          const came = startSec <= songSec;
          const held = came && songSec < endSec;
          if (part === (came ? 0 : 1) || (part === 2 && held)) {
            const left = headX + (startSec - songSec) * speed + cap;
            const right = headX + (endSec - songSec) * speed - cap;
            const y = rows.base - ((track.pitches[i] ?? 0) - rows.low) * rows.step;
            const from = part === 2 ? headX : left;
            const to = part === 0 && held ? headX : right;
            context.moveTo(from, y);
            // A line with no length shows the round cap alone, as a dot.
            context.lineTo(Math.max(to, from + 0.01), y);
          }
        }
        context.stroke();
        if (part === 2 && tone !== SILENT_TONE) {
          // A wide faint line adds a soft light around each held note.
          context.globalCompositeOperation = 'lighter';
          context.globalAlpha = HELD_BLOOM.alpha;
          context.lineWidth = rows.thick * HELD_BLOOM.width;
          context.stroke();
          context.globalCompositeOperation = 'source-over';
          context.lineWidth = rows.thick;
        }
      }
    }
    context.globalAlpha = 1;
  }

  /**
   * Draws the play line: a thin line in the accent color that fades at both ends, in a soft glow.
   *
   * @param view The place of the song time in the roll.
   * @param height The height of the roll, in CSS pixels.
   */
  #drawHead(view: RollView, height: number): void {
    const context = this.#context;
    const line = context.createLinearGradient(0, 0, 0, height);
    line.addColorStop(0, `${HEAD_COLOR}00`);
    line.addColorStop(0.25, `${HEAD_COLOR}d9`);
    line.addColorStop(0.75, `${HEAD_COLOR}d9`);
    line.addColorStop(1, `${HEAD_COLOR}00`);
    context.fillStyle = line;
    context.fillRect(view.headX - 0.75, 0, 1.5, height);
    context.globalCompositeOperation = 'lighter';
    context.globalAlpha = 0.3;
    context.drawImage(this.#headGlow, view.headX - 14, 0, 28, height);
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
  }

  /**
   * Draws the lights of the notes at the play line: the flare of each note that sounds, the
   * embers that a held note leaves, and the sparks of each start. A silent seat gives no light.
   * With reduced motion, only the steady flare of a held note shows.
   *
   * @param track The track.
   * @param frame The song time and the seats that sound.
   * @param view The place of the song time in the roll.
   * @param rows The places of the keys.
   * @param still True with reduced motion.
   */
  #drawLights(
    track: NoteTrack,
    frame: NoteLightsFrame,
    view: RollView,
    rows: KeyRows,
    still: boolean,
  ): void {
    const { songSec, audible } = frame;
    const { headX, speed } = view;
    const context = this.#context;
    const spot = this.#spot;
    context.globalCompositeOperation = 'lighter';
    const end = firstNoteAfter(track, songSec);
    for (let i = firstNoteAt(track, songSec - EMBER_SEC); i < end; i++) {
      const startSec = track.starts[i] ?? 0;
      const endSec = track.ends[i] ?? 0;
      const glow = this.#glows[track.tones[i] ?? 0];
      if (endSec < songSec - EMBER_SEC || audible[track.seats[i] ?? 0] === false || !glow) {
        continue;
      }
      const ageSec = songSec - startSec;
      const level = track.levels[i] ?? 0;
      const y = rows.base - ((track.pitches[i] ?? 0) - rows.low) * rows.step;

      const held = songSec < endSec ? 1 : 0;
      const flash = still ? 0 : Math.exp(-ageSec / FLARE_DECAY_SEC);
      const flare = Math.min(1, 0.45 * held + 0.7 * flash);
      if (flare > 0.02) {
        const size = rows.thick * 2.5 + (6 + 14 * level) * (0.5 * held + flash);
        context.globalAlpha = flare;
        context.drawImage(glow, headX - size / 2, y - size / 2, size, size);
      }
      if (still) {
        continue;
      }

      const lastEmber = Math.floor((Math.min(songSec, endSec) - startSec) * EMBER_RATE);
      const firstEmber = Math.max(0, Math.floor((ageSec - EMBER_SEC) * EMBER_RATE));
      for (let ember = firstEmber; ember <= lastEmber; ember++) {
        if (emberAt(i, ember, startSec, endSec, songSec, speed, spot)) {
          this.#drawSpot(glow, headX, y, 0.75);
        }
      }
      if (ageSec < SPARK_SEC) {
        const sparks = sparkCount(level);
        for (let spark = 0; spark < sparks; spark++) {
          sparkAt(i, spark, ageSec, spot);
          this.#drawSpot(glow, headX, y, 0.8 + 0.2 * level);
        }
      }
    }
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
  }

  /**
   * Draws the spark or the ember of the scratch values.
   *
   * @param glow The image of the light.
   * @param x The x of the start point, in CSS pixels.
   * @param y The y of the start point, in CSS pixels.
   * @param gain The factor of the opacity.
   */
  #drawSpot(glow: HTMLCanvasElement, x: number, y: number, gain: number): void {
    const spot = this.#spot;
    const size = (spot[3] ?? 0) * GLOW_SPREAD;
    const left = x + (spot[0] ?? 0) - size / 2;
    const top = y + (spot[1] ?? 0) - size / 2;
    this.#context.globalAlpha = Math.max(0, (spot[2] ?? 0) * gain);
    this.#context.drawImage(glow, left, top, size, size);
  }
}
