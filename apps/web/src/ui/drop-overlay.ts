import { DROP_TEXT, dragHasFiles } from '../app/file-rules.ts';
import { createElement } from './dom.ts';

/** The drop overlay for dragged MIDI files (design 2.8). */
export class DropOverlay {
  readonly element: HTMLElement;
  /**
   * A drag over a child element gives a `dragleave` of its parent, so the overlay hides only when
   * the count of open `dragenter` events is 0.
   */
  #depth = 0;

  constructor(target: Window, onDrop: (file: File) => void) {
    this.element = createElement('div', 'drop', DROP_TEXT);
    this.element.hidden = true;
    target.addEventListener('dragenter', (event) => {
      if (!carriesFiles(event)) {
        return;
      }
      event.preventDefault();
      this.#depth++;
      this.element.hidden = false;
    });
    target.addEventListener('dragover', (event) => {
      if (!carriesFiles(event)) {
        return;
      }
      // Without this call, the browser opens the file in place of the page.
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
    });
    target.addEventListener('dragleave', (event) => {
      if (!carriesFiles(event)) {
        return;
      }
      this.#depth = Math.max(0, this.#depth - 1);
      this.element.hidden = this.#depth === 0;
    });
    target.addEventListener('drop', (event) => {
      if (!carriesFiles(event)) {
        return;
      }
      event.preventDefault();
      this.#depth = 0;
      this.element.hidden = true;
      const file = event.dataTransfer?.files[0];
      if (file) {
        onDrop(file);
      }
    });
  }
}

function carriesFiles(event: DragEvent): boolean {
  return dragHasFiles([...(event.dataTransfer?.types ?? [])]);
}
