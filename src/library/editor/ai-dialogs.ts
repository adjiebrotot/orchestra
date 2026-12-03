import { createButton, createElement, setAttribute, setText } from '../../ui/dom.ts';
import type { ModalDialog } from '../../ui/modal-dialog.ts';
import { AI_BAR_COUNTS, AI_LIMITS, AI_PROVIDERS, LIMITS } from '../api.ts';
import type {
  AiBarCount,
  AiEvent,
  AiProvider,
  EditRequest,
  GenerateRequest,
  PieceDetail,
  PieceSummary,
} from '../api.ts';
import {
  ApiFailure,
  deleteKey,
  getScore,
  listKeys,
  pieceMidi,
  putKey,
  saveRevision,
} from '../client.ts';
import { libraryDialog, textButton } from '../dialogs.ts';
import { LIBRARY_TEXTS } from '../texts.ts';
import type { AiState, EditorContext } from './context.ts';
import { runAiRequest } from './stream.ts';
import {
  AI_ERROR_TEXTS,
  AI_IDEAS,
  CHANGE_IDEAS,
  EDITOR_TEXTS,
  KEY_PAGES,
  LENGTH_TEXTS,
  PROVIDER_NAMES,
  changeLeadText,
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

/** The key line of the AI screens: the text, and the link that opens the dialog "AI keys". */
export interface KeyLine {
  readonly element: HTMLParagraphElement;
  readonly text: HTMLSpanElement;
  readonly link: HTMLButtonElement;
}

/** The progress box of a run of the AI: its bar, the fill of the bar, and its text. */
interface RunProgress {
  /** The box, with the role `status`. It starts hidden. */
  readonly element: HTMLElement;
  /** The bar. Its class `known` shows a known share. */
  readonly bar: HTMLElement;
  /** The fill of the bar. Its width gives the known share. */
  readonly fill: HTMLElement;
  /** The text beside the button "Stop". */
  readonly text: HTMLElement;
}

/**
 * Creates the progress box of a run of the AI (design 11.8): a bar, then a row with the text and
 * the button "Stop", then the hint, if one is given.
 *
 * @param onStop Stops the run.
 * @param hint The hint under the row, or `null` for none.
 * @returns The box and its parts.
 */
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

/**
 * Creates the key line with the link to the dialog "AI keys" (design 11.8).
 *
 * @param context The parts of the library panel.
 * @returns The line, its text part, and its link.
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
  return { element, text, link };
}

/**
 * Shows the AI facts in a key line (design 11.8): the key of the user, the free requests of the
 * key of the server, or the need of a key. With no key of the user, the link says "Use your own
 * key", so that the user knows what the dialog "AI keys" is for.
 *
 * @param line The key line.
 * @param state The AI facts.
 */
export function showKeyLine(line: KeyLine, state: AiState): void {
  const provider = userProvider(state);
  setText(line.text, keyLineText(provider, state.config.ai.serverKey ? state.freeLeft : null));
  setText(line.link, provider ? EDITOR_TEXTS.keysHeading : EDITOR_TEXTS.ownKey);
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
 * The form "Make music with AI" on the page "Create" (design 2.3, 11.8): the description with its
 * ideas, the length, the model with a key of the user, the key line, and "Make music". During the
 * run, the fields are off, and the progress with "Stop" takes the place of the button. At the end,
 * the description clears, and the new piece plays.
 */
export class GenerateForm {
  /** The form, with its heading, for the card of the page. */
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
  /** The selected length, in bars. */
  #bars: AiBarCount = DEFAULT_BARS;
  /** The AI facts of the last show. */
  #state: AiState | null = null;
  /** The control of the running request, or `null`. */
  #run: AbortController | null = null;

  /**
   * Creates the form.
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

  /**
   * Reads the AI facts for the key line and the models, and can give the focus to the text field.
   * The description and the length of the last use stay.
   *
   * @param focus True to give the focus to the text field.
   */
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

  /**
   * Selects a length, and shows its help line.
   *
   * @param bars The length, in bars.
   */
  #showLength(bars: AiBarCount): void {
    this.#bars = bars;
    for (const [count, button] of this.#lengths) {
      setAttribute(button, 'aria-pressed', String(count === bars));
    }
    setText(this.#lengthHelp, LENGTH_TEXTS[bars].help);
  }

  /**
   * Shows the key line, and the model choice with a key of the user.
   *
   * @param state The AI facts.
   */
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

  /**
   * Shows a failure in the dialog.
   *
   * @param text The text.
   */
  #showError(text: string): void {
    setText(this.#error, text);
    this.#error.hidden = false;
  }

  /**
   * Turns the fields off during a run, and shows the progress in place of "Make music".
   *
   * @param running True during a run.
   */
  #showRunning(running: boolean): void {
    this.#prompt.disabled = running;
    this.#model.disabled = running;
    for (const button of [...this.#ideas, ...this.#lengths.values()]) {
      button.disabled = running;
    }
    this.#actions.hidden = running;
    this.#progress.hidden = !running;
  }

  /**
   * Shows one status event of the run: its text, and the part of the bars that the AI wrote. The
   * bar moves with no known part while the AI corrects problems.
   *
   * @param event The status event.
   */
  #showProgress(event: Extract<AiEvent, { type: 'status' }>): void {
    setText(this.#progressText, progressText(event, AI_LIMITS.calls));
    const known = event.phase !== 'repair';
    const share = event.phase === 'check' ? 1 : Math.min(1, event.bars / this.#bars);
    this.#progressBar.classList.toggle('known', known);
    this.#progressFill.style.width = known ? `${Math.round(share * 100)}%` : '';
  }

  /** Sends the request, shows its progress, and plays the new piece (design 11.8). */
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

/** The result of a step of a change: the text of its failure. */
interface ChangeFailure {
  /** The text for the user. */
  readonly failure: string;
}

/**
 * The dialog "Change the music with AI" (design 11.8): one instruction for the whole score of a
 * piece of the user, with its ideas. The AI changes the head, the server saves the result as a
 * new version, and the new version plays. Thus a user changes music with no editor and no notes.
 * During the run, the fields are off, and the progress with "Stop" takes the place of the button.
 */
export class ChangeDialog {
  readonly #context: EditorContext;
  readonly #dialog: ModalDialog;
  readonly #lead: HTMLParagraphElement;
  readonly #instruction: HTMLTextAreaElement;
  readonly #ideas: HTMLButtonElement[] = [];
  readonly #keyLine: KeyLine;
  readonly #actions: HTMLElement;
  readonly #progress: HTMLElement;
  readonly #progressText: HTMLElement;
  readonly #error: HTMLElement;
  /** The piece of the open dialog, or `null`. */
  #piece: PieceSummary | null = null;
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
    this.#lead = createElement('p', 'lead');
    const field = createElement('div', 'field');
    const label = createElement('label', '', EDITOR_TEXTS.change);
    label.htmlFor = 'ai-change-music';
    this.#instruction = createElement('textarea', 'text-area');
    this.#instruction.id = 'ai-change-music';
    this.#instruction.maxLength = AI_LIMITS.promptChars;
    this.#instruction.placeholder = EDITOR_TEXTS.changeExample;
    this.#instruction.addEventListener('keydown', (event) => {
      // The page does not get the keys of the text field. Ctrl or Cmd with Enter sends it.
      event.stopPropagation();
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        this.#change().catch(reportError);
      }
    });
    this.#instruction.addEventListener('input', () => {
      this.#error.hidden = true;
    });
    const ideas = createElement('div', 'ideas');
    ideas.setAttribute('role', 'group');
    ideas.setAttribute('aria-label', EDITOR_TEXTS.ideas);
    ideas.append(createElement('span', 'ideas-label', EDITOR_TEXTS.ideas));
    for (const idea of CHANGE_IDEAS) {
      const button = createButton('idea', '');
      button.textContent = idea.label;
      button.addEventListener('click', () => {
        this.#instruction.value = idea.prompt;
        this.#error.hidden = true;
        this.#instruction.focus();
      });
      this.#ideas.push(button);
      ideas.append(button);
    }
    field.append(label, this.#instruction, ideas);

    this.#keyLine = createKeyLine(context);
    this.#actions = createElement('div', 'modal-actions');
    const change = textButton('button-primary', EDITOR_TEXTS.changeMusic);
    change.prepend(context.host.tools.icon('sparkle'));
    change.addEventListener('click', () => {
      this.#change().catch(reportError);
    });
    this.#actions.append(change);

    const progress = createRunProgress(() => {
      this.#run?.abort();
    }, EDITOR_TEXTS.takesTime);
    this.#progress = progress.element;
    this.#progressText = progress.text;

    this.#error = createElement('p', 'form-error');
    this.#error.setAttribute('role', 'alert');
    this.#error.hidden = true;

    const foot = createElement('div', 'ai-foot');
    foot.append(this.#keyLine.element, this.#actions);
    this.#dialog = libraryDialog(
      context.host.tools,
      'ai-dialog',
      EDITOR_TEXTS.changeHeading,
      this.#lead,
      field,
      createElement('p', '', EDITOR_TEXTS.changeVersions),
      this.#error,
      foot,
      this.#progress,
    );
    this.#dialog.element.classList.add('wide');
    // A close during a run stops the request.
    this.#dialog.element.addEventListener('close', () => {
      this.#run?.abort();
    });
    document.body.append(this.#dialog.element);
  }

  /**
   * Opens the dialog for a piece of the user, with the focus in the text field, and reads the AI
   * facts for the key line. The instruction of the last use stays for the same piece.
   *
   * @param piece The piece.
   * @param opener The control that opens it.
   */
  show(piece: PieceSummary, opener: HTMLElement): void {
    if (this.#piece?.id !== piece.id) {
      this.#instruction.value = '';
    }
    this.#piece = piece;
    setText(this.#lead, changeLeadText(piece.title));
    this.#error.hidden = true;
    this.#dialog.show(opener);
    this.#instruction.focus();
    this.#context
      .aiState()
      .then((state) => {
        this.#state = state;
        showKeyLine(this.#keyLine, state);
      })
      .catch((error: Error) => {
        this.#showError(refusalText(error));
      });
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

  /**
   * Turns the fields off during a run, and shows the progress in place of the button.
   *
   * @param running True during a run.
   */
  #showRunning(running: boolean): void {
    this.#instruction.disabled = running;
    for (const button of this.#ideas) {
      button.disabled = running;
    }
    this.#actions.hidden = running;
    this.#progress.hidden = !running;
  }

  /**
   * Asks the AI for the changed score of the head (design 11.8). The piece shows on the stage
   * first, because `transcribe()` uses the seat names of the piece on the stage for a head of the
   * kind `midi`.
   *
   * @param piece The piece.
   * @param instruction The instruction of the user.
   * @param signal The signal of "Stop".
   * @returns The number of the head and the new text, or the text of the failure.
   */
  async #askChange(
    piece: PieceSummary,
    instruction: string,
    signal: AbortSignal,
  ): Promise<{ readonly parent: number; readonly text: string } | ChangeFailure> {
    const { host } = this.#context;
    if (host.currentId !== piece.id && !(await this.#context.showPiece(piece, false))) {
      return { failure: LIBRARY_TEXTS.serverFailed };
    }
    const score = await getScore(piece.id);
    const text = score.text ?? (await host.transcribe(await pieceMidi(piece.id)));
    if (text === null) {
      return { failure: EDITOR_TEXTS.tooLong };
    }
    if (text.length > AI_LIMITS.editChars) {
      return { failure: EDITOR_TEXTS.changeTooLong };
    }

    const state = this.#state ?? (await this.#context.aiState().catch(() => null));
    const provider = state ? userProvider(state) : null;
    const body: EditRequest = { pieceId: piece.id, text, instruction, scope: { kind: 'all' } };
    if (provider) {
      body.provider = provider;
    }
    const last = await runAiRequest('/ai/edit', body, signal, (event) => {
      if (event.type === 'status') {
        setText(this.#progressText, progressText(event, AI_LIMITS.calls));
      }
    });
    if (last?.type === 'done' && last.text !== undefined) {
      return { parent: score.revision, text: last.text };
    }
    return { failure: last?.type === 'error' ? AI_ERROR_TEXTS[last.code] : AI_ERROR_TEXTS.service };
  }

  /**
   * Saves the changed score as a new version, and plays it (design 11.5, 11.8).
   *
   * @param piece The piece.
   * @param parent The number of the head that the AI changed.
   * @param text The changed score text.
   * @param instruction The instruction, which the version keeps as its note.
   * @returns The piece with its new head, or the text of the failure.
   */
  async #saveChange(
    piece: PieceSummary,
    parent: number,
    text: string,
    instruction: string,
  ): Promise<PieceDetail | ChangeFailure> {
    const note = instruction.slice(0, LIMITS.noteChars);
    let detail: PieceDetail;
    try {
      detail = await saveRevision(piece.id, { parent, text, origin: 'ai-edit', note });
    } catch (error) {
      const code = error instanceof ApiFailure ? error.code : null;
      if (code === 'conflict') {
        return { failure: EDITOR_TEXTS.changeConflict };
      }
      if (code === 'limit') {
        return { failure: EDITOR_TEXTS.atLimit };
      }
      return { failure: error instanceof Error ? refusalText(error) : LIBRARY_TEXTS.serverFailed };
    }

    const { host } = this.#context;
    if (host.currentId === piece.id) {
      await host.replaceBytes(await pieceMidi(piece.id), text, 0, true);
      host.setHead(piece.id, 'score', text);
    } else {
      await this.#context.showPiece(detail, true);
    }
    return detail;
  }

  /** Sends the instruction, shows the progress, and plays the new version (design 11.8). */
  async #change(): Promise<void> {
    const piece = this.#piece;
    if (!piece || this.#run) {
      return;
    }
    const instruction = this.#instruction.value.trim();
    if (!instruction) {
      this.#showError(EDITOR_TEXTS.changeFirst);
      this.#instruction.focus();
      return;
    }
    const run = new AbortController();
    this.#run = run;
    this.#error.hidden = true;
    this.#showRunning(true);
    setText(
      this.#progressText,
      progressText(
        { type: 'status', phase: 'write', call: 1, bars: 0, problems: 0 },
        AI_LIMITS.calls,
      ),
    );

    let result: PieceDetail | ChangeFailure;
    try {
      const asked = await this.#askChange(piece, instruction, run.signal);
      result =
        'failure' in asked
          ? asked
          : await this.#saveChange(piece, asked.parent, asked.text, instruction);
    } catch (error) {
      result = { failure: error instanceof Error ? refusalText(error) : AI_ERROR_TEXTS.service };
    }
    this.#run = null;
    this.#showRunning(false);
    if (run.signal.aborted) {
      this.#instruction.focus();
      return;
    }

    if ('failure' in result) {
      this.#showError(result.failure);
    } else {
      this.#instruction.value = '';
      this.#dialog.close();
      this.#context.onChangedPiece(result);
    }
    // The free count changed.
    this.#context
      .aiState()
      .then((next) => {
        this.#state = next;
        showKeyLine(this.#keyLine, next);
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
