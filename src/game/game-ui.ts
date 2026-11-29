import type { DemoId } from '../app/demos.ts';
import { LEVELS } from './chart.ts';
import type { Level } from './chart.ts';
import type { Grade, JudgmentCounts } from './judge.ts';

/** The text of each level on its button (design 2.9). */
export const LEVEL_TEXT: Readonly<Record<Level, string>> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

/** One row of the piece list. */
export interface PieceRow {
  readonly id: DemoId;
  readonly title: string;
  readonly composer: string;
  /** The length, for example "3:44". */
  readonly length: string;
}

/** One row of the part list: the whole orchestra, or one seat. */
export interface PartRow {
  /** The index of the part in the list. */
  readonly part: number;
  /** For example "Violins 1". */
  readonly name: string;
  /** For example "5 rabbits". */
  readonly animals: string;
  /** The fur color of the species, as `#rrggbb`. */
  readonly color: string;
  /** From 1 to 5. */
  readonly stars: number;
}

/** The state of the menu (design 2.9). */
export interface MenuView {
  readonly pieces: readonly PieceRow[];
  readonly piece: DemoId;
  /** The parts of the piece, or `null` while the piece builds. */
  readonly parts: readonly PartRow[] | null;
  readonly part: number | null;
  readonly level: Level;
  /** The best play of the selection, for example "Best: 48 200 (A)", or `null`. */
  readonly best: string | null;
  readonly offsetMs: number;
}

/** The state of the start button. */
export interface StartView {
  readonly label: string;
  readonly ready: boolean;
}

/** The values of the display during the play (design 2.9). */
/** The place of the line of the pads on the screen, for the texts over it (design 2.9). */
export interface HudAnchor {
  /** The middle of the line of the pads, in CSS pixels. */
  readonly x: number;
  readonly y: number;
  /** The width of the lanes at the pads, in CSS pixels. */
  readonly width: number;
}

/** The kinds of callout over the pads. */
export type CalloutKind = 'perfect' | 'great' | 'good' | 'miss';

/** The text of each callout. */
const CALLOUT_TEXT: Readonly<Record<CalloutKind, string>> = {
  perfect: 'Perfect',
  great: 'Great',
  good: 'Good',
  miss: 'Miss',
};

/** The values that the heads-up display of the game shows in a frame (`GameUi.update()`). */
export interface HudView {
  /** The hits in a row. */
  readonly combo: number;
  /** The multiplier of the points, with the spotlight. */
  readonly multiplier: number;
  /** The share of the combo toward the next multiplier, from 0 to 1. */
  readonly multiplierShare: number;
  /** The place of the pads, or `null` before the first frame of the play. */
  readonly anchor: HudAnchor | null;
  /** The points of the play. */
  readonly score: number;
  /** The accuracy of the judged notes, from 0 to 1. */
  readonly accuracy: number;
  /** The spotlight meter, from 0 to 1. */
  readonly spotlight: number;
  /**
   * True when the spotlight meter is at `SPOTLIGHT_MIN` of `game-app.ts` or more, so that the
   * player can turn it on.
   */
  readonly spotlightReady: boolean;
  /** True while the spotlight is on. */
  readonly spotlightOn: boolean;
  /** The text of the count-in, or `null` after it. */
  readonly countIn: string | null;
  /** The share of the song that passed, from 0 to 1. */
  readonly progress: number;
}

/** The results of a play (design 2.9). */
export interface ResultsView {
  readonly grade: Grade;
  readonly score: number;
  readonly accuracy: number;
  readonly maxCombo: number;
  readonly counts: Readonly<JudgmentCounts>;
  readonly notes: number;
  readonly newBest: boolean;
  readonly piece: string;
  readonly seat: string;
  readonly level: Level;
}

/** The actions of the UI of the game. */
export interface GameUiActions {
  readonly onPiece: (id: DemoId) => void;
  readonly onPart: (part: number) => void;
  readonly onLevel: (level: Level) => void;
  readonly onOffset: (offsetMs: number) => void;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onMenu: () => void;
  readonly onSpotlight: () => void;
}

/**
 * Makes an element with a class and a text.
 *
 * @param tag The tag.
 * @param className The class, or `''`.
 * @param text The text, or `''`.
 * @returns The element.
 */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text) {
    element.textContent = text;
  }
  return element;
}

/**
 * Makes a button with a text and an action.
 *
 * @param className The class.
 * @param text The text.
 * @param action The action of a click.
 * @returns The button.
 */
function button(className: string, text: string, action: () => void): HTMLButtonElement {
  const element = el('button', className, text);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

/**
 * Formats a score with a thin space between the groups of three digits.
 *
 * @param score The score.
 * @returns The text.
 */
export function scoreText(score: number): string {
  return Math.round(score).toLocaleString('en-US').replaceAll(',', ' ');
}

/**
 * Gives the stars of a difficulty, as filled and empty stars.
 *
 * @param stars From 1 to 5.
 * @returns The text.
 */
function starsText(stars: number): string {
  return '★'.repeat(stars) + '☆'.repeat(5 - stars);
}

/** The paw of the logo of the app (`index.html`). */
const PAW_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="4.8" cy="10.6" rx="2.1" ry="2.7" transform="rotate(-24 4.8 10.6)"/><ellipse cx="9.3" cy="5.6" rx="2.2" ry="2.9" transform="rotate(-8 9.3 5.6)"/><ellipse cx="14.7" cy="5.6" rx="2.2" ry="2.9" transform="rotate(8 14.7 5.6)"/><ellipse cx="19.2" cy="10.6" rx="2.1" ry="2.7" transform="rotate(24 19.2 10.6)"/><path d="M12 11.6c-3.4 0-6.6 3.7-6.6 6.6 0 1.9 1.5 3 3.2 3 1.4 0 2.3-.7 3.4-.7s2 .7 3.4.7c1.7 0 3.2-1.1 3.2-3 0-2.9-3.2-6.6-6.6-6.6z"/></svg>`;

/** The icon of the pause button. */
const PAUSE_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.5v11M13 4.5v11"/></svg>`;

/**
 * The DOM of the game (design 2.9): the menu, the display during the play, the pause card, and
 * the results. The page calls {@link GameUi.update} in each frame, and it changes the DOM only
 * when a value changes.
 */
export class GameUi {
  readonly #root: HTMLElement;
  readonly #actions: GameUiActions;
  readonly #menu: HTMLElement;
  readonly #pieceList: HTMLElement;
  readonly #seatList: HTMLElement;
  readonly #levels: HTMLElement;
  readonly #best: HTMLElement;
  readonly #start: HTMLButtonElement;
  readonly #offset: HTMLInputElement;
  readonly #offsetValue: HTMLOutputElement;
  readonly #hud: HTMLElement;
  readonly #hudTitle: HTMLElement;
  readonly #hudSeat: HTMLElement;
  readonly #score: HTMLElement;
  readonly #accuracy: HTMLElement;
  readonly #progress: HTMLElement;
  readonly #spotlight: HTMLButtonElement;
  readonly #spotlightFill: HTMLElement;
  readonly #countIn: HTMLElement;
  readonly #callout: HTMLElement;
  readonly #combo: HTMLElement;
  readonly #comboValue: HTMLElement;
  readonly #multiplier: HTMLElement;
  readonly #banner: HTMLElement;
  readonly #touch: HTMLElement;
  readonly #pause: HTMLElement;
  readonly #results: HTMLElement;
  readonly #help: HTMLElement;
  /** The texts that the DOM shows, so that a frame writes only the changes. */
  readonly #shown = new Map<string, string>();
  /** The menu of the last {@link GameUi.showMenu}, to skip a render with no change. */
  #menuView: MenuView | null = null;

  /**
   * Makes the DOM of the game in a parent.
   *
   * @param parent The parent, the body of the page.
   * @param actions The actions of the controls.
   * @param touch True on a touch screen, which has no keys.
   */
  constructor(parent: HTMLElement, actions: GameUiActions, touch: boolean) {
    this.#actions = actions;
    this.#root = el('div', 'game');
    this.#root.dataset['phase'] = 'menu';

    const brand = el('a', 'brand');
    brand.href = import.meta.env.BASE_URL;
    brand.innerHTML = `${PAW_SVG}<span>Pawchestra</span>`;
    brand.setAttribute('aria-label', 'Pawchestra, back to the player');

    this.#menu = el('section', 'menu');
    this.#menu.setAttribute('aria-label', 'Play along');
    const head = el('header', 'menu-head');
    head.append(brand, el('h1', 'menu-title', 'Play along'));
    head.append(
      el(
        'p',
        'menu-intro',
        'Conduct the whole orchestra, or play the part of one section. Catch each note that the animals send you, in time with the music.',
      ),
    );
    this.#pieceList = el('div', 'list pieces');
    this.#pieceList.setAttribute('role', 'listbox');
    this.#pieceList.setAttribute('aria-label', 'Music');
    this.#seatList = el('div', 'list seats');
    this.#seatList.setAttribute('role', 'listbox');
    this.#seatList.setAttribute('aria-label', 'Your part');
    this.#levels = el('div', 'levels');
    this.#levels.setAttribute('role', 'radiogroup');
    this.#levels.setAttribute('aria-label', 'Level');
    for (const level of LEVELS) {
      const choice = button('level', LEVEL_TEXT[level], () => {
        actions.onLevel(level);
      });
      choice.dataset['level'] = level;
      choice.setAttribute('role', 'radio');
      this.#levels.append(choice);
    }
    this.#best = el('p', 'best');
    this.#start = button('start', 'Start', () => {
      actions.onStart();
    });
    const timing = el('details', 'timing');
    const summary = el('summary', '', 'Timing');
    this.#offset = el('input', 'offset');
    this.#offset.type = 'range';
    this.#offset.min = '-150';
    this.#offset.max = '150';
    this.#offset.step = '5';
    this.#offset.id = 'offset';
    this.#offset.addEventListener('input', () => {
      actions.onOffset(Number(this.#offset.value));
    });
    this.#offsetValue = el('output', 'offset-value');
    this.#offsetValue.htmlFor.add('offset');
    const offsetLabel = el('label', 'offset-label', 'Tap offset');
    offsetLabel.htmlFor = 'offset';
    const offsetHelp = el(
      'p',
      'offset-help',
      'If your hits are late, move the slider to the left. If they are early, move it to the right.',
    );
    const offsetRow = el('div', 'offset-row');
    offsetRow.append(offsetLabel, this.#offset, this.#offsetValue);
    timing.append(summary, offsetRow, offsetHelp);

    this.#help = el(
      'p',
      'help',
      touch
        ? 'One thumb on each lane. Hold a long note, tap fast on a striped roll, and tap the spotlight when it glows.'
        : 'Keys D F J K, or the arrow keys. Hold a long note, and tap fast on a striped roll. Space starts the spotlight, and Escape pauses.',
    );
    const body = el('div', 'menu-body');
    const pieceBlock = el('div', 'block');
    pieceBlock.append(el('h2', '', 'Music'), this.#pieceList);
    const seatBlock = el('div', 'block');
    seatBlock.append(el('h2', '', 'Your part'), this.#seatList);
    const levelBlock = el('div', 'block');
    levelBlock.append(el('h2', '', 'Level'), this.#levels);
    body.append(pieceBlock, seatBlock, levelBlock, timing);
    const foot = el('footer', 'menu-foot');
    foot.append(this.#best, this.#start, this.#help);
    this.#menu.append(head, body, foot);

    this.#hud = el('div', 'hud');
    const titleBox = el('div', 'hud-title');
    this.#hudTitle = el('p', 'hud-piece');
    this.#hudSeat = el('p', 'hud-seat');
    titleBox.append(this.#hudTitle, this.#hudSeat);
    const scoreBox = el('div', 'hud-score');
    this.#score = el('p', 'score', '0');
    this.#accuracy = el('p', 'accuracy', '100%');
    scoreBox.append(this.#score, this.#accuracy);
    const pause = button('pause', '', () => {
      actions.onPause();
    });
    pause.innerHTML = PAUSE_SVG;
    pause.setAttribute('aria-label', touch ? 'Pause' : 'Pause (Escape)');
    this.#progress = el('div', 'progress');
    this.#progress.append(el('span', ''));
    this.#spotlight = button('spotlight', '', () => {
      actions.onSpotlight();
    });
    this.#spotlight.setAttribute('aria-label', touch ? 'Spotlight' : 'Spotlight (Space)');
    this.#spotlightFill = el('span', 'spotlight-fill');
    this.#spotlight.append(this.#spotlightFill, el('span', 'spotlight-text', 'Spotlight'));
    this.#countIn = el('p', 'count-in');
    this.#countIn.setAttribute('aria-live', 'polite');
    this.#callout = el('p', 'callout');
    this.#combo = el('p', 'combo');
    this.#comboValue = el('span', 'combo-value');
    this.#combo.append(this.#comboValue, el('span', 'combo-label', 'combo'));
    this.#multiplier = el('p', 'multiplier');
    this.#banner = el('p', 'banner');
    this.#banner.setAttribute('aria-live', 'polite');
    this.#hud.append(
      titleBox,
      scoreBox,
      pause,
      this.#progress,
      this.#spotlight,
      this.#countIn,
      this.#combo,
      this.#multiplier,
      this.#callout,
      this.#banner,
    );
    // The touch areas of the lanes cover the screen under the controls (design 2.9).
    this.#touch = el('div', 'touch');
    this.#touch.setAttribute('aria-hidden', 'true');

    this.#pause = el('section', 'card pause-card');
    this.#pause.setAttribute('aria-label', 'Paused');
    this.#pause.append(
      el('h2', '', 'Paused'),
      button('primary', 'Resume', () => {
        actions.onResume();
      }),
      button('secondary', 'Restart', () => {
        actions.onRestart();
      }),
      button('secondary', 'Select a different part', () => {
        actions.onMenu();
      }),
    );

    this.#results = el('section', 'card results-card');
    this.#results.setAttribute('aria-label', 'Results');
    this.#root.append(this.#touch, this.#menu, this.#hud, this.#pause, this.#results);
    parent.append(this.#root);
  }

  /** The element of the game, for the effects of its phase in the CSS. */
  get root(): HTMLElement {
    return this.#root;
  }

  /**
   * Shows a phase of the game: the menu, the play, the pause card, or the results.
   *
   * @param phase The phase.
   */
  showPhase(phase: 'menu' | 'play' | 'paused' | 'results'): void {
    if (this.#root.dataset['phase'] === phase) {
      return;
    }
    this.#root.dataset['phase'] = phase;
    const focus =
      phase === 'menu'
        ? this.#start
        : phase === 'paused'
          ? this.#pause.querySelector('button')
          : this.#results.querySelector('button');
    if (phase !== 'play') {
      focus?.focus({ preventScroll: true });
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  /**
   * Shows the menu (design 2.9). It renders the lists again only when the view changes.
   *
   * @param view The state of the menu.
   */
  showMenu(view: MenuView): void {
    const last = this.#menuView;
    this.#menuView = view;
    if (!last || last.pieces !== view.pieces || last.piece !== view.piece) {
      this.#renderPieces(view);
    }
    if (!last || last.parts !== view.parts || last.part !== view.part) {
      this.#renderSeats(view);
    }
    for (const choice of this.#levels.children) {
      if (choice instanceof HTMLElement) {
        const checked = choice.dataset['level'] === view.level;
        choice.setAttribute('aria-checked', String(checked));
      }
    }
    this.#best.textContent = view.best ?? 'No best score yet';
    this.#offset.value = String(view.offsetMs);
    this.#offsetValue.textContent = `${view.offsetMs > 0 ? '+' : ''}${view.offsetMs} ms`;
  }

  /**
   * Renders the piece list.
   *
   * @param view The state of the menu.
   */
  #renderPieces(view: MenuView): void {
    const rows = view.pieces.map((piece) => {
      const row = button('row piece', '', () => {
        this.#actions.onPiece(piece.id);
      });
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(piece.id === view.piece));
      const text = el('span', 'row-text');
      text.append(el('span', 'row-name', piece.title), el('span', 'row-sub', piece.composer));
      row.append(text, el('span', 'row-meta', piece.length));
      return row;
    });
    this.#pieceList.replaceChildren(...rows);
    this.#pieceList.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Renders the part list. While the piece builds, it shows a line in place of the parts.
   *
   * @param view The state of the menu.
   */
  #renderSeats(view: MenuView): void {
    if (!view.parts) {
      this.#seatList.replaceChildren(el('p', 'list-note', 'The orchestra takes its seats…'));
      return;
    }
    if (view.parts.length === 0) {
      this.#seatList.replaceChildren(el('p', 'list-note', 'This piece has no part to play.'));
      return;
    }
    const rows = view.parts.map((seat) => {
      const row = button('row seat', '', () => {
        this.#actions.onPart(seat.part);
      });
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(seat.part === view.part));
      const dot = el('span', 'dot');
      dot.style.background = seat.color;
      const text = el('span', 'row-text');
      text.append(el('span', 'row-name', seat.name), el('span', 'row-sub', seat.animals));
      const stars = el('span', 'row-meta stars', starsText(seat.stars));
      stars.setAttribute('aria-label', `Difficulty ${seat.stars} of 5`);
      row.append(dot, text, stars);
      return row;
    });
    this.#seatList.replaceChildren(...rows);
    this.#seatList.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Shows the state of the start button.
   *
   * @param view The state.
   */
  showStart(view: StartView): void {
    this.#setText('start', this.#start, view.label);
    this.#start.classList.toggle('waiting', !view.ready);
  }

  /**
   * Shows the piece and the part of the play.
   *
   * @param piece The title of the piece.
   * @param seat The name of the part, with its level.
   */
  showPlay(piece: string, seat: string): void {
    this.#hudTitle.textContent = piece;
    this.#hudSeat.textContent = seat;
  }

  /**
   * Shows the values of a frame of the play.
   *
   * @param view The values.
   */
  update(view: HudView): void {
    this.#setText('score', this.#score, scoreText(view.score));
    this.#setText('accuracy', this.#accuracy, `${(view.accuracy * 100).toFixed(1)}%`);
    const fill = `${Math.round(view.spotlight * 100)}%`;
    if (this.#shown.get('spotlight') !== fill) {
      this.#shown.set('spotlight', fill);
      this.#spotlightFill.style.height = fill;
    }
    const state = view.spotlightOn ? 'on' : view.spotlightReady ? 'ready' : 'off';
    if (this.#spotlight.dataset['state'] !== state) {
      this.#spotlight.dataset['state'] = state;
    }
    const progress = `${(view.progress * 100).toFixed(1)}%`;
    if (this.#shown.get('progress') !== progress) {
      this.#shown.set('progress', progress);
      this.#progress.style.setProperty('--progress', progress);
    }
    this.#setText('count', this.#countIn, view.countIn ?? '');
    this.#countIn.classList.toggle('shown', view.countIn !== null);
    this.#setText('combo', this.#comboValue, String(view.combo));
    this.#combo.classList.toggle('shown', view.combo >= 5);
    this.#setText('multiplier', this.#multiplier, `×${view.multiplier}`);
    this.#multiplier.classList.toggle('active', view.multiplier > 1);
    const ring = `${Math.round(view.multiplierShare * 100)}%`;
    if (this.#shown.get('ring') !== ring) {
      this.#shown.set('ring', ring);
      this.#multiplier.style.setProperty('--share', ring);
    }
    const anchor = view.anchor;
    if (anchor) {
      const place = `${Math.round(anchor.x)} ${Math.round(anchor.y)} ${Math.round(anchor.width)}`;
      if (this.#shown.get('anchor') !== place) {
        this.#shown.set('anchor', place);
        const style = this.#hud.style;
        style.setProperty('--pad-x', `${Math.round(anchor.x)}px`);
        style.setProperty('--pad-y', `${Math.round(anchor.y)}px`);
        style.setProperty('--pad-width', `${Math.round(anchor.width)}px`);
      }
    }
  }

  /** The layer of the touch areas of the lanes. */
  get touchLayer(): HTMLElement {
    return this.#touch;
  }

  /**
   * Shows the result of a note over the pads, with a short pop.
   *
   * @param kind The result.
   */
  showCallout(kind: CalloutKind): void {
    this.#popCallout(CALLOUT_TEXT[kind], kind);
    if (kind !== 'miss') {
      this.#comboValue.animate([{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], {
        duration: 160,
        easing: 'ease-out',
      });
    }
  }

  /**
   * Shows the taps of a roll over the pads: the taps and the goal, and only the taps in gold
   * after the taps fill the roll (design 2.9).
   *
   * @param taps The taps of the roll up to now.
   * @param goal The taps that fill the roll.
   */
  showRollTaps(taps: number, goal: number): void {
    const full = taps >= goal;
    this.#popCallout(full ? `${taps}` : `${taps} / ${goal}`, full ? 'roll-full' : 'roll');
  }

  /**
   * Shows a text over the pads, with a short pop.
   *
   * @param text The text.
   * @param kind The kind of the text, for its style.
   */
  #popCallout(text: string, kind: string): void {
    const callout = this.#callout;
    callout.textContent = text;
    callout.dataset['kind'] = kind;
    callout.getAnimations().forEach((animation) => {
      animation.cancel();
    });
    callout.animate(
      [
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1.35)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.2 },
        { opacity: 1, transform: 'translate(-50%, -60%) scale(1)', offset: 0.7 },
        { opacity: 0, transform: 'translate(-50%, -70%) scale(1)' },
      ],
      { duration: 600, easing: 'ease-out' },
    );
  }

  /**
   * Shows a banner across the screen: a combo, a gold phrase, or the spotlight.
   *
   * @param text The text.
   */
  showBanner(text: string): void {
    const banner = this.#banner;
    banner.textContent = text;
    banner.getAnimations().forEach((animation) => {
      animation.cancel();
    });
    banner.animate(
      [
        { opacity: 0, transform: 'translate(-30%, -50%)' },
        { opacity: 1, transform: 'translate(-50%, -50%)', offset: 0.2 },
        { opacity: 1, transform: 'translate(-50%, -50%)', offset: 0.75 },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.05)' },
      ],
      { duration: 1400, easing: 'ease-out' },
    );
  }

  /**
   * Shows the results of a play (design 2.9).
   *
   * @param view The results.
   */
  showResults(view: ResultsView): void {
    const grade = el('p', `grade grade-${view.grade}`, view.grade);
    const title = el('h2', '', view.newBest ? 'New best score' : 'Bravo');
    const line = el(
      'p',
      'results-line',
      `${view.piece} · ${view.seat} · ${LEVEL_TEXT[view.level]}`,
    );
    const score = el('p', 'results-score', scoreText(view.score));
    const stats = el('dl', 'stats');
    const add = (name: string, value: string): void => {
      const item = el('div', '');
      item.append(el('dt', '', name), el('dd', '', value));
      stats.append(item);
    };
    add('Accuracy', `${(view.accuracy * 100).toFixed(1)}%`);
    add('Longest combo', String(view.maxCombo));
    add('Perfect', String(view.counts.perfect));
    add('Great', String(view.counts.great));
    add('Good', String(view.counts.good));
    add('Miss', String(view.counts.miss));
    const actions = el('div', 'results-actions');
    actions.append(
      button('primary', 'Play again', () => {
        this.#actions.onRestart();
      }),
      button('secondary', 'Select a different part', () => {
        this.#actions.onMenu();
      }),
    );
    this.#results.replaceChildren(grade, title, line, score, stats, actions);
    this.#results.classList.toggle('new-best', view.newBest);
  }

  /**
   * Writes a text into an element when it changes.
   *
   * @param key The key of the text in {@link GameUi.#shown}.
   * @param element The element.
   * @param text The text.
   */
  #setText(key: string, element: HTMLElement, text: string): void {
    if (this.#shown.get(key) !== text) {
      this.#shown.set(key, text);
      element.textContent = text;
    }
  }
}
