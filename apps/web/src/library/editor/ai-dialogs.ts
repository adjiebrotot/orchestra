import { createButton, createElement, setAttribute, setText } from '../../ui/dom.ts';
import type { ModalDialog } from '../../ui/modal-dialog.ts';
import { AI_BAR_COUNTS, AI_LIMITS, AI_PROVIDERS } from '@pawchestra/core/contract/api.ts';
import type {
  AiBarCount,
  AiEvent,
  AiProvider,
  GenerateRequest,
} from '@pawchestra/core/contract/api.ts';
import { ApiFailure, deleteKey, listKeys, putKey } from '../client.ts';
import { libraryDialog, textButton } from '../dialogs.ts';
import { LIBRARY_TEXTS } from '../texts.ts';
import type { AiState, EditorContext } from './context.ts';
import { runAiRequest } from './stream.ts';
import {
  AI_ERROR_TEXTS,
  AI_IDEAS,
  EDITOR_TEXTS,
  KEY_PAGES,
  LENGTH_TEXTS,
  PROVIDER_NAMES,
  keyLineText,
  keyStateText,
  progressText,
} from './texts.ts';

const DEFAULT_BARS: AiBarCount = 16;

/** 8 to 500 printable ASCII characters with no space (design 11.8). */
const KEY_PATTERN = /^[\x21-\x7e]{8,500}$/u;

/** Returns the first stored key provider; the server uses the other key when this one is missing (design 11.8). */
export function userProvider(state: AiState): AiProvider | null {
  return state.keys[0]?.provider ?? null;
}

export interface KeyLine {
  readonly element: HTMLParagraphElement;
  readonly text: HTMLSpanElement;
  readonly link: HTMLButtonElement;
}

interface RunProgress {
  readonly element: HTMLElement;
  readonly bar: HTMLElement;
  readonly fill: HTMLElement;
  readonly text: HTMLElement;
}

export function createRunProgress(onStop: () => void, hint: string | null): RunProgress {
  const element = createElement('div', 'progress');
  element.setAttribute('role', 'status');
  element.hidden = true;
  const bar = createElement('div', 'progress-bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = createElement('span', '');
  bar.append(fill);
  const row = createElement('div', 'progress-row');
  const text = createElement('span', 'spacer');
  const stop = textButton('button-line', EDITOR_TEXTS.stop);
  stop.addEventListener('click', onStop);
  row.append(text, stop);
  element.append(bar, row);
  if (hint !== null) {
    element.append(createElement('p', 'hint', hint));
  }
  return { element, bar, fill, text };
}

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
  return { element, text, link };
}

export function showKeyLine(line: KeyLine, state: AiState): void {
  const provider = userProvider(state);
  setText(line.text, keyLineText(provider, state.config.ai.serverKey ? state.freeLeft : null));
  setText(line.link, provider ? EDITOR_TEXTS.keysHeading : EDITOR_TEXTS.ownKey);
}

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

/** The form "Make music with AI" on the page "Create" (design 2.3, 11.8). */
export class GenerateForm {
  readonly element: HTMLElement;
  readonly #context: EditorContext;
  readonly #prompt: HTMLTextAreaElement;
  readonly #ideas: HTMLButtonElement[] = [];
  readonly #lengths = new Map<AiBarCount, HTMLButtonElement>();
  readonly #lengthHelp: HTMLElement;
  readonly #modelField: HTMLElement;
  readonly #model: HTMLSelectElement;
  readonly #keyLine: KeyLine;
  readonly #actions: HTMLElement;
  readonly #progress: HTMLElement;
  readonly #progressBar: HTMLElement;
  readonly #progressFill: HTMLElement;
  readonly #progressText: HTMLElement;
  readonly #error: HTMLElement;
  #bars: AiBarCount = DEFAULT_BARS;
  #state: AiState | null = null;
  #run: AbortController | null = null;

  constructor(context: EditorContext) {
    this.#context = context;
    const promptField = createElement('div', 'field');
    const promptLabel = createElement('label', '', EDITOR_TEXTS.describe);
    promptLabel.htmlFor = 'ai-prompt';
    this.#prompt = createElement('textarea', 'text-area');
    this.#prompt.id = 'ai-prompt';
    this.#prompt.maxLength = AI_LIMITS.promptChars;
    this.#prompt.placeholder = EDITOR_TEXTS.example;
    this.#prompt.addEventListener('keydown', (event) => {
      // The page does not get the keys of the text field. Ctrl or Cmd with Enter sends it.
      event.stopPropagation();
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        this.#make().catch(reportError);
      }
    });
    this.#prompt.addEventListener('input', () => {
      this.#error.hidden = true;
    });
    const ideas = createElement('div', 'ideas');
    ideas.setAttribute('role', 'group');
    ideas.setAttribute('aria-label', EDITOR_TEXTS.ideas);
    ideas.append(createElement('span', 'ideas-label', EDITOR_TEXTS.ideas));
    for (const idea of AI_IDEAS) {
      const button = createButton('idea', '');
      button.textContent = idea.label;
      button.addEventListener('click', () => {
        this.#prompt.value = idea.prompt;
        this.#error.hidden = true;
        this.#prompt.focus();
      });
      this.#ideas.push(button);
      ideas.append(button);
    }
    promptField.append(promptLabel, this.#prompt, ideas);

    const lengthField = createElement('div', 'field');
    const lengthLabel = createElement('span', 'label', EDITOR_TEXTS.length);
    lengthLabel.id = 'ai-length';
    const lengths = createElement('div', 'segmented');
    lengths.setAttribute('role', 'group');
    lengths.setAttribute('aria-labelledby', lengthLabel.id);
    for (const bars of AI_BAR_COUNTS) {
      const button = createButton('', '');
      button.textContent = LENGTH_TEXTS[bars].label;
      button.addEventListener('click', () => {
        this.#showLength(bars);
      });
      this.#lengths.set(bars, button);
      lengths.append(button);
    }
    this.#lengthHelp = createElement('p', '');
    this.#lengthHelp.setAttribute('aria-live', 'polite');
    lengthField.append(lengthLabel, lengths, this.#lengthHelp);

    this.#modelField = createElement('div', 'field');
    const modelLabel = createElement('label', '', EDITOR_TEXTS.model);
    modelLabel.htmlFor = 'ai-model';
    this.#model = createElement('select', 'select');
    this.#model.id = 'ai-model';
    this.#modelField.append(modelLabel, this.#model);
    this.#modelField.hidden = true;

    this.#keyLine = createKeyLine(context);

    this.#actions = createElement('div', 'modal-actions');
    const make = textButton('button-primary', EDITOR_TEXTS.make);
    make.prepend(context.host.tools.icon('sparkle'));
    make.addEventListener('click', () => {
      this.#make().catch(reportError);
    });
    this.#actions.append(make);

    const progress = createRunProgress(() => {
      this.#run?.abort();
    }, EDITOR_TEXTS.takesTime);
    this.#progress = progress.element;
    this.#progressBar = progress.bar;
    this.#progressFill = progress.fill;
    this.#progressText = progress.text;

    this.#error = createElement('p', 'form-error');
    this.#error.setAttribute('role', 'alert');
    this.#error.hidden = true;

    // The key line and "Make music" stand in one row at the end of the form, so that the main
    // button stands beside the fact that it depends on: the requests that remain.
    const foot = createElement('div', 'ai-foot');
    foot.append(this.#keyLine.element, this.#actions);
    const heading = createElement('h2', 'ai-heading');
    heading.id = 'ai-heading';
    heading.append(context.host.tools.icon('sparkle'), EDITOR_TEXTS.aiHeading);
    this.element = createElement('section', 'ai-form');
    this.element.setAttribute('aria-labelledby', heading.id);
    this.element.append(
      heading,
      promptField,
      lengthField,
      this.#modelField,
      this.#error,
      foot,
      this.#progress,
    );
    this.#showLength(DEFAULT_BARS);
  }

  show(focus: boolean): void {
    this.#error.hidden = true;
    if (focus) {
      this.#prompt.focus();
    }
    this.#context
      .aiState()
      .then((state) => {
        this.#showState(state);
      })
      .catch((error: Error) => {
        this.#showError(refusalText(error));
      });
  }

  #showLength(bars: AiBarCount): void {
    this.#bars = bars;
    for (const [count, button] of this.#lengths) {
      setAttribute(button, 'aria-pressed', String(count === bars));
    }
    setText(this.#lengthHelp, LENGTH_TEXTS[bars].help);
  }

  #showState(state: AiState): void {
    this.#state = state;
    showKeyLine(this.#keyLine, state);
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

  #showError(text: string): void {
    setText(this.#error, text);
    this.#error.hidden = false;
  }

  #showRunning(running: boolean): void {
    this.#prompt.disabled = running;
    this.#model.disabled = running;
    for (const button of [...this.#ideas, ...this.#lengths.values()]) {
      button.disabled = running;
    }
    this.#actions.hidden = running;
    this.#progress.hidden = !running;
  }

  #showProgress(event: Extract<AiEvent, { type: 'status' }>): void {
    setText(this.#progressText, progressText(event, AI_LIMITS.calls));
    const known = event.phase !== 'repair';
    const share = event.phase === 'check' ? 1 : Math.min(1, event.bars / this.#bars);
    this.#progressBar.classList.toggle('known', known);
    this.#progressFill.style.width = known ? `${Math.round(share * 100)}%` : '';
  }

  async #make(): Promise<void> {
    if (this.#run) {
      return;
    }
    const prompt = this.#prompt.value.trim();
    if (!prompt) {
      this.#showError(EDITOR_TEXTS.describeFirst);
      this.#prompt.focus();
      return;
    }
    const run = new AbortController();
    this.#run = run;
    const state = this.#state ?? (await this.#context.aiState().catch(() => null));
    const provider = state ? userProvider(state) : null;
    const body: GenerateRequest = { prompt, bars: this.#bars };
    if (provider) {
      body.provider = provider;
      body.model = this.#model.value;
    }

    this.#error.hidden = true;
    this.#showRunning(true);
    this.#showProgress({ type: 'status', phase: 'write', call: 1, bars: 0, problems: 0 });
    let last: AiEvent | null = null;
    try {
      last = await runAiRequest('/ai/generate', body, run.signal, (event) => {
        if (event.type === 'status') {
          this.#showProgress(event);
        }
      });
    } catch (error) {
      if (!run.signal.aborted && error instanceof Error) {
        this.#showError(refusalText(error));
      }
    }
    this.#run = null;
    this.#showRunning(false);
    if (run.signal.aborted) {
      this.#prompt.focus();
      return;
    }

    if (last?.type === 'done' && last.piece) {
      this.#prompt.value = '';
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

interface KeyRow {
  readonly state: HTMLElement;
  readonly input: HTMLInputElement;
  readonly remove: HTMLButtonElement;
}

/** The dialog "AI keys" (design 11.8). */
export class KeysDialog {
  readonly #context: EditorContext;
  readonly #dialog: ModalDialog;
  readonly #rows: ReadonlyMap<AiProvider, KeyRow>;
  readonly #status: HTMLElement;

  constructor(context: EditorContext) {
    this.#context = context;
    const rows = new Map<AiProvider, KeyRow>();
    const parts: HTMLElement[] = [
      createElement('p', '', EDITOR_TEXTS.keysIntro),
      createElement('p', '', EDITOR_TEXTS.keysHelp),
    ];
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

  show(opener: HTMLElement): void {
    setText(this.#status, '');
    this.#dialog.show(opener);
    this.#load().catch(reportError);
  }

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
