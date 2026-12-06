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
import type { Score } from '@pawchestra/core/score/types.ts';
import { createElement } from './dom.ts';

/** The index of the color of a silent seat, after the colors of {@link TONE_COLORS}. */
const SILENT_TONE = TONE_COLORS.length;

/** The color of the play line: `--accent` of `ui.css`. */
const HEAD_COLOR = '#e7b45a';

/** The color of the line between two lanes: `--line-faint` of `ui.css`. */
const LANE_LINE_COLOR = 'rgba(255, 240, 220, 0.06)';

/** The font family of the seat names: the system fonts of `ui.css`. */
const NAME_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** The largest ratio of the canvas pixels to the CSS pixels. A higher ratio shows no more. */
const MAX_PIXEL_RATIO = 2;

/**
 * The free height above the first lane, in CSS pixels, for the embers that rise. With
 * {@link PAD_BOTTOM}, it is `ROLL_HEIGHT.pad` of `app/stage-cover.ts`.
 */
const PAD_TOP = 14;

/** The free height below the last lane, in CSS pixels, for the sparks that fall. */
const PAD_BOTTOM = 22;

/** The limits of the height of the bar of a note, in CSS pixels, and its share of a lane. */
const BAR = { min: 2, max: 3.5, share: 0.22 } as const;

/**
 * The seat names: spaced capitals, as the composer line of the title card (design 2.8). The
 * limits of their size and the free height in a lane are in CSS pixels, and the space between
 * two letters is a share of the size.
 */
const NAME = { min: 8, max: 11, free: 4, weight: 600, spacing: 0.1 } as const;

/** The space before the longest seat name, in CSS pixels. */
const NAME_GAP = 12;

/** The largest width of the seat names with their lamps, as a share of the width of the roll. */
const NAME_SHARE = 0.4;

/** The opacity of the name of a seat that does not play. The name of a seat that plays is full. */
const NAME_ALPHA = 0.6;

/** The largest blur of the glow around the name of a seat that plays, in CSS pixels. */
const NAME_GLOW = 7;

/**
 * The lamp of a lane, between the seat name and the lane, in CSS pixels: the width of its place,
 * the radius of the dot of a seat that does not play, the size of the light of a seat that
 * plays, and the growth of the light at the start of a note.
 */
const LAMP = { place: 20, idle: 1.75, size: 16, flash: 9 } as const;

/** The largest opacity of the beam from the lamp of a seat that plays to the play line. */
const BEAM_ALPHA = 0.22;

/** The time in which the name of a seat goes dim after its last note, in seconds. */
const NAME_FADE_SEC = 0.3;

/** The largest width in which the passed notes fade out before the seat names, in CSS pixels. */
const PASSED_FADE = 64;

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
interface NoteLightsFrame {
  /** The score of the piece. */
  readonly score: Score;
  /** The name of each seat, as in the seat list, for example "Violins 1". */
  readonly names: readonly string[];
  /** The song time, in seconds. */
  readonly songSec: number;
  /** True for each seat that sounds (design 6.6). A missing entry sounds. */
  readonly audible: readonly boolean[];
  /** True after the start of the piece. The lights fade in then. */
  readonly lit: boolean;
}

/** The lanes of the roll, in CSS pixels. Each seat has one lane, in the order of the seats. */
interface Lanes {
  /** The y of the top of the first lane. */
  readonly top: number;
  /** The height of one lane. */
  readonly height: number;
  /** The x of the left end of the lanes, after the seat names. */
  readonly left: number;
  /** The x of the right end of the lanes. */
  readonly right: number;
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
 * Makes the image of a beam: a band of a color that is faint at its left end and full at its
 * right end. The roll draws it from the lamp of a lane to the play line.
 *
 * @param color The color, as `#rrggbb`.
 * @returns The image.
 * @throws Error if the browser gives no 2D context.
 */
function createBeam(color: string): HTMLCanvasElement {
  const canvas = createElement('canvas');
  canvas.width = GLOW_PX;
  canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('The browser gives no 2D context.');
  }

  const fill = context.createLinearGradient(0, 0, GLOW_PX, 0);
  fill.addColorStop(0, `${color}40`);
  fill.addColorStop(1, color);
  context.fillStyle = fill;
  context.fillRect(0, 0, GLOW_PX, 1);
  return canvas;
}

/**
 * The note lights at the bottom of the page (design 2.8): a roll of the notes of the piece, with
 * one lane for each seat. The name of the seat stands at the left of its lane in spaced capitals,
 * with a lamp that shines while the seat plays. A lane has the color of the family of its seat. The notes move through a play line. A note that starts throws
 * sparks, and a held note has a flare and leaves embers. The song time alone gives each frame,
 * so the lights follow a seek, a pause, and the speed with no state. With reduced motion, the
 * roll shows pages that stay in their place, with no sparks and no embers.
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
  /** The image of the beam of each color of {@link TONE_COLORS}, from the lamp to the play line. */
  readonly #beams: readonly HTMLCanvasElement[];
  /** The image of the glow of the play line. */
  readonly #headGlow: HTMLCanvasElement;
  /** The media query of reduced motion. */
  readonly #still: MediaQueryList;
  /** The scratch values of one spark or ember. Each call writes them before a read. */
  readonly #spot = new Float32Array(4);
  /** The indexes of the notes in the view of the frame. Each frame writes them before a read. */
  #visible = new Uint32Array(1024);
  /** The y of the lowest key of each seat. Each frame writes it before a read. */
  #bases = new Float32Array(0);
  /** The height of one key of each seat. Each frame writes it before a read. */
  #steps = new Float32Array(0);
  /** The level of the name of each seat, from 0 to 1. Each frame writes it before a read. */
  #levels = new Float32Array(0);
  /** The flash of the lamp of each seat, from 0 to 1. Each frame writes it before a read. */
  #flashes = new Float32Array(0);
  /** The score of the track. */
  #score: Score | null = null;
  #track: NoteTrack | null = null;
  /** The seat names in capitals, with the names and the font of their measured width. */
  #measured: {
    names: readonly string[];
    font: string;
    capitals: readonly string[];
    width: number;
  } | null = null;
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
    this.#beams = TONE_COLORS.map(createBeam);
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
   * @param frame The score, the seat names, the song time, and the seats that sound.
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
    const seatCount = frame.score.seats.length;
    if (!frame.lit || width === 0 || height <= PAD_TOP + PAD_BOTTOM || seatCount === 0) {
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

    const laneHeight = (height - PAD_TOP - PAD_BOTTOM) / seatCount;
    const nameSize = Math.min(NAME.max, Math.max(NAME.min, Math.round(laneHeight - NAME.free)));
    context.font = `${NAME.weight} ${nameSize}px ${NAME_FONT}`;
    context.letterSpacing = `${(nameSize * NAME.spacing).toFixed(2)}px`;
    const names = this.#measureNames(frame.names, context.font);
    const lanes: Lanes = {
      top: PAD_TOP,
      height: laneHeight,
      left: Math.min(names.width + NAME_GAP + LAMP.place, width * NAME_SHARE),
      right: width,
      thick: Math.min(BAR.max, Math.max(BAR.min, laneHeight * BAR.share)),
    };
    this.#placeKeys(track, lanes, seatCount);
    const still = this.#still.matches;
    const view = rollView(lanes.left, width, frame.songSec, still);
    this.#drawLaneLines(lanes, seatCount);
    this.#drawBars(track, frame, view, lanes);
    this.#fadePassed(view, lanes, height);
    this.#drawHead(view, height);
    this.#drawLights(track, frame, view, lanes, still);
    this.#drawNames(track, frame, view, lanes, names.capitals);
  }

  /**
   * Makes the capitals of the seat names, and measures the width of the longest one in the font
   * of the context. It does both again only for new names or a new font.
   *
   * @param names The seat names.
   * @param font The font of the context.
   * @returns The names in capitals, and the width of the longest one in CSS pixels.
   */
  #measureNames(
    names: readonly string[],
    font: string,
  ): { readonly capitals: readonly string[]; readonly width: number } {
    const measured = this.#measured;
    if (measured && measured.names === names && measured.font === font) {
      return measured;
    }
    const capitals = names.map((name) => name.toUpperCase());
    let width = 0;
    for (const name of capitals) {
      width = Math.max(width, this.#context.measureText(name).width);
    }
    this.#measured = { names, font, capitals, width };
    return this.#measured;
  }

  /**
   * Calculates the place of the keys of each seat in its lane: the lowest key at the bottom, and
   * the highest key at the top. A seat with one key has it in the middle of its lane.
   *
   * @param track The track.
   * @param lanes The lanes.
   * @param seatCount The number of seats.
   */
  #placeKeys(track: NoteTrack, lanes: Lanes, seatCount: number): void {
    if (this.#bases.length !== seatCount) {
      this.#bases = new Float32Array(seatCount);
      this.#steps = new Float32Array(seatCount);
      this.#levels = new Float32Array(seatCount);
      this.#flashes = new Float32Array(seatCount);
    }
    const free = lanes.height - lanes.thick - 2;
    for (let seat = 0; seat < seatCount; seat++) {
      const keys = (track.seatHighs[seat] ?? 0) - (track.seatLows[seat] ?? 0);
      const middle = lanes.top + (seat + 0.5) * lanes.height;
      this.#steps[seat] = keys > 0 ? free / keys : 0;
      this.#bases[seat] = keys > 0 ? middle + free / 2 : middle;
    }
  }

  /**
   * Gives the y of a note in the lane of its seat.
   *
   * @param track The track.
   * @param note The index of the note.
   * @returns The y of the middle of the bar, in CSS pixels.
   */
  #noteY(track: NoteTrack, note: number): number {
    const seat = track.seats[note] ?? 0;
    const key = (track.pitches[note] ?? 0) - (track.seatLows[seat] ?? 0);
    return (this.#bases[seat] ?? 0) - key * (this.#steps[seat] ?? 0);
  }

  /**
   * Draws a faint line between each two lanes.
   *
   * @param lanes The lanes.
   * @param seatCount The number of seats.
   */
  #drawLaneLines(lanes: Lanes, seatCount: number): void {
    const context = this.#context;
    context.fillStyle = LANE_LINE_COLOR;
    for (let seat = 1; seat < seatCount; seat++) {
      const y = Math.round(lanes.top + seat * lanes.height);
      context.fillRect(lanes.left, y, lanes.right - lanes.left, 1);
    }
  }

  /**
   * Draws the bars of the notes in the view. The part of a note that passed the play line is
   * faint, a note that comes is soft, and a held note is bright. A silent seat is gray.
   *
   * @param track The track.
   * @param frame The song time and the seats that sound.
   * @param view The place of the song time in the roll.
   * @param lanes The lanes.
   */
  #drawBars(track: NoteTrack, frame: NoteLightsFrame, view: RollView, lanes: Lanes): void {
    const { songSec, audible } = frame;
    const { headX, speed } = view;
    const fromSec = songSec - (headX - lanes.left) / speed;
    const end = firstNoteAfter(track, songSec + (lanes.right - headX) / speed);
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
    const cap = lanes.thick / 2;
    context.lineCap = 'round';
    context.lineWidth = lanes.thick;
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
            const y = this.#noteY(track, i);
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
          context.lineWidth = lanes.thick * HELD_BLOOM.width;
          context.stroke();
          context.globalCompositeOperation = 'source-over';
          context.lineWidth = lanes.thick;
        }
      }
    }
    context.globalAlpha = 1;
  }

  /**
   * Fades the passed notes out before the seat names, and clears the place of the names.
   *
   * @param view The place of the song time in the roll.
   * @param lanes The lanes.
   * @param height The height of the roll, in CSS pixels.
   */
  #fadePassed(view: RollView, lanes: Lanes, height: number): void {
    const context = this.#context;
    const fade = Math.min(PASSED_FADE, Math.max(1, (view.headX - lanes.left) * 0.7));
    const wipe = context.createLinearGradient(lanes.left, 0, lanes.left + fade, 0);
    wipe.addColorStop(0, '#000000ff');
    wipe.addColorStop(1, '#00000000');
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = wipe;
    context.fillRect(0, 0, lanes.left + fade, height);
    context.globalCompositeOperation = 'source-over';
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
    line.addColorStop(0.12, `${HEAD_COLOR}d9`);
    line.addColorStop(0.86, `${HEAD_COLOR}d9`);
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
   * With reduced motion, only the steady flare of a held note shows. It also writes the level of
   * the name of each seat: 1 while the seat plays, with a short fade after its last note. The
   * flash of the lamp of a seat is 1 at the start of a note, and it fades fast.
   *
   * @param track The track.
   * @param frame The song time and the seats that sound.
   * @param view The place of the song time in the roll.
   * @param lanes The lanes.
   * @param still True with reduced motion.
   */
  #drawLights(
    track: NoteTrack,
    frame: NoteLightsFrame,
    view: RollView,
    lanes: Lanes,
    still: boolean,
  ): void {
    const { songSec, audible } = frame;
    const { headX, speed } = view;
    const context = this.#context;
    const spot = this.#spot;
    const levels = this.#levels;
    const flashes = this.#flashes;
    levels.fill(0);
    flashes.fill(0);
    context.globalCompositeOperation = 'lighter';
    const end = firstNoteAfter(track, songSec);
    for (let i = firstNoteAt(track, songSec - EMBER_SEC); i < end; i++) {
      const startSec = track.starts[i] ?? 0;
      const endSec = track.ends[i] ?? 0;
      const seat = track.seats[i] ?? 0;
      const glow = this.#glows[track.tones[i] ?? 0];
      if (endSec < songSec - EMBER_SEC || audible[seat] === false || !glow) {
        continue;
      }
      const ageSec = songSec - startSec;
      const level = track.levels[i] ?? 0;
      const y = this.#noteY(track, i);
      const held = songSec < endSec ? 1 : 0;
      const sounds = held === 1 ? 1 : 1 - (songSec - endSec) / NAME_FADE_SEC;
      levels[seat] = Math.max(levels[seat] ?? 0, sounds);

      const flash = still ? 0 : Math.exp(-ageSec / FLARE_DECAY_SEC);
      flashes[seat] = Math.max(flashes[seat] ?? 0, flash);
      const flare = Math.min(1, 0.45 * held + 0.7 * flash);
      if (flare > 0.02) {
        const size = lanes.thick * 2.5 + (6 + 14 * level) * (0.5 * held + flash);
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

  /**
   * Draws the name of each seat at the left of its lane, with the lamp of the lane (design 2.8).
   * The name is in spaced capitals in the color of the lane. While the seat plays, the name is
   * bright in a soft glow, the lamp shines, and a beam goes from the lamp to the play line. The
   * lamp grows for a moment at the start of each note. A silent seat is gray, with no light.
   *
   * @param track The track.
   * @param frame The seats that sound.
   * @param view The place of the song time in the roll.
   * @param lanes The lanes.
   * @param names The seat names in capitals. The context has their font.
   */
  #drawNames(
    track: NoteTrack,
    frame: NoteLightsFrame,
    view: RollView,
    lanes: Lanes,
    names: readonly string[],
  ): void {
    const context = this.#context;
    context.textAlign = 'right';
    context.textBaseline = 'middle';
    const lampX = lanes.left - LAMP.place / 2;
    const nameX = lanes.left - LAMP.place;
    for (const [seat, name] of names.entries()) {
      const tone = track.seatTones[seat] ?? 0;
      const silent = frame.audible[seat] === false;
      const level = silent ? 0 : Math.max(0, this.#levels[seat] ?? 0);
      const y = lanes.top + (seat + 0.5) * lanes.height;
      const color = silent ? SILENT_COLOR : (TONE_COLORS[tone] ?? SILENT_COLOR);
      const glow = this.#glows[tone];
      const beam = this.#beams[tone];
      if (level > 0 && glow && beam) {
        const size = LAMP.size * level + LAMP.flash * (this.#flashes[seat] ?? 0);
        context.globalCompositeOperation = 'lighter';
        context.globalAlpha = BEAM_ALPHA * level;
        context.drawImage(
          beam,
          lampX,
          y - lanes.height / 2 + 1,
          view.headX - lampX,
          lanes.height - 2,
        );
        context.globalAlpha = level;
        context.drawImage(glow, lampX - size / 2, y - size / 2, size, size);
        context.globalCompositeOperation = 'source-over';
      }

      context.fillStyle = color;
      context.globalAlpha = NAME_ALPHA + (1 - NAME_ALPHA) * level;
      context.beginPath();
      context.arc(lampX, y, LAMP.idle, 0, 2 * Math.PI);
      context.fill();
      context.shadowColor = color;
      context.shadowBlur = NAME_GLOW * level;
      context.fillText(name, nameX, y, nameX - NAME_GAP / 2);
      context.shadowBlur = 0;
    }
    context.globalAlpha = 1;
  }
}
