import { DEFAULT_SPEED, SPEEDS, speedText } from '../app/bar-rules.ts';
import type { Speed } from '../app/bar-rules.ts';
import { clockText, seekValueText } from '../app/time-text.ts';
import { CONTROL_KEYS, tooltipText } from '../app/tooltips.ts';
import type { ControlKey } from '../app/tooltips.ts';
import { createButton, createElement, setAttribute, setText } from './dom.ts';
import { createIcon, setIcon } from './icons.ts';
import type { IconName } from './icons.ts';
import type { PlaybackSlots } from './settings.ts';
import type { Tooltips } from './tooltip.ts';
import { clamp01 } from '@pawchestra/core/math.ts';

export interface BarActions {
  readonly onPlay: () => void;
  /** In song seconds. */
  readonly onSeek: (songSec: number) => void;
  readonly onSpeed: (speed: Speed) => void;
  /** From 0 to 100. */
  readonly onVolume: (volume: number) => void;
  readonly onMute: () => void;
  readonly onCamera: () => void;
  readonly onFullScreen: () => void;
  readonly onDrawer: () => void;
}

interface BarView {
  readonly playLabel: 'Play' | 'Pause' | 'Play again';
  readonly pieceShown: boolean;
  /** In seconds. */
  readonly songSec: number;
  /** In whole seconds. */
  readonly lengthSec: number;
  readonly seekable: boolean;
  readonly muted: boolean;
  /** From 0 to 100. */
  readonly volume: number;
  readonly cinematicCamera: boolean;
  readonly fullScreen: boolean;
  readonly drawerOpen: boolean;
  readonly shown: boolean;
}

const PLAY_ICONS = {
  Play: 'play',
  Pause: 'pause',
  'Play again': 'replay',
} as const satisfies Readonly<Record<BarView['playLabel'], IconName>>;

/** In CSS pixels, as in `ui.css`. */
const THUMB_PX = 14;

/**
 * Gives the song time in whole seconds under `clientX`. The thumb stops half its width inside
 * each end of the track (design 2.8).
 */
function pointerSeconds(input: HTMLInputElement, clientX: number): number {
  const box = input.getBoundingClientRect();
  const track = Math.max(1, box.width - THUMB_PX);
  const share = clamp01((clientX - box.left - THUMB_PX / 2) / track);
  return Math.round(share * Number(input.max));
}

/**
 * In milliseconds. After a tap shows the hidden bar, its controls take the pointer again if no
 * click came (a long press or a drag gives no click).
 */
const WAKE_END_MS = 500;

function createSpeedMenu(onSpeed: (speed: Speed) => void): HTMLSelectElement {
  const menu = createElement('select', 'speed');
  menu.setAttribute('aria-label', 'Speed');
  for (const speed of SPEEDS) {
    const option = createElement('option', '', speedText(speed));
    option.value = String(speed);
    option.selected = speed === DEFAULT_SPEED;
    menu.append(option);
  }
  menu.addEventListener('change', () => {
    const speed = SPEEDS.find((value) => String(value) === menu.value);
    if (speed !== undefined) {
      onSpeed(speed);
    }
  });
  return menu;
}

function createRange(className: string, label: string, max: number): HTMLInputElement {
  const input = createElement('input', className);
  input.type = 'range';
  input.min = '0';
  input.max = String(max);
  input.step = '1';
  input.setAttribute('aria-label', label);
  return input;
}

/**
 * Sets `--fill` from 0 to 1 for `ui.css`, because the track of Chromium and WebKit has no
 * element for the filled part (design 2.8).
 */
function showFill(input: HTMLInputElement): void {
  const range = Number(input.max) - Number(input.min);
  const fill = range > 0 ? (Number(input.value) - Number(input.min)) / range : 0;
  const text = fill.toFixed(4);
  if (input.style.getPropertyValue('--fill') !== text) {
    input.style.setProperty('--fill', text);
  }
}

function createButtonText(text: string): HTMLElement {
  const element = createElement('span', 'button-text', text);
  element.setAttribute('aria-hidden', 'true');
  return element;
}

/** The player bar at the bottom of the page (design 2.3, 2.8). */
export class Bar {
  readonly element: HTMLElement;
  readonly #play: HTMLButtonElement;
  readonly #playIcon: SVGSVGElement;
  readonly #time: HTMLElement;
  readonly #seek: HTMLInputElement;
  readonly #length: HTMLElement;
  readonly #speed: HTMLSelectElement;
  readonly #mute: HTMLButtonElement;
  readonly #muteIcon: SVGSVGElement;
  readonly #volume: HTMLInputElement;
  readonly #camera: HTMLButtonElement;
  readonly #divider: HTMLElement;
  readonly #fullScreen: HTMLButtonElement;
  readonly #fullScreenIcon: SVGSVGElement;
  readonly #fullScreenText: HTMLElement;
  readonly #drawer: HTMLButtonElement;
  readonly #tooltips: Tooltips;
  #dragging = false;
  #pointerSec: number | null = null;
  #hovered = false;
  /**
   * True from a press on the hidden bar until the click of that tap, so that the tap only shows
   * the bar (design 2.3). The browser finds the target of a tap at its end, after the bar shows.
   */
  #waking = false;
  #wakeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(actions: BarActions, volume: number, canFullScreen: boolean, tooltips: Tooltips) {
    this.#tooltips = tooltips;
    this.element = createElement('nav', 'bar');
    this.element.setAttribute('aria-label', 'Player controls');

    this.#play = createButton('play', 'Play');
    this.#playIcon = createIcon('play');
    this.#play.append(this.#playIcon);
    this.#play.addEventListener('click', actions.onPlay);

    this.#time = createElement('span', 'time', '0:00');
    this.#seek = createRange('seek', 'Seek', 0);
    this.#seek.value = '0';
    this.#seek.addEventListener('input', () => {
      actions.onSeek(Number(this.#seek.value));
    });
    this.#seek.addEventListener('pointerdown', () => {
      this.#dragging = true;
    });
    this.#seek.addEventListener('change', () => {
      this.#dragging = false;
    });
    window.addEventListener('pointerup', () => {
      this.#dragging = false;
    });
    this.#length = createElement('span', 'time length', '0:00');
    this.#speed = createSpeedMenu(actions.onSpeed);

    this.#mute = createButton('', 'Mute');
    this.#mute.setAttribute('aria-pressed', 'false');
    this.#muteIcon = createIcon('volume');
    this.#mute.append(this.#muteIcon);
    this.#mute.addEventListener('click', actions.onMute);

    const volumeSlider = createRange('volume', 'Volume', 100);
    volumeSlider.value = String(volume);
    showFill(volumeSlider);
    volumeSlider.addEventListener('input', () => {
      showFill(volumeSlider);
      actions.onVolume(Number(volumeSlider.value));
    });
    this.#volume = volumeSlider;

    this.#camera = createButton('camera', 'Cinematic camera');
    this.#camera.setAttribute('aria-pressed', 'false');
    this.#camera.append(createIcon('clapperboard'));
    this.#camera.addEventListener('click', actions.onCamera);

    this.#fullScreen = createButton('full-screen', 'Full screen');
    this.#fullScreenIcon = createIcon('full-screen');
    this.#fullScreenText = createButtonText('Full screen');
    this.#fullScreen.append(this.#fullScreenIcon, this.#fullScreenText);
    this.#fullScreen.hidden = !canFullScreen;
    this.#fullScreen.addEventListener('click', actions.onFullScreen);

    this.#drawer = createButton('drawer-button', 'Open the drawer');
    this.#drawer.setAttribute('aria-expanded', 'false');
    this.#drawer.append(createIcon('drawer'));
    this.#drawer.addEventListener('click', actions.onDrawer);

    this.element.addEventListener('pointerenter', () => {
      this.#hovered = true;
    });
    this.element.addEventListener('pointerleave', () => {
      this.#hovered = false;
    });
    this.#guardWakingTap();
    this.#addTooltip(this.#play, CONTROL_KEYS.play);
    this.#addSeekTooltip();
    this.#addTooltip(this.#speed, null);
    this.#addTooltip(this.#mute, CONTROL_KEYS.mute);
    this.#addTooltip(this.#volume, CONTROL_KEYS.volume);
    this.#addTooltip(this.#camera, CONTROL_KEYS.camera);
    this.#addTooltip(this.#fullScreen, CONTROL_KEYS.fullScreen);
    this.#addTooltip(this.#drawer, null);

    const volumeGroup = createElement('div', 'volume-group');
    volumeGroup.append(this.#mute, this.#volume);
    const divider = createElement('span', 'bar-divider');
    divider.setAttribute('aria-hidden', 'true');
    this.#divider = divider;
    this.element.append(
      this.#play,
      this.#time,
      this.#seek,
      this.#length,
      this.#speed,
      volumeGroup,
      divider,
      this.#camera,
      this.#fullScreen,
      this.#drawer,
    );
  }

  #guardWakingTap(): void {
    this.element.addEventListener('pointerdown', () => {
      if (this.element.classList.contains('is-hidden')) {
        clearTimeout(this.#wakeTimer);
        this.#setWaking(true);
      }
    });
    const endTap = (): void => {
      if (this.#waking) {
        clearTimeout(this.#wakeTimer);
        this.#wakeTimer = setTimeout(() => {
          this.#setWaking(false);
        }, WAKE_END_MS);
      }
    };
    window.addEventListener('pointerup', endTap);
    window.addEventListener('pointercancel', endTap);
    window.addEventListener(
      'click',
      (event) => {
        if (!this.#waking) {
          return;
        }
        if (event.target instanceof Node && this.element.contains(event.target)) {
          event.preventDefault();
          event.stopPropagation();
        }
        clearTimeout(this.#wakeTimer);
        this.#setWaking(false);
      },
      true,
    );
  }

  #addTooltip(control: HTMLElement, key: ControlKey | null): void {
    if (key) {
      control.setAttribute('aria-keyshortcuts', key.shortcuts);
    }
    this.#tooltips.attach(control, () =>
      tooltipText(control.getAttribute('aria-label') ?? '', key),
    );
  }

  #addSeekTooltip(): void {
    const seek = this.#seek;
    const key = CONTROL_KEYS.seek;
    seek.setAttribute('aria-keyshortcuts', key.shortcuts);
    this.#tooltips.attach(seek, () => {
      const text = tooltipText(seek.getAttribute('aria-label') ?? '', key);
      return this.#pointerSec === null || seek.disabled
        ? text
        : `${clockText(this.#pointerSec)} · ${text}`;
    });
    seek.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') {
        return;
      }
      this.#pointerSec = pointerSeconds(seek, event.clientX);
      this.#tooltips.follow(seek, event.clientX);
    });
    seek.addEventListener('pointerleave', () => {
      this.#pointerSec = null;
    });
  }

  #setWaking(waking: boolean): void {
    this.#waking = waking;
    this.element.classList.toggle('is-waking', waking);
  }

  addStageButton(button: HTMLButtonElement): void {
    this.#divider.after(button);
  }

  /** Moves the speed menu, the volume slider, and the full screen button into "Playback" on a phone, or back into the bar (design 2.8). */
  placePlayback(slots: PlaybackSlots | null): void {
    if (slots) {
      slots.speed.append(this.#speed);
      slots.volume.append(this.#volume);
      slots.buttons.append(this.#fullScreen);
    } else {
      this.#length.after(this.#speed);
      this.#mute.after(this.#volume);
      this.#camera.after(this.#fullScreen);
    }
  }

  showSpeed(speed: Speed): void {
    this.#speed.value = String(speed);
  }

  focusPlay(): void {
    this.#play.focus();
  }

  focusDrawerButton(): void {
    this.#drawer.focus();
  }

  get hovered(): boolean {
    return this.#hovered;
  }

  /**
   * True while a control of the bar has the keyboard focus. A focus from a click or a tap does not
   * count, so that the bar still hides during play (design 2.3).
   */
  get focused(): boolean {
    return this.element.querySelector(':focus-visible') !== null;
  }

  update(view: BarView): void {
    setAttribute(this.#play, 'aria-label', view.playLabel);
    if (this.#playIcon.dataset['shown'] !== view.playLabel) {
      this.#playIcon.dataset['shown'] = view.playLabel;
      setIcon(this.#playIcon, PLAY_ICONS[view.playLabel]);
    }

    const current = Math.min(Math.max(0, Math.floor(view.songSec)), view.lengthSec);
    setText(this.#time, clockText(current));
    setText(this.#length, clockText(view.lengthSec));
    setAttribute(this.#seek, 'max', String(view.lengthSec));
    if (!this.#dragging) {
      if (this.#seek.value !== String(current)) {
        this.#seek.value = String(current);
      }
      setAttribute(this.#seek, 'aria-valuetext', seekValueText(current, view.lengthSec));
    } else {
      const dragged = Number(this.#seek.value);
      setText(this.#time, clockText(dragged));
      setAttribute(this.#seek, 'aria-valuetext', seekValueText(dragged, view.lengthSec));
    }
    this.#seek.disabled = !view.seekable;
    showFill(this.#seek);
    this.element.classList.toggle('is-empty', !view.pieceShown);

    setAttribute(this.#mute, 'aria-pressed', String(view.muted));
    if (this.#volume.value !== String(view.volume)) {
      this.#volume.value = String(view.volume);
      showFill(this.#volume);
    }
    if (this.#muteIcon.dataset['shown'] !== String(view.muted)) {
      this.#muteIcon.dataset['shown'] = String(view.muted);
      setIcon(this.#muteIcon, view.muted ? 'volume-off' : 'volume');
    }

    setAttribute(this.#camera, 'aria-pressed', String(view.cinematicCamera));

    setAttribute(
      this.#fullScreen,
      'aria-label',
      view.fullScreen ? 'Exit full screen' : 'Full screen',
    );
    setText(this.#fullScreenText, view.fullScreen ? 'Exit full screen' : 'Full screen');
    if (this.#fullScreenIcon.dataset['shown'] !== String(view.fullScreen)) {
      this.#fullScreenIcon.dataset['shown'] = String(view.fullScreen);
      setIcon(this.#fullScreenIcon, view.fullScreen ? 'exit-full-screen' : 'full-screen');
    }

    setAttribute(this.#drawer, 'aria-expanded', String(view.drawerOpen));
    setAttribute(
      this.#drawer,
      'aria-label',
      view.drawerOpen ? 'Close the drawer' : 'Open the drawer',
    );
    this.element.classList.toggle('is-hidden', !view.shown);
    if (view.shown) {
      this.#tooltips.refresh();
    } else {
      this.#tooltips.hideIn(this.element);
    }
  }
}
