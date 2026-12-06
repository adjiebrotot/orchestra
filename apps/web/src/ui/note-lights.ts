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

const SILENT_TONE = TONE_COLORS.length;

/** Matches `--accent` of `ui.css`. */
const HEAD_COLOR = '#e7b45a';

/** Matches `--line-faint` of `ui.css`. */
const LANE_LINE_COLOR = 'rgba(255, 240, 220, 0.06)';

/** Matches the system fonts of `ui.css`. */
const NAME_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const MAX_PIXEL_RATIO = 2;

/** In CSS pixels. With {@link PAD_BOTTOM}, this matches `ROLL_HEIGHT.pad` of `app/stage-cover.ts`. */
const PAD_TOP = 14;

/** In CSS pixels. */
const PAD_BOTTOM = 22;

/** `min` and `max` are in CSS pixels; `share` is of the lane height. */
const BAR = { min: 2, max: 3.5, share: 0.22 } as const;

/** `min`, `max`, and `free` are in CSS pixels; `spacing` is a share of the size (design 2.8). */
const NAME = { min: 8, max: 11, free: 4, weight: 600, spacing: 0.1 } as const;

/** In CSS pixels. */
const NAME_GAP = 12;

const NAME_SHARE = 0.4;

const NAME_ALPHA = 0.6;

/** In CSS pixels. */
const NAME_GLOW = 7;

/** In CSS pixels. */
const LAMP = { place: 20, idle: 1.75, size: 16, flash: 9 } as const;

const BEAM_ALPHA = 0.22;

const NAME_FADE_SEC = 0.3;

/** In CSS pixels. */
const PASSED_FADE = 64;

/** The opacities of passed notes, upcoming notes, and held notes. */
const BAR_ALPHAS = [0.26, 0.62, 1] as const;

const HELD_BLOOM = { alpha: 0.12, width: 3.2 } as const;

/** In canvas pixels. */
const GLOW_PX = 64;

const GLOW_SPREAD = 7;

const FLARE_DECAY_SEC = 0.14;

interface NoteLightsFrame {
  readonly score: Score;
  readonly names: readonly string[];
  /** In seconds. */
  readonly songSec: number;
  readonly audible: readonly boolean[];
  readonly lit: boolean;
}

/** In CSS pixels. */
interface Lanes {
  readonly top: number;
  readonly height: number;
  readonly left: number;
  readonly right: number;
  readonly thick: number;
}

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

/** The stateless 2D note-lights roll at the bottom of the page (design 2.8). */
export class NoteLights {
  readonly element: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  readonly #target: Window;
  readonly #glows: readonly HTMLCanvasElement[];
  readonly #beams: readonly HTMLCanvasElement[];
  readonly #headGlow: HTMLCanvasElement;
  readonly #still: MediaQueryList;
  readonly #spot = new Float32Array(4);
  #visible = new Uint32Array(1024);
  #bases = new Float32Array(0);
  #steps = new Float32Array(0);
  #levels = new Float32Array(0);
  #flashes = new Float32Array(0);
  #score: Score | null = null;
  #track: NoteTrack | null = null;
  #measured: {
    names: readonly string[];
    font: string;
    capitals: readonly string[];
    width: number;
  } | null = null;
  /** In CSS pixels. */
  #width = 0;
  /** In CSS pixels. */
  #height = 0;
  #lit = false;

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

  setShown(shown: boolean): void {
    this.element.hidden = !shown;
  }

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

  #noteY(track: NoteTrack, note: number): number {
    const seat = track.seats[note] ?? 0;
    const key = (track.pitches[note] ?? 0) - (track.seatLows[seat] ?? 0);
    return (this.#bases[seat] ?? 0) - key * (this.#steps[seat] ?? 0);
  }

  #drawLaneLines(lanes: Lanes, seatCount: number): void {
    const context = this.#context;
    context.fillStyle = LANE_LINE_COLOR;
    for (let seat = 1; seat < seatCount; seat++) {
      const y = Math.round(lanes.top + seat * lanes.height);
      context.fillRect(lanes.left, y, lanes.right - lanes.left, 1);
    }
  }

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

  #drawSpot(glow: HTMLCanvasElement, x: number, y: number, gain: number): void {
    const spot = this.#spot;
    const size = (spot[3] ?? 0) * GLOW_SPREAD;
    const left = x + (spot[0] ?? 0) - size / 2;
    const top = y + (spot[1] ?? 0) - size / 2;
    this.#context.globalAlpha = Math.max(0, (spot[2] ?? 0) * gain);
    this.#context.drawImage(glow, left, top, size, size);
  }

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
