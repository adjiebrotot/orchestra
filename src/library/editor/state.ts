import type { ScoreBar } from '@pawchestra/core/notation/types.ts';

/**
 * The values of the score editor (design 11.7): the largest number of undo steps, and the time
 * after the last key in the tab "Text" before the change acts, in milliseconds.
 */
export const EDITOR = { undoSteps: 100, textDelayMs: 400 } as const;

/** One state of the draft. */
interface DraftStep {
  readonly text: string;
  /** The place of the selected element in the text, or `null` for none. */
  readonly select: number | null;
  /** The instruction of an AI change that made this step, or `null` for a change by hand. */
  readonly instruction: string | null;
}

/**
 * The draft of the score editor (design 11.7): the score text, the selected element, and the undo
 * steps. Each change gives a new text, and undo and redo move between the texts.
 */
export class EditorState {
  /** The steps, the oldest first. */
  #steps: DraftStep[];
  /** The index of the current step. */
  #index = 0;
  /** The index of the step that holds the saved text, or -1 when no step holds it. */
  #saved = 0;
  /** The saved text. The draft is changed when its text differs from this text. */
  #savedText: string;

  /**
   * Creates the draft of a saved text.
   *
   * @param text The score text of the head.
   */
  constructor(text: string) {
    this.#steps = [{ text, select: null, instruction: null }];
    this.#savedText = text;
  }

  /** The score text of the draft. */
  get text(): string {
    return this.#current.text;
  }

  /** The place of the selected element, or `null` for none. */
  get select(): number | null {
    return this.#current.select;
  }

  /** True if a step comes before the current step. */
  get canUndo(): boolean {
    return this.#index > 0;
  }

  /** True if a step comes after the current step. */
  get canRedo(): boolean {
    return this.#index < this.#steps.length - 1;
  }

  /**
   * True if the draft differs from the saved text. The check compares the texts, because a new
   * step after an undo can take the index of the saved step.
   */
  get changed(): boolean {
    return this.text !== this.#savedText;
  }

  /**
   * The instruction of the last AI change since the save, or `null` when only changes by hand
   * came after it. A save then has the origin `ai-edit` with the instruction as its note.
   */
  get instruction(): string | null {
    if (this.#index <= this.#saved) {
      return null;
    }
    for (let i = this.#index; i > this.#saved; i--) {
      const instruction = this.#steps[i]?.instruction ?? null;
      if (instruction !== null) {
        return instruction;
      }
    }
    return null;
  }

  /** The current step. */
  get #current(): DraftStep {
    return this.#steps[this.#index] ?? { text: '', select: null, instruction: null };
  }

  /**
   * Adds a new text as one undo step. The steps after the current step go, and the oldest step
   * goes above `EDITOR.undoSteps`. When the saved step goes, no step holds the saved text.
   *
   * @param text The new text.
   * @param select The place of the selected element, or `null`.
   * @param instruction The instruction of an AI change, or `null` for a change by hand.
   */
  push(text: string, select: number | null, instruction: string | null = null): void {
    if (text === this.text) {
      this.selectAt(select);
      return;
    }
    this.#steps = this.#steps.slice(0, this.#index + 1);
    if (this.#saved > this.#index) {
      this.#saved = -1;
    }
    this.#steps.push({ text, select, instruction });
    this.#index++;
    if (this.#steps.length > EDITOR.undoSteps) {
      this.#steps.shift();
      this.#index--;
      this.#saved = Math.max(-1, this.#saved - 1);
    }
  }

  /**
   * Selects an element of the current text.
   *
   * @param select The place of the element, or `null` for none.
   */
  selectAt(select: number | null): void {
    this.#steps[this.#index] = { ...this.#current, select };
  }

  /** Goes back one step. */
  undo(): void {
    if (this.canUndo) {
      this.#index--;
    }
  }

  /** Goes forward one step. */
  redo(): void {
    if (this.canRedo) {
      this.#index++;
    }
  }

  /** Marks the current text as saved. */
  markSaved(): void {
    this.#saved = this.#index;
    this.#savedText = this.text;
  }
}

/**
 * Gives the song time of the start of a bar from the meters and the tempos of the bars (design
 * 11.7): the music of a draft starts at the first bar of the page.
 *
 * @param bars The bars of the score text.
 * @param bar The bar, from 0.
 * @returns The song time, in seconds.
 */
export function barStartSec(bars: readonly ScoreBar[], bar: number): number {
  let seconds = 0;
  for (const item of bars.slice(0, bar)) {
    seconds += (item.length * 4 * 60) / item.tempo;
  }
  return seconds;
}
