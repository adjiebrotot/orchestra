import type { AgentTools } from '../app/agent-controls.ts';
import { createElement, setText } from '../ui/dom.ts';
import { AGENT_LIMITS } from './limits.ts';
import './agent.css';

/** The texts of the agent chip, of the first screen, and of the dialogs (design 12.5). */
export const AGENT_TEXTS = {
  read: 'An agent reads this page.',
  control: 'An agent controls the player.',
  stop: 'Stop the agent',
  stopped: 'The agent tools are off. Load the page again to turn them on.',
  waiting: 'An agent asks to play this music. Push the play button.',
  save: 'Save',
  cancel: 'Cancel',
  shareLine: 'An agent asks to make this music public.',
} as const;

/**
 * Gives the chip text of a piece that an agent started.
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function startedText(title: string): string {
  return `An agent started "${title}".`;
}

/**
 * Gives the chip text of a download of an agent.
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function downloadedText(title: string): string {
  return `An agent saved "${title}" to your downloads.`;
}

/**
 * Gives the chip text of a save of an agent into the library.
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function savedText(title: string): string {
  return `An agent saved "${title}" to your library.`;
}

/**
 * Gives the chip text of a visibility change of an agent.
 *
 * @param title The title of the piece.
 * @param visibility `private` or `public`.
 * @returns The text.
 */
export function visibilityText(title: string, visibility: string): string {
  return `An agent made "${title}" ${visibility}.`;
}

/**
 * Gives the question of the save dialog of a file of the user (design 12.5).
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function saveQuestion(title: string): string {
  return `An agent asks to save "${title}" to your library. The file goes to the server.`;
}

/** The content of a dialog that asks the user (design 12.5). */
export interface Question {
  /** The class of the dialog, which also starts the id of its heading. */
  readonly className: string;
  readonly heading: string;
  /** The lines of the text. */
  readonly lines: readonly string[];
  /** The label of a checkbox that the user must set, or `null` for none. */
  readonly check: string | null;
  /** The label of the button that agrees. */
  readonly yes: string;
}

/**
 * The agent chip: a pill at the top center of the window with the text of the last act and the
 * button "Stop the agent" (design 12.5). It is a polite live region. It also shows the line of a
 * play that waits for a click on the first screen, and the dialogs that ask the user.
 */
export class AgentIndicator {
  readonly #chip: HTMLElement;
  readonly #text: HTMLElement;
  readonly #stop: HTMLButtonElement;
  readonly #waiting: HTMLElement;
  readonly #tools: AgentTools;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Creates the hidden chip, and the hidden line of the first screen.
   *
   * @param tools The functions of the first download.
   * @param firstScreen The first screen of the page.
   * @param onStop Removes the tools: the action of "Stop the agent".
   */
  constructor(tools: AgentTools, firstScreen: HTMLElement, onStop: () => void) {
    this.#tools = tools;
    this.#chip = createElement('div', 'agent-chip');
    this.#chip.hidden = true;
    this.#text = createElement('span', 'agent-chip-text');
    this.#text.setAttribute('role', 'status');
    this.#text.setAttribute('aria-live', 'polite');
    this.#stop = createElement('button', 'agent-stop', AGENT_TEXTS.stop);
    this.#stop.type = 'button';
    this.#stop.addEventListener('click', () => {
      onStop();
      this.#stop.hidden = true;
      this.show(AGENT_TEXTS.stopped);
    });
    this.#chip.append(this.#text, this.#stop);
    document.body.append(this.#chip);

    this.#waiting = createElement('p', 'agent-waiting', AGENT_TEXTS.waiting);
    this.#waiting.hidden = true;
    // The line stands right below the play button, above the status and the intro.
    const button = firstScreen.firstElementChild;
    if (button) {
      button.after(this.#waiting);
    } else {
      firstScreen.append(this.#waiting);
    }
  }

  /**
   * Shows the chip with a text for `AGENT_LIMITS.chipSeconds`.
   *
   * @param text The text of the act.
   */
  show(text: string): void {
    setText(this.#text, text);
    this.#chip.hidden = false;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#chip.hidden = true;
    }, AGENT_LIMITS.chipSeconds * 1000);
  }

  /**
   * Shows or hides the line of a play that waits for a click on the play button (design 12.5).
   *
   * @param shown True to show it.
   */
  showWaiting(shown: boolean): void {
    this.#waiting.hidden = !shown;
  }

  /**
   * Asks the user in a modal dialog (design 12.5). No answer in `AGENT_LIMITS.confirmSeconds`, a
   * close, and "Cancel" give false.
   *
   * @param question The content of the dialog.
   * @returns True if the user agreed.
   */
  ask(question: Question): Promise<boolean> {
    const lines = question.lines.map((line) => createElement('p', '', line));
    const yes = createElement('button', 'agent-button agent-yes', question.yes);
    yes.type = 'button';
    const cancel = createElement('button', 'agent-button', AGENT_TEXTS.cancel);
    cancel.type = 'button';
    const content: Element[] = [...lines];
    if (question.check !== null) {
      const label = createElement('label', 'agent-check');
      const box = createElement('input');
      box.type = 'checkbox';
      label.append(box, ` ${question.check}`);
      yes.disabled = true;
      box.addEventListener('change', () => {
        yes.disabled = !box.checked;
      });
      content.push(label);
    }
    const actions = createElement('div', 'agent-actions');
    actions.append(cancel, yes);
    content.push(actions);
    const dialog = this.#tools.dialog(question.className, question.heading, ...content);
    dialog.element.classList.add('agent-dialog');
    document.body.append(dialog.element);

    return new Promise((resolve) => {
      let agreed = false;
      const timer = setTimeout(() => {
        dialog.close();
      }, AGENT_LIMITS.confirmSeconds * 1000);
      dialog.element.addEventListener('close', () => {
        clearTimeout(timer);
        dialog.element.remove();
        resolve(agreed);
      });
      yes.addEventListener('click', () => {
        agreed = true;
        dialog.close();
      });
      cancel.addEventListener('click', () => {
        dialog.close();
      });
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.show(opener ?? document.body);
    });
  }

  /** Removes the line of the first screen. The chip stays for its last text. */
  remove(): void {
    this.#waiting.remove();
  }
}
