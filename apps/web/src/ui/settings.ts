import {
  FRAME_RATE_OPTIONS,
  NOTES_OPTIONS,
  QUALITY_OPTIONS,
  SCENE_OPTIONS,
  SECTION_SIZE_OPTIONS,
  SETTING_HELP,
  WIREFRAME_OPTIONS,
} from '../app/settings.ts';
import type {
  AutoLabels,
  FrameRateSetting,
  NotesSetting,
  QualitySetting,
  SettingOption,
  WireframeSetting,
} from '../app/settings.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import type { SectionSize } from '@pawchestra/core/score/types.ts';
import { createButton, createElement, setAttribute, setText } from './dom.ts';

/** The 192 × 120 px venue previews in `public/scenes/` (design 2.8). */
export const SCENE_PICTURES: Readonly<Record<SceneId, string>> = {
  hall: 'scenes/hall.webp',
  'wood-hall': 'scenes/wood-hall.webp',
  'christmas-town': 'scenes/christmas-town.webp',
  'sunny-island': 'scenes/sunny-island.webp',
};

/** The most buttons that fit in one line of the drawer. */
const LINE_OPTIONS = 4;

class Segmented<T extends string> {
  readonly element: HTMLElement;
  readonly #buttons: readonly (readonly [T, HTMLButtonElement])[];

  constructor(
    label: string,
    options: readonly SettingOption<T>[],
    onSelect: (value: T) => void,
    pictures: Readonly<Record<T, string>> | null = null,
  ) {
    this.element = createElement('div', pictures ? 'segmented has-pictures' : 'segmented');
    this.element.classList.toggle('is-long', !pictures && options.length > LINE_OPTIONS);
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', label);
    this.#buttons = options.map((option) => {
      const button = createButton('', '');
      if (pictures) {
        // The name below the picture names the button, so the picture has no text of its own.
        const picture = createElement('img');
        picture.src = `${import.meta.env.BASE_URL}${pictures[option.value]}`;
        picture.alt = '';
        picture.width = 96;
        picture.height = 60;
        picture.loading = 'lazy';
        picture.decoding = 'async';
        button.append(picture, createElement('span', '', option.label));
      } else {
        button.textContent = option.label;
      }
      button.addEventListener('click', () => {
        onSelect(option.value);
      });
      return [option.value, button] as const;
    });
    this.element.append(...this.#buttons.map(([, button]) => button));
  }

  show(value: T, autoLabel: string): void {
    for (const [option, button] of this.#buttons) {
      setAttribute(button, 'aria-pressed', String(option === value));
      if (option === 'auto') {
        setText(button, autoLabel);
      }
    }
  }
}

export interface PlaybackSlots {
  readonly speed: HTMLElement;
  readonly volume: HTMLElement;
  readonly buttons: HTMLElement;
}

export interface SettingsActions {
  readonly onNotes: (notes: NotesSetting) => void;
  readonly onScene: (scene: SceneId) => void;
  readonly onSectionSize: (size: SectionSize) => void;
  readonly onQuality: (quality: QualitySetting) => void;
  readonly onFrameRate: (frameRate: FrameRateSetting) => void;
  readonly onWireframe: (wireframe: WireframeSetting) => void;
  /** A change of the checkbox of the setting "No pig" (design 2.8). */
  readonly onNoPig: (on: boolean) => void;
}

export interface SettingsView {
  readonly notes: NotesSetting;
  readonly scene: SceneId;
  readonly sectionSize: SectionSize;
  readonly quality: QualitySetting;
  readonly frameRate: FrameRateSetting;
  readonly wireframe: WireframeSetting;
  /** The setting "No pig" (design 2.8). */
  readonly noPig: boolean;
  readonly auto: AutoLabels;
}

function createSlot(label: string): HTMLElement {
  const slot = createElement('div', 'playback-slot');
  if (label) {
    slot.append(createElement('span', 'setting-label', label));
  }
  return slot;
}

function createGroup(
  label: string,
  control: HTMLElement,
  help: string,
  value: HTMLElement | null = null,
): HTMLElement {
  const head = createElement('div', 'setting-head');
  head.append(createElement('span', 'setting-label', label));
  if (value) {
    head.append(value);
  }
  const group = createElement('div', 'setting');
  group.append(head, control, createElement('p', 'setting-help', help));
  return group;
}

/**
 * Creates the group of a setting with a checkbox: the checkbox and its label on the head line, and
 * the dim line that explains it (design 2.8).
 */
function createCheckGroup(box: HTMLInputElement, label: string, help: string): HTMLElement {
  const head = createElement('label', 'setting-check');
  head.append(box, createElement('span', 'setting-label', label));
  const group = createElement('div', 'setting');
  group.append(head, createElement('p', 'setting-help', help));
  return group;
}

/** The "Settings" tab of the drawer (design 2.3, 2.8, 4.5, 11.6). */
export class Settings {
  readonly element: HTMLElement;
  readonly playback: PlaybackSlots;
  readonly #notes: Segmented<NotesSetting>;
  readonly #scene: Segmented<SceneId>;
  readonly #sectionSize: Segmented<SectionSize>;
  readonly #quality: Segmented<QualitySetting>;
  readonly #frameRate: Segmented<FrameRateSetting>;
  readonly #wireframe: Segmented<WireframeSetting>;
  /** The checkbox of the setting "No pig" (design 2.8). */
  readonly #noPig = createElement('input');
  readonly #fps = createElement('span', 'setting-value');

  constructor(actions: SettingsActions) {
    this.element = createElement('div', 'settings');
    this.playback = {
      speed: createSlot('Speed'),
      volume: createSlot('Volume'),
      buttons: createSlot(''),
    };
    const row = createElement('div', 'playback-row');
    row.append(this.playback.speed, this.playback.volume, this.playback.buttons);
    const playback = createElement('div', 'playback');
    playback.setAttribute('role', 'group');
    playback.setAttribute('aria-label', 'Playback');
    playback.append(row);
    this.#notes = new Segmented('Show notes', NOTES_OPTIONS, actions.onNotes);
    this.#scene = new Segmented('Scene', SCENE_OPTIONS, actions.onScene, SCENE_PICTURES);
    this.#sectionSize = new Segmented('Section size', SECTION_SIZE_OPTIONS, actions.onSectionSize);
    this.#quality = new Segmented('Quality', QUALITY_OPTIONS, actions.onQuality);
    this.#frameRate = new Segmented('Frame rate', FRAME_RATE_OPTIONS, actions.onFrameRate);
    this.#wireframe = new Segmented('Wireframe', WIREFRAME_OPTIONS, actions.onWireframe);
    this.#noPig.type = 'checkbox';
    this.#noPig.addEventListener('change', () => {
      actions.onNoPig(this.#noPig.checked);
    });
    this.element.append(
      createGroup('Scene', this.#scene.element, SETTING_HELP.scene),
      playback,
      createGroup('Section size', this.#sectionSize.element, SETTING_HELP.sectionSize),
      createCheckGroup(this.#noPig, 'No pig', SETTING_HELP.noPig),
      createGroup('Show notes', this.#notes.element, SETTING_HELP.notes),
      createGroup('Quality', this.#quality.element, SETTING_HELP.quality),
      createGroup('Frame rate', this.#frameRate.element, SETTING_HELP.frameRate, this.#fps),
      createGroup('Wireframe', this.#wireframe.element, SETTING_HELP.wireframe),
    );
  }

  show(view: SettingsView): void {
    this.#notes.show(view.notes, '');
    this.#scene.show(view.scene, '');
    this.#sectionSize.show(view.sectionSize, view.auto.sectionSize);
    this.#noPig.checked = view.noPig;
    this.#quality.show(view.quality, view.auto.quality);
    this.#frameRate.show(view.frameRate, 'Auto');
    this.#wireframe.show(view.wireframe, '');
  }

  showFrameRate(fps: number | null): void {
    setText(this.#fps, fps === null ? '' : `${Math.round(fps)} fps`);
  }
}
