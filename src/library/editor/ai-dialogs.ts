import { createButton, createElement, setText } from '../../ui/dom.ts';
import type { ModalDialog } from '../../ui/modal-dialog.ts';
import { AI_BAR_COUNTS, AI_LIMITS, AI_PROVIDERS } from '../api.ts';
import type { AiBarCount, AiEvent, AiProvider, GenerateRequest } from '../api.ts';
import { ApiFailure, deleteKey, listKeys, putKey } from '../client.ts';
import { libraryDialog, textButton } from '../dialogs.ts';
import { LIBRARY_TEXTS } from '../texts.ts';
import type { AiState, EditorContext } from './context.ts';
import { runAiRequest } from './stream.ts';
import {
  AI_ERROR_TEXTS,
  EDITOR_TEXTS,
  KEY_PAGES,
  PROVIDER_NAMES,
  keyLineText,
  keyStateText,
  progressText,
} from './texts.ts';

/** The bar count of a new piece before a choice (design 11.8). */
const DEFAULT_BARS: AiBarCount = 16;

/** The characters of a key: 8 to 500 printable ASCII characters with no space (design 11.8). */
const KEY_PATTERN = /^[\x21-\x7e]{8,500}$/u;

/**
 * Gives the service of the key of the user that a request uses: the first stored key (design
 * 11.8). The server uses the other key of the user when this one is missing.
 *
 * @param state The AI facts.
 * @returns The service, or `null` with no key of the user.
 */
export function userProvider(state: AiState): AiProvider | null {
  return state.keys[0]?.provider ?? null;
}

/**
 * Gives the key line of the AI screens (design 11.8).
 *
 * @param state The AI facts.
 * @returns The text.
 */
export function keyLine(state: AiState): string {
  const provider = userProvider(state);
  return keyLineText(provider, state.config.ai.serverKey ? state.freeLeft : null);
}

/** The key line of the AI screens, and its part that holds the text. */
export interface KeyLine {
  readonly element: HTMLParagraphElement;
  readonly text: HTMLSpanElement;
}

/**
 * Creates the key line with the link "AI keys" (design 11.8).
 *
 * @param context The parts of the library panel.
 * @returns The line and its text part.
 */
export function createKeyLine(context: EditorContext): KeyLine {
  const element = createElement('p', 'hint key-line');
  const text = createElement('span', '');
  const link = createButton('link-button', '');
  link.textContent = EDITOR_TEXTS.keysHeading;
  link.setAttribute('aria-haspopup', 'dialog');
  link.addEventListener('click', () => {
    context.openKeys(link);
  });
  element.append(text, ' ', link);
  return { element, text };
}

/**
 * Gives the text of a request that the server refused before its stream (design 11.8).
 *
 * @param error The error.
 * @returns The text.
 */
export function refusalText(error: Error): string {
  if (!(error instanceof ApiFailure)) {
    return LIBRARY_TEXTS.serverFailed;
  }
  switch (error.code) {
    case 'limit':
      return LIBRARY_TEXTS.full;
    case 'rate':
      return AI_ERROR_TEXTS.rate;
    case 'signed-out':
      return LIBRARY_TEXTS.sessionEnded;
    case 'network':
      return AI_ERROR_TEXTS.service;
    default:
      return LIBRARY_TEXTS.serverFailed;
  }
}

/**
 * The dialog "Make music with AI" (design 11.8): the description, the length, the model with a
 * key of the user, the key line, and "Make music". During the run, the progress line and "Stop"
 * take the place of the button. At the end, the dialog closes, and the new piece plays.
 */
export class GenerateDialog {
  readonly #context: EditorContext;
  readonly #dialog: ModalDialog;
  readonly #prompt: HTMLTextAreaElement;
  readonly #bars: HTMLSelectElement;
  readonly #modelField: HTMLElement;
  readonly #model: HTMLSelectElement;
  readonly #keyText: HTMLSpanElement;
  readonly #actions: HTMLElement;
  readonly #progress: HTMLElement;
  readonly #progressText: HTMLElement;
  readonly #error: HTMLElement;
  /** The AI facts of the last show. */
  #state: AiState | null = null;
  /** The control of the running request, or `null`. */
  #run: AbortController | null = null;

  /**
   * Creates the closed dialog.
   *
   * @param context The parts of the library panel.
   */
  constructor(context: EditorContext) {
    this.#context = context;
    const promptField = createElement('div', 'field');
    const promptLabel = createElement('label', '', EDITOR_TEXTS.describe);
    promptLabel.htmlFor = 'ai-prompt';
    this.#prompt = createElement('textarea', 'text-area');
    this.#prompt.id = 'ai-prompt';
    this.#prompt.maxLength = AI_LIMITS.promptChars;
    this.#prompt.placeholder = EDITOR_TEXTS.example;
    promptField.append(promptLabel, this.#prompt);

    const row = createElement('div', 'input-row');
    const barsField = createElement('div', 'field');
    const barsLabel = createElement('label', '', EDITOR_TEXTS.length);
    barsLabel.htmlFor = 'ai-length';
    this.#bars = createElement('select', 'select');
    this.#bars.id = 'ai-length';
    for (const bars of AI_BAR_COUNTS) {
      const option = createElement('option', '', `${bars} bars`);
      option.value = String(bars);
      option.selected = bars === DEFAULT_BARS;
      this.#bars.append(option);
    }
    barsField.append(barsLabel, this.#bars);
    this.#modelField = createElement('div', 'field grow');
    const modelLabel = createElement('label', '', EDITOR_TEXTS.model);
    modelLabel.htmlFor = 'ai-model';
    this.#model = createElement('select', 'select');
    this.#model.id = 'ai-model';
    this.#modelField.append(modelLabel, this.#model);
    row.append(barsField, this.#modelField);

    const keyLineParts = createKeyLine(context);
    this.#keyText = keyLineParts.text;

    this.#actions = createElement('div', 'modal-actions');
    const make = textButton('button-primary', EDITOR_TEXTS.make);
    make.addEventListener('click', () => {
      this.#make().catch(reportError);
    });
    this.#actions.append(make);

    this.#progress = createElement('div', 'progress');
    this.#progress.setAttribute('role', 'status');
    this.#progress.hidden = true;
    const bar = createElement('div', 'progress-bar');
    bar.setAttribute('aria-hidden', 'true');
    bar.append(createElement('span', ''));
    const progressRow = createElement('div', 'progress-row');
    this.#progressText = createElement('span', 'spacer');
    const stop = textButton('button-line', EDITOR_TEXTS.stop);
    stop.addEventListener('click', () => {
      this.#run?.abort();
    });
    progressRow.append(this.#progressText, stop);
    this.#progress.append(bar, progressRow);

    this.#error = createElement('p', 'form-error');
    this.#error.setAttribute('role', 'alert');
    this.#error.hidden = true;

    this.#dialog = libraryDialog(
      context.host.tools,
      'ai-dialog',
      EDITOR_TEXTS.aiHeading,
      promptField,
      row,
      keyLineParts.element,
      this.#actions,
      this.#progress,
      this.#error,
    );
    this.#dialog.element.classList.add('wide');
    // A close during a run stops the request.
    this.#dialog.element.addEventListener('close', () => {
      this.#run?.abort();
    });
    document.body.append(this.#dialog.element);
  }

  /**
   * Opens the dialog, and reads the AI facts for the key line and the models.
   *
   * @param opener The control that opens it.
   */
  show(opener: HTMLElement): void {
    this.#error.hidden = true;
    this.#dialog.show(opener);
    this.#prompt.focus();
    this.#context
      .aiState()
      .then((state) => {
        this.#showState(state);
      })
      .catch((error: Error) => {
        this.#showError(refusalText(error));
      });
  }

  /**
   * Shows the key line, and the model choice with a key of the user.
   *
   * @param state The AI facts.
   */
  #showState(state: AiState): void {
    this.#state = state;
    setText(this.#keyText, keyLine(state));
    const userKey = userProvider(state) !== null;
    this.#modelField.hidden = !userKey;
    if (userKey && this.#model.options.length === 0) {
      for (const model of state.config.ai.models) {
        const option = createElement('option', '', model.label);
        option.value = model.id;
        option.selected = model.id === state.config.ai.defaultModel;
        this.#model.append(option);
      }
    }
  }

  /**
   * Shows a failure in the dialog.
   *
   * @param text The text.
   */
  #showError(text: string): void {
    setText(this.#error, text);
    this.#error.hidden = false;
  }

  /** Sends the request, shows its progress, and plays the new piece (design 11.8). */
  async #make(): Promise<void> {
    const prompt = this.#prompt.value.trim();
    if (!prompt || this.#run) {
      this.#prompt.focus();
      return;
    }
    const state = this.#state ?? (await this.#context.aiState().catch(() => null));
    const provider = state ? userProvider(state) : null;
    const bars = AI_BAR_COUNTS.find((count) => String(count) === this.#bars.value) ?? DEFAULT_BARS;
    const body: GenerateRequest = { prompt, bars };
    if (provider) {
      body.provider = provider;
      body.model = this.#model.value;
    }

    const run = new AbortController();
    this.#run = run;
    this.#error.hidden = true;
    this.#actions.hidden = true;
    this.#progress.hidden = false;
    setText(
      this.#progressText,
      progressText(
        { type: 'status', phase: 'write', call: 1, bars: 0, problems: 0 },
        AI_LIMITS.calls,
      ),
    );
    let last: AiEvent | null = null;
    try {
      last = await runAiRequest('/ai/generate', body, run.signal, (event) => {
        if (event.type === 'status') {
          setText(this.#progressText, progressText(event, AI_LIMITS.calls));
        }
      });
    } catch (error) {
      if (!run.signal.aborted && error instanceof Error) {
        this.#showError(refusalText(error));
      }
    }
    this.#run = null;
    this.#actions.hidden = false;
    this.#progress.hidden = true;
    if (run.signal.aborted) {
      return;
    }

    if (last?.type === 'done' && last.piece) {
      this.#prompt.value = '';
      this.#dialog.close();
      this.#context.onNewPiece(last.piece);
    } else if (last?.type === 'error') {
      this.#showError(AI_ERROR_TEXTS[last.code]);
    } else if (this.#error.hidden) {
      this.#showError(AI_ERROR_TEXTS.service);
    }
    // The free count changed.
    this.#context
      .aiState()
      .then((next) => {
        this.#showState(next);
      })
      .catch(() => undefined);
  }
}

/** The controls of one service in the dialog "AI keys". */
interface KeyRow {
  readonly state: HTMLElement;
  readonly input: HTMLInputElement;
  readonly remove: HTMLButtonElement;
}

/**
 * The dialog "AI keys" (design 11.8): one row for each service with the state of its key, a
 * password field, "Save", "Remove", and the link "Get a key". The page never gets a stored key
 * back: it shows only the last four characters.
 */
export class KeysDialog {
  readonly #context: EditorContext;
  readonly #dialog: ModalDialog;
  readonly #rows: ReadonlyMap<AiProvider, KeyRow>;
  readonly #status: HTMLElement;

  /**
   * Creates the closed dialog.
   *
   * @param context The parts of the library panel.
   */
  constructor(context: EditorContext) {
    this.#context = context;
    const rows = new Map<AiProvider, KeyRow>();
    const parts: HTMLElement[] = [createElement('p', '', EDITOR_TEXTS.keysHelp)];
    for (const provider of AI_PROVIDERS) {
      const name = PROVIDER_NAMES[provider];
      const box = createElement('div', 'key-row');
      const head = createElement('div', 'key-head');
      const state = createElement('span', 'key-state', EDITOR_TEXTS.noKey);
      head.append(createElement('span', '', name), state);
      const inputRow = createElement('div', 'input-row');
      const input = createElement('input', 'text-input');
      input.type = 'password';
      input.autocomplete = 'off';
      input.maxLength = 500;
      input.placeholder = EDITOR_TEXTS.key;
      input.setAttribute('aria-label', `Key of ${name}`);
      const save = textButton('button-line', EDITOR_TEXTS.save);
      const remove = textButton('button-line', EDITOR_TEXTS.remove);
      remove.hidden = true;
      save.addEventListener('click', () => {
        this.#save(provider).catch(reportError);
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          this.#save(provider).catch(reportError);
        }
      });
      remove.addEventListener('click', () => {
        this.#remove(provider).catch(reportError);
      });
      inputRow.append(input, save, remove);
      const link = createElement('a', '', EDITOR_TEXTS.getKey);
      link.href = KEY_PAGES[provider];
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      box.append(head, inputRow, link);
      parts.push(box);
      rows.set(provider, { state, input, remove });
    }
    this.#status = createElement('p', 'status-text');
    this.#status.setAttribute('role', 'status');
    parts.push(this.#status);
    this.#rows = rows;
    this.#dialog = libraryDialog(
      context.host.tools,
      'keys-dialog',
      EDITOR_TEXTS.keysHeading,
      ...parts,
    );
    this.#dialog.element.classList.add('wide');
    document.body.append(this.#dialog.element);
  }

  /**
   * Opens the dialog, and reads the stored keys.
   *
   * @param opener The control that opens it.
   */
  show(opener: HTMLElement): void {
    setText(this.#status, '');
    this.#dialog.show(opener);
    this.#load().catch(reportError);
  }

  /** Reads the stored keys and shows the state of each service. */
  async #load(): Promise<void> {
    try {
      const keys = await listKeys();
      for (const [provider, row] of this.#rows) {
        const last4 = keys.find((key) => key.provider === provider)?.last4 ?? null;
        setText(row.state, keyStateText(last4));
        row.remove.hidden = last4 === null;
        row.input.placeholder = last4 === null ? EDITOR_TEXTS.key : EDITOR_TEXTS.newKey;
      }
    } catch (error) {
      this.#fail(error instanceof Error ? error : new ApiFailure('server'));
    }
  }

  /**
   * Stores the key of the field of a service.
   *
   * @param provider The service.
   */
  async #save(provider: AiProvider): Promise<void> {
    const row = this.#rows.get(provider);
    const key = row?.input.value.trim() ?? '';
    if (!row || !key) {
      row?.input.focus();
      return;
    }
    if (!KEY_PATTERN.test(key)) {
      setText(this.#status, EDITOR_TEXTS.badKey);
      return;
    }
    try {
      const saved = await putKey(provider, key);
      row.input.value = '';
      setText(this.#status, `${PROVIDER_NAMES[provider]}: ${keyStateText(saved.last4)}`);
    } catch (error) {
      this.#fail(error instanceof Error ? error : new ApiFailure('server'));
      return;
    }
    await this.#load();
  }

  /**
   * Removes the key of a service.
   *
   * @param provider The service.
   */
  async #remove(provider: AiProvider): Promise<void> {
    try {
      await deleteKey(provider);
      setText(this.#status, `${PROVIDER_NAMES[provider]}: ${EDITOR_TEXTS.noKey}`);
    } catch (error) {
      this.#fail(error instanceof Error ? error : new ApiFailure('server'));
      return;
    }
    await this.#load();
  }

  /**
   * Shows the text of a failed request.
   *
   * @param error The error.
   */
  #fail(error: Error): void {
    if (error instanceof ApiFailure && error.code === 'signed-out') {
      this.#dialog.close();
      this.#context.onFailure(error, LIBRARY_TEXTS.serverFailed);
      return;
    }
    setText(
      this.#status,
      error instanceof ApiFailure && error.code === 'invalid'
        ? EDITOR_TEXTS.badKey
        : LIBRARY_TEXTS.serverFailed,
    );
  }
}
