import { MIDI_FILE_TYPES } from '../app/file-rules.ts';
import { createButton, createElement } from './dom.ts';
import { createIcon } from './icons.ts';

const SOURCE_HINT = 'From this device, or drop it on the page';

const TOUCH_SOURCE_HINT = 'From this device';

const SOURCE_HINT_ID = 'file-source';

/** The file button below the demo list (design 2.1, 2.8). */
export class FilePicker {
  readonly element: HTMLElement;
  readonly #input: HTMLInputElement;

  /** Opens the file dialog of the browser. */
  open(): void {
    this.#input.click();
  }

  constructor(onFile: (file: File) => void) {
    this.element = createElement('div', 'file-picker');
    const input = createElement('input');
    input.type = 'file';
    input.accept = MIDI_FILE_TYPES;
    input.hidden = true;
    this.#input = input;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      // A second selection of the same file gives a new change event.
      input.value = '';
      if (file) {
        onFile(file);
      }
    });
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const hint = createElement('small', '', touch ? TOUCH_SOURCE_HINT : SOURCE_HINT);
    hint.id = SOURCE_HINT_ID;
    const text = createElement('span', 'file-text');
    text.append(createElement('span', '', 'Open a MIDI file'), hint);
    const button = createButton('file-button', 'Open a MIDI file');
    button.append(createIcon('folder', 'file-icon'), text, createIcon('chevron', 'chevron'));
    button.setAttribute('aria-describedby', SOURCE_HINT_ID);
    button.addEventListener('click', () => {
      input.click();
    });
    this.element.append(button, input);
  }
}
