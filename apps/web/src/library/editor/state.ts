import type { ScoreBar } from '@pawchestra/core/notation/types.ts';

/** `textDelayMs` is in milliseconds (design 11.7). */
export const EDITOR = { undoSteps: 100, textDelayMs: 400 } as const;

interface DraftStep {
  readonly text: string;
  readonly select: number | null;
  readonly instruction: string | null;
}

/** The draft and undo stack of the score editor (design 11.7). */
export class EditorState {
  #steps: DraftStep[];
  #index = 0;
  /** The index of the saved step, or -1 when no step holds it. */
  #saved = 0;
  #savedText: string;

  constructor(text: string) {
    this.#steps = [{ text, select: null, instruction: null }];
    this.#savedText = text;
  }

  get text(): string {
    return this.#current.text;
  }

  get select(): number | null {
    return this.#current.select;
  }

  get canUndo(): boolean {
    return this.#index > 0;
  }

  get canRedo(): boolean {
    return this.#index < this.#steps.length - 1;
  }

  /**
   * Compares the texts, because a new step after an undo can take the index of the saved step.
   */
  get changed(): boolean {
    return this.text !== this.#savedText;
  }

  /**
   * The instruction of the last AI change since the save, or `null` when only changes by hand
   * came after it.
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

  get #current(): DraftStep {
    return this.#steps[this.#index] ?? { text: '', select: null, instruction: null };
  }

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

  selectAt(select: number | null): void {
    this.#steps[this.#index] = { ...this.#current, select };
  }

  undo(): void {
    if (this.canUndo) {
      this.#index--;
    }
  }

  redo(): void {
    if (this.canRedo) {
      this.#index++;
    }
  }

  markSaved(): void {
    this.#saved = this.#index;
    this.#savedText = this.text;
  }
}

/** Gives the start of `bar` (from 0) in song seconds (design 11.7). */
export function barStartSec(bars: readonly ScoreBar[], bar: number): number {
  let seconds = 0;
  for (const item of bars.slice(0, bar)) {
    seconds += (item.length * 4 * 60) / item.tempo;
  }
  return seconds;
}
