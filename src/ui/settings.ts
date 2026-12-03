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
import type { SceneId } from '../scene/venue.ts';
import type { SectionSize } from '../score/types.ts';
import { createButton, createElement, setAttribute, setText } from './dom.ts';

/**
 * The picture of each scene for the setting "Scene" (design 2.8): a frame of the venue with no
 * stage and no players, 192 × 120 px, in `public/scenes/`.
 */
const SCENE_PICTURES: Readonly<Record<SceneId, string>> = {
  hall: 'scenes/hall.webp',
  'christmas-town': 'scenes/christmas-town.webp',
  'sunny-island': 'scenes/sunny-island.webp',
};

/** A segmented control: a group of toggle buttons, one of which is pressed (design 2.8). */
class Segmented<T extends string> {
  readonly element: HTMLElement;
  readonly #buttons: readonly (readonly [T, HTMLButtonElement])[];

  /**
   * Creates the control.
   *
   * @param label The `aria-label` of the group, for example "Quality".
   * @param options The buttons, in order.
   * @param onSelect The action of a click on a button.
   * @param pictures The path of a picture for each button below the base path of the site, or
   *   `null` for buttons with only a name. A picture loads when the control first shows.
   */
  constructor(
    label: string,
    options: readonly SettingOption<T>[],
    onSelect: (value: T) => void,
    pictures: Readonly<Record<T, string>> | null = null,
  ) {
    this.element = createElement('div', pictures ? 'segmented has-pictures' : 'segmented');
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

  /**
   * Marks the current value, and sets the label of the button "Auto".
   *
   * @param value The value of the pressed button.
   * @param autoLabel The label of the button "Auto", for example "Auto (High)".
   */
  show(value: T, autoLabel: string): void {
    for (const [option, button] of this.#buttons) {
      setAttribute(button, 'aria-pressed', String(option === value));
      if (option === 'auto') {
        setText(button, autoLabel);
      }
    }
  }
}

/**
 * The places of the controls of the bar in the "Playback" group of a phone (design 2.8). Each
 * place has a visible label, and the buttons show their names.
 */
export interface PlaybackSlots {
  /** The place of the speed menu, after the label "Speed". */
  readonly speed: HTMLElement;
  /** The place of the volume slider, after the label "Volume". */
  readonly volume: HTMLElement;
  /** The place of the full screen button. */
  readonly buttons: HTMLElement;
}

/** The actions of the controls of the settings. */
export interface SettingsActions {
  /** A click on a button of the setting "Show notes". */
  readonly onNotes: (notes: NotesSetting) => void;
  /** A click on a button of the setting "Scene". */
  readonly onScene: (scene: SceneId) => void;
  /** A click on a button of the setting "Section size". */
  readonly onSectionSize: (size: SectionSize) => void;
  /** A click on a button of the setting "Quality". */
  readonly onQuality: (quality: QualitySetting) => void;
  /** A click on a button of the setting "Frame rate". */
  readonly onFrameRate: (frameRate: FrameRateSetting) => void;
  /** A click on a button of the setting "Wireframe". */
  readonly onWireframe: (wireframe: WireframeSetting) => void;
}

/** The values that the settings show. */
export interface SettingsView {
  /** The setting "Show notes". */
  readonly notes: NotesSetting;
  /** The setting "Scene". */
  readonly scene: SceneId;
  /** The setting "Section size". */
  readonly sectionSize: SectionSize;
  /** The setting "Quality". */
  readonly quality: QualitySetting;
  /** The setting "Frame rate". */
  readonly frameRate: FrameRateSetting;
  /** The setting "Wireframe". */
  readonly wireframe: WireframeSetting;
  /** The labels of the buttons "Auto", from `autoLabels()`. */
  readonly auto: AutoLabels;
}

/**
 * Creates a place of the "Playback" group, with a visible label.
 *
 * @param label The label, or '' for none.
 * @returns The place.
 */
function createSlot(label: string): HTMLElement {
  const slot = createElement('div', 'playback-slot');
  if (label) {
    slot.append(createElement('span', 'setting-label', label));
  }
  return slot;
}

/**
 * Creates the group of one setting: the head line with the label and an optional value at the
 * right, the control, and the dim line that explains its values (design 2.8).
 *
 * @param label The label of the setting.
 * @param control The control.
 * @param help The dim line, or '' for none.
 * @param value The element of the value at the right of the label, or `null` for none.
 * @returns The group.
 */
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
  group.append(head, control);
  if (help) {
    group.append(createElement('p', 'setting-help', help));
  }
  return group;
}

/**
 * The settings of the tab "Settings" of the drawer (design 2.3, 2.8, 4.5, 11.6): "Scene", "Show
 * notes", "Quality", "Frame rate", and "Wireframe". "Scene" comes first. "Frame rate" shows the
 * rate of the drawn frames at the right of its label. On a phone, the "Playback" group below
 * "Scene" holds the speed menu, the volume slider, and the full screen button of the bar, each
 * with a visible label. The group of "Section size" stands in the tab "Seats", because it changes
 * the seats.
 */
export class Settings {
  readonly element: HTMLElement;
  /** The places of the "Playback" group, for `Bar.placePlayback()`. */
  readonly playback: PlaybackSlots;
  /** The group of the setting "Section size", for the tab "Seats" (design 2.8). */
  readonly sectionSizeGroup: HTMLElement;
  /** The segmented control of the setting "Show notes". */
  readonly #notes: Segmented<NotesSetting>;
  /** The segmented control of the setting "Scene". */
  readonly #scene: Segmented<SceneId>;
  /** The segmented control of the setting "Section size". */
  readonly #sectionSize: Segmented<SectionSize>;
  /** The segmented control of the setting "Quality". */
  readonly #quality: Segmented<QualitySetting>;
  /** The segmented control of the setting "Frame rate". */
  readonly #frameRate: Segmented<FrameRateSetting>;
  /** The segmented control of the setting "Wireframe". */
  readonly #wireframe: Segmented<WireframeSetting>;
  /** The counter of the drawn frames, at the right of the label "Frame rate". */
  readonly #fps = createElement('span', 'setting-value');

  /**
   * Creates the segmented controls.
   *
   * @param actions The actions of the controls.
   */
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
    this.sectionSizeGroup = createGroup(
      'Section size',
      this.#sectionSize.element,
      SETTING_HELP.sectionSize,
    );
    this.element.append(
      createGroup('Scene', this.#scene.element, SETTING_HELP.scene),
      playback,
      createGroup('Show notes', this.#notes.element, SETTING_HELP.notes),
      createGroup('Quality', this.#quality.element, SETTING_HELP.quality),
      createGroup('Frame rate', this.#frameRate.element, SETTING_HELP.frameRate, this.#fps),
      createGroup('Wireframe', this.#wireframe.element, SETTING_HELP.wireframe),
    );
  }

  /**
   * Marks the current values, and shows the value that each button "Auto" selects now.
   *
   * @param view The values.
   */
  show(view: SettingsView): void {
    this.#notes.show(view.notes, '');
    this.#scene.show(view.scene, '');
    this.#sectionSize.show(view.sectionSize, view.auto.sectionSize);
    this.#quality.show(view.quality, view.auto.quality);
    this.#frameRate.show(view.frameRate, 'Auto');
    this.#wireframe.show(view.wireframe, '');
  }

  /**
   * Shows the rate of the drawn frames at the right of the label "Frame rate".
   *
   * @param fps The rate, from `measuredFrameRate()`, or `null` for no measure.
   */
  showFrameRate(fps: number | null): void {
    setText(this.#fps, fps === null ? '' : `${Math.round(fps)} fps`);
  }
}
