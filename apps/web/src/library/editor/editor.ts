import abcjs from 'abcjs';
import { pageText, scoreLines } from '@pawchestra/core/notation/bars.ts';
import { checkScoreWith } from '@pawchestra/core/notation/score-check.ts';
import {
  DYNAMIC_MARKS,
  editElement,
  elementLabel,
  elementMarks,
} from '@pawchestra/core/notation/edit.ts';
import type { EditAction } from '@pawchestra/core/notation/edit.ts';
import type {
  PageText,
  ScoreCheck,
  ScoreElement,
  ScoreSystem,
} from '@pawchestra/core/notation/types.ts';
import { SHEET, drawnElements, scaleDrawing } from '../../sheet/sheet.ts';
import type { DrawnElement } from '../../sheet/sheet.ts';
import { createButton, createElement, focusKindOf, setAttribute, setText } from '../../ui/dom.ts';
import { AI_LIMITS, LIMITS } from '@pawchestra/core/contract/api.ts';
import type {
  EditRequest,
  PieceDetail,
  PieceSummary,
  Problem,
  RevisionInfo,
} from '@pawchestra/core/contract/api.ts';
import {
  ApiFailure,
  deleteRevision,
  getScore,
  listRevisions,
  pieceMidi,
  revisionContent,
  saveRevision,
} from '../client.ts';
import { ConfirmDialog, textButton } from '../dialogs.ts';
import { libraryIcon } from '../icons.ts';
import { LIBRARY_TEXTS } from '../texts.ts';
import {
  createKeyLine,
  createRunProgress,
  refusalText,
  showKeyLine,
  userProvider,
} from './ai-dialogs.ts';
import type { KeyLine } from './ai-dialogs.ts';
import type { EditorContext } from './context.ts';
import './editor.css';
import { EDITOR, EditorState, barStartSec } from './state.ts';
import { runAiRequest } from './stream.ts';
import {
  AI_ERROR_TEXTS,
  EDITOR_TEXTS,
  REFUSAL_TEXTS,
  barsText,
  problemsText,
  progressText,
  restoredText,
  versionText,
} from './texts.ts';

/** "AI" shows only on a phone (design 11.7). */
type EditorTab = 'notes' | 'text' | 'versions' | 'ai';

interface Tool {
  readonly label: string;
  /** The value of `aria-keyshortcuts`. */
  readonly keys: string;
  readonly kbd: string;
  readonly sign: string;
  readonly action: EditAction;
}

const TOOL_GROUPS: readonly (readonly Tool[])[] = [
  [
    { label: 'Pitch up', keys: 'ArrowUp', kbd: '↑', sign: '', action: { kind: 'step', steps: 1 } },
    {
      label: 'Pitch down',
      keys: 'ArrowDown',
      kbd: '↓',
      sign: '',
      action: { kind: 'step', steps: -1 },
    },
  ],
  [
    {
      label: 'Octave up',
      keys: 'Shift+ArrowUp',
      kbd: '⇧↑',
      sign: '',
      action: { kind: 'octave', octaves: 1 },
    },
    {
      label: 'Octave down',
      keys: 'Shift+ArrowDown',
      kbd: '⇧↓',
      sign: '',
      action: { kind: 'octave', octaves: -1 },
    },
  ],
  [
    { label: 'Sharp', keys: '+', kbd: '', sign: '♯', action: { kind: 'accidental', alter: 1 } },
    { label: 'Flat', keys: '-', kbd: '', sign: '♭', action: { kind: 'accidental', alter: -1 } },
    { label: 'Natural', keys: 'N', kbd: '', sign: '♮', action: { kind: 'accidental', alter: 0 } },
  ],
  [
    { label: 'Rest', keys: 'Delete', kbd: '', sign: '', action: { kind: 'rest' } },
    { label: 'Split', keys: '[', kbd: '[', sign: '', action: { kind: 'split' } },
    { label: 'Join', keys: ']', kbd: ']', sign: '', action: { kind: 'join' } },
  ],
  [
    { label: 'Tie', keys: 'T', kbd: 'T', sign: '', action: { kind: 'tie' } },
    { label: 'Staccato', keys: '.', kbd: '.', sign: '', action: { kind: 'staccato' } },
  ],
];

const NOTE_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const TIME_FORMAT = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/** In CSS pixels. */
const CLICK_REACH = 28;

function keyEdit(event: KeyboardEvent): EditAction | null {
  const { key, shiftKey } = event;
  switch (key) {
    case 'ArrowUp':
      return shiftKey ? { kind: 'octave', octaves: 1 } : { kind: 'step', steps: 1 };
    case 'ArrowDown':
      return shiftKey ? { kind: 'octave', octaves: -1 } : { kind: 'step', steps: -1 };
    case '+':
    case '#':
      return { kind: 'accidental', alter: 1 };
    case '-':
      return { kind: 'accidental', alter: -1 };
    case 'n':
    case 'N':
      return { kind: 'accidental', alter: 0 };
    case 'Delete':
    case 'Backspace':
      return { kind: 'rest' };
    case '[':
      return { kind: 'split' };
    case ']':
      return { kind: 'join' };
    case 't':
    case 'T':
      return { kind: 'tie' };
    case '.':
      return { kind: 'staccato' };
    default: {
      const letter = NOTE_LETTERS.find((name) => name === key.toUpperCase());
      return letter ? { kind: 'letter', letter } : null;
    }
  }
}

function pageRange(
  systems: readonly ScoreSystem[],
  page: number,
): readonly [number, number] | null {
  const system = systems[page];
  if (!system) {
    return null;
  }
  return [page === 0 ? 0 : system.start, system.end];
}

interface RadioParts {
  readonly label: HTMLLabelElement;
  readonly input: HTMLInputElement;
  readonly text: HTMLSpanElement;
}

/** `first` and `last` start at 1. */
interface PageBars {
  readonly first: number;
  readonly last: number;
  readonly count: number;
}

interface DrawnEditorPage {
  readonly key: string;
  readonly text: PageText;
  readonly elements: ReadonlyMap<number, DrawnElement>;
}

/** The score editor panel over the stage (design 11.7). */
export class ScoreEditor {
  readonly #element: HTMLElement;
  readonly #context: EditorContext;
  readonly #title: HTMLElement;
  readonly #saveState: HTMLElement;
  readonly #undo: HTMLButtonElement;
  readonly #redo: HTMLButtonElement;
  readonly #save: HTMLButtonElement;
  readonly #tabs: ReadonlyMap<EditorTab, HTMLButtonElement>;
  readonly #pager: HTMLElement;
  readonly #pagerText: HTMLElement;
  readonly #before: HTMLButtonElement;
  readonly #after: HTMLButtonElement;
  readonly #banner: HTMLElement;
  readonly #notice: HTMLElement;
  readonly #noticeText: HTMLElement;
  readonly #noticeAction: HTMLButtonElement;
  readonly #status: HTMLElement;
  readonly #notesTab: HTMLElement;
  readonly #page: HTMLElement;
  readonly #toolButtons: { readonly tool: Tool; readonly button: HTMLButtonElement }[] = [];
  readonly #dynamics: HTMLSelectElement;
  readonly #elementLine: HTMLElement;
  readonly #textTab: HTMLElement;
  readonly #textField: HTMLTextAreaElement;
  readonly #problemsHead: HTMLElement;
  readonly #problems: HTMLUListElement;
  readonly #textLine: HTMLElement;
  readonly #versions: HTMLUListElement;
  readonly #side: HTMLElement;
  readonly #instruction: HTMLTextAreaElement;
  readonly #wholeScore: HTMLInputElement;
  readonly #pageScope: HTMLInputElement;
  readonly #pageScopeText: HTMLElement;
  readonly #changeButton: HTMLButtonElement;
  readonly #progress: HTMLElement;
  readonly #progressText: HTMLElement;
  readonly #result: HTMLElement;
  readonly #keyLine: KeyLine;
  readonly #discardDialog: ConfirmDialog;
  readonly #deleteDialog: ConfirmDialog;
  #piece: PieceSummary | null = null;
  #head = 0;
  #fromMidi = false;
  #state: EditorState | null = null;
  #savedText = '';
  #saving = false;
  #stageText: string | null = null;
  #check: { readonly text: string; readonly result: ScoreCheck } | null = null;
  #tab: EditorTab = 'notes';
  #pageIndex = 0;
  #drawn: DrawnEditorPage | null = null;
  /** In CSS pixels. */
  #width = 0;
  #textTimer = 0;
  #run: AbortController | null = null;
  /** A later open replaces an earlier load. */
  #ticket = 0;

  constructor(context: EditorContext) {
    this.#context = context;
    const { tools } = context.host;
    this.#element = createElement('section', 'editor');
    this.#element.setAttribute('aria-label', EDITOR_TEXTS.heading);
    this.#element.hidden = true;

    const head = createElement('header', 'editor-head');
    this.#title = createElement('h2', '');
    this.#saveState = createElement('span', 'save-state');
    this.#saveState.setAttribute('role', 'status');
    this.#undo = this.#iconButton('undo', `${EDITOR_TEXTS.undo} (Ctrl+Z)`, () => {
      this.#step('undo');
    });
    this.#redo = this.#iconButton('redo', `${EDITOR_TEXTS.redo} (Ctrl+Shift+Z)`, () => {
      this.#step('redo');
    });
    this.#save = textButton('button-primary', EDITOR_TEXTS.save);
    this.#save.setAttribute('aria-keyshortcuts', 'Control+S Meta+S');
    this.#save.addEventListener('click', () => {
      this.#saveDraft().catch(reportError);
    });
    const close = createButton('close', EDITOR_TEXTS.close);
    close.title = EDITOR_TEXTS.close;
    close.append(tools.icon('close'));
    close.addEventListener('click', () => {
      this.#close().catch(reportError);
    });
    head.append(
      this.#title,
      this.#saveState,
      createElement('span', 'spacer'),
      this.#undo,
      this.#redo,
      this.#save,
      close,
    );

    const bar = createElement('div', 'editor-tabs');
    const list = createElement('div', 'tab-list');
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', EDITOR_TEXTS.heading);
    const tabs = new Map<EditorTab, HTMLButtonElement>();
    const names: readonly [EditorTab, string][] = [
      ['notes', EDITOR_TEXTS.notes],
      ['text', EDITOR_TEXTS.text],
      ['versions', EDITOR_TEXTS.versions],
      ['ai', EDITOR_TEXTS.ai],
    ];
    for (const [tab, name] of names) {
      const button = createButton(tab === 'ai' ? 'tab only-phone' : 'tab', '');
      button.textContent = name;
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => {
        this.#showTab(tab);
      });
      tabs.set(tab, button);
      list.append(button);
    }
    this.#tabs = tabs;
    this.#pager = createElement('div', 'pager');
    this.#before = this.#iconButton('chevron-left', EDITOR_TEXTS.barsBefore, () => {
      this.#turn(-1);
    });
    this.#after = this.#iconButton('chevron-right', EDITOR_TEXTS.barsAfter, () => {
      this.#turn(1);
    });
    this.#pagerText = createElement('span', '');
    this.#pager.append(this.#before, this.#pagerText, this.#after);
    bar.append(list, this.#pager);

    this.#banner = createElement('p', 'banner', EDITOR_TEXTS.fromMidi);
    this.#notice = createElement('div', 'banner notice');
    this.#notice.setAttribute('role', 'alert');
    this.#noticeText = createElement('span', '');
    this.#noticeAction = textButton('button-line', EDITOR_TEXTS.loadNewer);
    this.#noticeAction.addEventListener('click', () => {
      this.#reload().catch(reportError);
    });
    this.#notice.append(this.#noticeText, this.#noticeAction);
    this.#notice.hidden = true;
    this.#status = createElement('p', 'editor-status');
    this.#status.setAttribute('role', 'status');

    const body = createElement('div', 'editor-body');
    const main = createElement('div', 'editor-main');

    this.#notesTab = createElement('div', 'editor-notes');
    this.#page = createElement('div', 'editor-page');
    this.#page.setAttribute('role', 'application');
    this.#page.setAttribute('aria-label', EDITOR_TEXTS.page);
    this.#page.tabIndex = 0;
    this.#page.addEventListener('click', (event) => {
      this.#click(event);
    });
    this.#page.addEventListener('keydown', (event) => {
      this.#pageKey(event);
    });
    new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width !== this.#width) {
        this.#width = width;
        this.#render();
      }
    }).observe(this.#page);
    const toolbar = createElement('div', 'tools');
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', EDITOR_TEXTS.tools);
    for (const group of TOOL_GROUPS) {
      const box = createElement('div', 'tool-group');
      for (const tool of group) {
        box.append(this.#toolButton(tool));
      }
      toolbar.append(box);
    }
    this.#dynamics = createElement('select', 'select');
    this.#dynamics.setAttribute('aria-label', EDITOR_TEXTS.dynamics);
    const placeholder = createElement('option', '', EDITOR_TEXTS.dynamics);
    placeholder.value = '';
    placeholder.disabled = true;
    this.#dynamics.append(placeholder);
    for (const mark of DYNAMIC_MARKS) {
      const option = createElement('option', '', mark);
      option.value = mark;
      this.#dynamics.append(option);
    }
    const none = createElement('option', '', EDITOR_TEXTS.noMark);
    none.value = 'none';
    this.#dynamics.append(none);
    this.#dynamics.addEventListener('change', () => {
      const value = this.#dynamics.value;
      const mark = DYNAMIC_MARKS.find((item) => item === value) ?? null;
      this.#edit({ kind: 'dynamics', mark });
    });
    toolbar.append(this.#dynamics);
    this.#elementLine = createElement('p', 'element-line');
    this.#elementLine.setAttribute('aria-live', 'polite');
    this.#notesTab.append(this.#page, toolbar, this.#elementLine);

    this.#textTab = createElement('div', 'editor-text');
    this.#textField = createElement('textarea', 'score-text');
    this.#textField.spellcheck = false;
    this.#textField.addEventListener('input', () => {
      window.clearTimeout(this.#textTimer);
      this.#textTimer = window.setTimeout(() => {
        this.#textChanged();
      }, EDITOR.textDelayMs);
    });
    this.#problemsHead = createElement('p', 'problems-head');
    this.#problems = createElement('ul', 'problems');
    this.#textLine = createElement('p', 'element-line');
    this.#textTab.append(this.#textField, this.#problemsHead, this.#problems, this.#textLine);

    this.#versions = createElement('ul', 'versions');
    main.append(this.#notesTab, this.#textTab, this.#versions);

    this.#side = createElement('aside', 'editor-side');
    this.#side.setAttribute('aria-label', EDITOR_TEXTS.ai);
    const sideHead = createElement('h3', '');
    sideHead.append(tools.icon('sparkle'), EDITOR_TEXTS.ai);
    const field = createElement('div', 'field');
    const label = createElement('label', '', EDITOR_TEXTS.change);
    label.htmlFor = 'ai-change';
    this.#instruction = createElement('textarea', 'text-area');
    this.#instruction.id = 'ai-change';
    this.#instruction.maxLength = AI_LIMITS.promptChars;
    this.#instruction.placeholder = EDITOR_TEXTS.changeExample;
    field.append(label, this.#instruction);
    const scope = createElement('div', 'field');
    scope.setAttribute('role', 'radiogroup');
    scope.setAttribute('aria-label', EDITOR_TEXTS.scope);
    const whole = this.#radio(EDITOR_TEXTS.wholeScore);
    this.#wholeScore = whole.input;
    const pageScope = this.#radio('');
    this.#pageScope = pageScope.input;
    this.#pageScopeText = pageScope.text;
    this.#pageScope.checked = true;
    scope.append(pageScope.label, whole.label);
    this.#changeButton = textButton('button-primary', EDITOR_TEXTS.changeButton);
    this.#changeButton.addEventListener('click', () => {
      this.#changeScore().catch(reportError);
    });
    const progress = createRunProgress(() => {
      this.#run?.abort();
    }, null);
    this.#progress = progress.element;
    this.#progressText = progress.text;
    this.#result = createElement('p', 'result');
    this.#result.setAttribute('role', 'status');
    this.#result.hidden = true;
    this.#keyLine = createKeyLine(context);
    this.#side.append(
      sideHead,
      field,
      scope,
      this.#changeButton,
      this.#progress,
      this.#result,
      this.#keyLine.element,
    );
    body.append(main, this.#side);

    this.#element.append(head, bar, this.#banner, this.#notice, this.#status, body);
    this.#element.addEventListener('keydown', (event) => {
      this.#rootKey(event);
    });

    this.#discardDialog = new ConfirmDialog(
      tools,
      'discard-dialog',
      EDITOR_TEXTS.heading,
      EDITOR_TEXTS.discard,
      EDITOR_TEXTS.keepEditing,
    );
    this.#deleteDialog = new ConfirmDialog(
      tools,
      'version-delete-dialog',
      EDITOR_TEXTS.delete,
      EDITOR_TEXTS.delete,
    );
    document.body.append(this.#element, this.#discardDialog.element, this.#deleteDialog.element);
  }

  get #open(): boolean {
    return !this.#element.hidden;
  }

  /** True while the editor shows an unsaved draft (design 12.5). */
  get changed(): boolean {
    return this.#open && (this.#state?.changed ?? false);
  }

  async edit(piece: PieceSummary): Promise<void> {
    if (this.#piece?.id === piece.id && this.#open) {
      return;
    }
    if (!(await this.#discardChanges(this.#element))) {
      return;
    }
    const ticket = ++this.#ticket;
    const host = this.#context.host;
    this.#piece = piece;
    this.#state = null;
    this.#check = null;
    this.#drawn = null;
    this.#pageIndex = 0;
    setText(this.#title, piece.title);
    this.#element.hidden = false;
    host.closeDrawer();
    this.#notice.hidden = true;
    this.#result.hidden = true;
    this.#setStatus(EDITOR_TEXTS.loading);
    this.#render();

    if (host.currentId !== piece.id && !(await this.#context.showPiece(piece, false))) {
      this.#setStatus(LIBRARY_TEXTS.serverFailed);
      return;
    }
    const loaded = await this.#loadHead(piece.id).catch((error: Error) => {
      this.#context.onFailure(error, LIBRARY_TEXTS.serverFailed);
      return null;
    });
    if (ticket !== this.#ticket || !loaded) {
      return;
    }
    this.#start(loaded);
    this.#page.focus();
  }

  async #close(): Promise<boolean> {
    if (!(await this.#discardChanges(this.#element))) {
      return false;
    }
    this.#run?.abort();
    this.#ticket++;
    this.#element.hidden = true;
    this.#piece = null;
    this.#state = null;
    return true;
  }

  async #discardChanges(opener: HTMLElement): Promise<boolean> {
    const state = this.#state;
    const piece = this.#piece;
    if (!state || !piece) {
      return true;
    }
    if (state.changed && !(await this.#discardDialog.ask(EDITOR_TEXTS.discardQuestion, opener))) {
      return false;
    }
    if (this.#stageText !== this.#savedText && this.#context.host.currentId === piece.id) {
      const bytes = await pieceMidi(piece.id).catch(() => null);
      const text = this.#fromMidi ? null : this.#savedText;
      if (bytes) {
        await this.#context.host.replaceBytes(bytes, text, 0, false);
      }
    }
    return true;
  }

  async #loadHead(
    id: string,
  ): Promise<{ readonly revision: number; readonly midi: boolean; readonly text: string } | null> {
    const score = await getScore(id);
    let text = score.text;
    if (text === null) {
      text = await this.#context.host.transcribe(await pieceMidi(id));
    }
    if (text === null) {
      this.#setStatus(EDITOR_TEXTS.tooLong);
      return null;
    }
    return { revision: score.revision, midi: score.kind === 'midi', text };
  }

  #start(head: { readonly revision: number; readonly midi: boolean; readonly text: string }): void {
    this.#head = head.revision;
    this.#fromMidi = head.midi;
    this.#state = new EditorState(head.text);
    this.#savedText = head.text;
    this.#stageText = head.text;
    this.#check = null;
    this.#drawn = null;
    this.#pageIndex = 0;
    this.#notice.hidden = true;
    this.#setStatus('');
    this.#render();
    if (this.#tab === 'versions') {
      this.#loadVersions().catch(reportError);
    }
    this.#showKeyLine();
  }

  async #reload(): Promise<void> {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    const loaded = await this.#loadHead(piece.id).catch((error: Error) => {
      this.#context.onFailure(error, LIBRARY_TEXTS.serverFailed);
      return null;
    });
    if (loaded) {
      this.#start(loaded);
    }
  }

  #iconButton(
    icon: 'undo' | 'redo' | 'chevron-left' | 'chevron-right',
    label: string,
    action: () => void,
  ): HTMLButtonElement {
    const button = createButton('icon-button', label.replace(/ \(.*\)$/u, ''));
    button.title = label;
    button.append(libraryIcon(icon));
    button.addEventListener('click', action);
    return button;
  }

  #toolButton(tool: Tool): HTMLButtonElement {
    const button = createButton(tool.sign ? 'tool sign' : 'tool', tool.sign ? tool.label : '');
    button.setAttribute('aria-keyshortcuts', tool.keys);
    button.title = `${tool.label} (${tool.kbd || tool.keys})`;
    if (tool.sign) {
      button.textContent = tool.sign;
    } else {
      button.textContent = tool.label;
      if (tool.kbd) {
        button.append(createElement('kbd', '', tool.kbd));
      }
    }
    button.addEventListener('click', () => {
      this.#edit(tool.action);
    });
    this.#toolButtons.push({ tool, button });
    return button;
  }

  #radio(text: string): RadioParts {
    const label = createElement('label', 'radio');
    const input = createElement('input');
    input.type = 'radio';
    input.name = 'ai-scope';
    const span = createElement('span', '', text);
    label.append(input, span);
    return { label, input, text: span };
  }

  #setStatus(text: string): void {
    setText(this.#status, text);
    this.#status.hidden = text === '';
  }

  #checked(): ScoreCheck | null {
    const state = this.#state;
    if (!state) {
      return null;
    }
    if (this.#check?.text !== state.text) {
      this.#check = {
        text: state.text,
        result: checkScoreWith(state.text, this.#context.host.checkBytes),
      };
    }
    return this.#check.result;
  }

  #systems(): readonly ScoreSystem[] {
    return this.#state ? scoreLines(this.#state.text).systems : [];
  }

  #pageBars(): PageBars {
    const systems = this.#systems();
    const system = systems[this.#pageIndex];
    const lastSystem = systems.at(-1);
    const count = lastSystem ? lastSystem.firstBar + (lastSystem.lines[0]?.bars.length ?? 0) : 0;
    const first = (system?.firstBar ?? 0) + 1;
    const last = (systems[this.#pageIndex + 1]?.firstBar ?? count) || first;
    return { first, last, count };
  }

  #render(): void {
    const state = this.#state;
    for (const [tab, button] of this.#tabs) {
      setAttribute(button, 'aria-selected', String(tab === this.#tab));
    }
    this.#element.dataset['tab'] = this.#tab;
    this.#notesTab.hidden = this.#tab !== 'notes';
    this.#textTab.hidden = this.#tab !== 'text';
    this.#versions.hidden = this.#tab !== 'versions';
    this.#pager.hidden = this.#tab === 'versions' || !state;
    this.#banner.hidden = !state || !this.#fromMidi;
    this.#undo.disabled = !state?.canUndo;
    this.#redo.disabled = !state?.canRedo;
    this.#save.disabled = !state?.changed || this.#saving;
    setText(
      this.#saveState,
      state ? (state.changed ? EDITOR_TEXTS.notSaved : EDITOR_TEXTS.saved) : '',
    );
    this.#saveState.classList.toggle('dirty', state?.changed === true);
    if (!state) {
      this.#page.replaceChildren();
      return;
    }

    const systems = this.#systems();
    this.#pageIndex = Math.max(0, Math.min(this.#pageIndex, systems.length - 1));
    const bars = this.#pageBars();
    setText(this.#pagerText, `${barsText(bars.first, bars.last)} of ${bars.count}`);
    setText(this.#pageScopeText, barsText(bars.first, bars.last));
    this.#before.disabled = this.#pageIndex === 0;
    this.#after.disabled = this.#pageIndex >= systems.length - 1;
    this.#wholeScore.disabled = state.text.length > AI_LIMITS.editChars;
    if (this.#wholeScore.disabled) {
      this.#pageScope.checked = true;
    }

    const check = this.#checked();
    if (this.#tab === 'notes') {
      this.#renderNotes(check);
    } else if (this.#tab === 'text') {
      this.#renderText(check, systems);
    }
  }

  #renderNotes(check: ScoreCheck | null): void {
    const state = this.#state;
    if (!state || !check) {
      return;
    }
    if (!check.ok) {
      this.#drawn = null;
      const message = createElement(
        'p',
        'page-problems',
        `${problemsText(check.problems.length)}. ${EDITOR_TEXTS.saveProblems}`,
      );
      this.#page.replaceChildren(message);
      this.#showElement(null, null);
      return;
    }
    const width = Math.max(SHEET.minWidth, this.#width);
    const voices = check.tune.header.voices.map((voice) => voice.id);
    const key = `${this.#pageIndex}|${width}|${state.text}`;
    if (this.#drawn?.key !== key) {
      const text = pageText(state.text, this.#pageIndex, voices);
      const canvas = createElement('div', 'editor-svg');
      this.#page.replaceChildren(canvas);
      const [tune] = abcjs.renderAbc(canvas, text.text, {
        add_classes: true,
        staffwidth: width / SHEET.scale - 4,
        paddingleft: 0,
        paddingright: 0,
        paddingtop: 4,
        paddingbottom: 4,
      });
      scaleDrawing(canvas);
      this.#drawn = { key, text, elements: drawnElements(tune, text) };
    }
    const drawn = this.#drawn;
    for (const [char, element] of drawn.elements) {
      for (const node of element.nodes) {
        node.classList.toggle('is-selected', char === state.select);
      }
    }
    const element = check.tune.elements.find((item) => item.startChar === state.select) ?? null;
    this.#showElement(element, check);
  }

  #showElement(element: ScoreElement | null, check: ScoreCheck | null): void {
    const state = this.#state;
    const tune = check?.ok ? check.tune : null;
    const marks = element && tune && state ? elementMarks(state.text, tune, element) : null;
    for (const { tool, button } of this.#toolButtons) {
      button.disabled = !element;
      const action = tool.action;
      let pressed: boolean | null = null;
      if (action.kind === 'accidental') {
        pressed = marks?.alter === action.alter;
      } else if (action.kind === 'tie') {
        pressed = marks?.tie === true;
      } else if (action.kind === 'staccato') {
        pressed = marks?.staccato === true;
      }
      if (pressed === null) {
        button.removeAttribute('aria-pressed');
      } else {
        setAttribute(button, 'aria-pressed', String(pressed));
      }
    }
    this.#dynamics.disabled = !element;
    this.#dynamics.value = marks?.mark ?? '';
    const label = element && tune && state ? elementLabel(state.text, tune, element) : '';
    this.#elementLine.classList.remove('refused');
    setText(this.#elementLine, label || EDITOR_TEXTS.noSelection);
  }

  #renderText(check: ScoreCheck | null, systems: readonly ScoreSystem[]): void {
    const state = this.#state;
    if (!state) {
      return;
    }
    const range = pageRange(systems, this.#pageIndex);
    const bars = this.#pageBars();
    this.#textField.setAttribute(
      'aria-label',
      `Score text of ${barsText(bars.first, bars.last).toLowerCase()}`,
    );
    // The field keeps the text of a person who types now.
    if (document.activeElement !== this.#textField) {
      this.#textField.value = range ? state.text.slice(range[0], range[1]) : state.text;
    }
    const problems: readonly Problem[] = check && !check.ok ? check.problems : [];
    this.#problemsHead.hidden = problems.length === 0;
    setText(this.#problemsHead, problemsText(problems.length));
    this.#problems.replaceChildren(
      ...problems.map((problem) => {
        const item = createElement('li', '');
        item.append(
          createElement('b', '', `Line ${problem.line}, column ${problem.column}:`),
          ` ${problem.message}`,
        );
        return item;
      }),
    );
    setText(this.#textLine, problems.length > 0 ? EDITOR_TEXTS.saveProblems : '');
  }

  #textChanged(): void {
    const state = this.#state;
    if (!state) {
      return;
    }
    const range = pageRange(this.#systems(), this.#pageIndex) ?? [0, state.text.length];
    const text = `${state.text.slice(0, range[0])}${this.#textField.value}${state.text.slice(range[1])}`;
    state.push(text, null);
    this.#render();
  }

  #showTab(tab: EditorTab): void {
    if (this.#tab === 'text' && this.#textTimer) {
      window.clearTimeout(this.#textTimer);
      this.#textTimer = 0;
      this.#textChanged();
    }
    this.#tab = tab;
    this.#render();
    if (tab === 'versions') {
      this.#loadVersions().catch(reportError);
    }
  }

  #turn(step: number): void {
    this.#pageIndex += step;
    this.#render();
  }

  #step(direction: 'undo' | 'redo'): void {
    const state = this.#state;
    if (!state) {
      return;
    }
    if (direction === 'undo') {
      state.undo();
    } else {
      state.redo();
    }
    this.#followSelection();
    this.#render();
  }

  #edit(action: EditAction): void {
    const state = this.#state;
    const check = this.#checked();
    if (!state || !check?.ok) {
      return;
    }
    const element = check.tune.elements.find((item) => item.startChar === state.select);
    if (!element) {
      return;
    }
    const result = editElement(state.text, check.tune, element, action);
    if (!result.ok) {
      setText(this.#elementLine, REFUSAL_TEXTS[result.reason]);
      this.#elementLine.classList.add('refused');
      return;
    }
    state.push(result.text, result.select);
    this.#result.hidden = true;
    this.#render();
  }

  #move(step: number): void {
    const state = this.#state;
    const check = this.#checked();
    if (!state || !check?.ok) {
      return;
    }
    const elements = check.tune.elements;
    const index = elements.findIndex((item) => item.startChar === state.select);
    let next: ScoreElement | undefined;
    if (index < 0) {
      const first = this.#pageBars().first - 1;
      next = elements.find((item) => item.bar >= first);
    } else {
      const current = elements[index];
      const candidate = elements[index + step];
      next = candidate && candidate.voice === current?.voice ? candidate : current;
    }
    if (!next) {
      return;
    }
    state.selectAt(next.startChar);
    this.#followSelection();
    this.#render();
  }

  #followSelection(): void {
    const state = this.#state;
    const check = this.#checked();
    if (!state || !check?.ok) {
      return;
    }
    const element = check.tune.elements.find((item) => item.startChar === state.select);
    if (!element) {
      return;
    }
    const systems = this.#systems();
    const page = systems.findLastIndex((system) => system.firstBar <= element.bar);
    this.#pageIndex = Math.max(0, page);
  }

  #click(event: MouseEvent): void {
    const drawn = this.#drawn;
    const state = this.#state;
    if (!drawn || !state) {
      return;
    }
    let best: number | null = null;
    let bestDistance: number = CLICK_REACH;
    for (const [char, element] of drawn.elements) {
      for (const node of element.nodes) {
        if (event.target instanceof Node && node.contains(event.target)) {
          best = char;
          bestDistance = -1;
        }
        if (bestDistance < 0) {
          break;
        }
        const box = node.getBoundingClientRect();
        const dx = Math.max(box.left - event.clientX, 0, event.clientX - box.right);
        const dy = Math.max(box.top - event.clientY, 0, event.clientY - box.bottom);
        const distance = Math.hypot(dx, dy);
        if (distance < bestDistance) {
          best = char;
          bestDistance = distance;
        }
      }
      if (bestDistance < 0) {
        break;
      }
    }
    if (best === null) {
      return;
    }
    state.selectAt(best);
    this.#render();
    this.#page.focus();
  }

  #pageKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      this.#move(event.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    const action = keyEdit(event);
    if (!action) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (this.#state?.select === null && action.kind === 'step') {
      this.#move(1);
      return;
    }
    this.#edit(action);
  }

  #rootKey(event: KeyboardEvent): void {
    const modified = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const kind = focusKindOf(document.activeElement);
    if (modified && key === 's') {
      event.preventDefault();
      event.stopPropagation();
      this.#saveDraft().catch(reportError);
      return;
    }
    if (modified && kind !== 'text' && (key === 'z' || key === 'y')) {
      event.preventDefault();
      event.stopPropagation();
      this.#step(key === 'y' || event.shiftKey ? 'redo' : 'undo');
      return;
    }
    if (event.key === ' ' && !modified && !event.repeat && kind === 'page') {
      event.preventDefault();
      event.stopPropagation();
      this.#playDraft();
    }
  }

  #playDraft(): void {
    const state = this.#state;
    const check = this.#checked();
    const host = this.#context.host;
    if (state && check?.ok && this.#stageText !== state.text) {
      this.#stageText = state.text;
      const start = barStartSec(check.tune.bars, this.#pageBars().first - 1);
      host.replaceBytes(check.midi.bytes, state.text, start, true).catch(reportError);
      return;
    }
    host.togglePlay();
  }

  async #saveDraft(): Promise<void> {
    if (this.#saving) {
      return;
    }
    this.#saving = true;
    this.#save.disabled = true;
    try {
      await this.#writeDraft();
    } finally {
      this.#saving = false;
      this.#save.disabled = !this.#state?.changed;
    }
  }

  async #writeDraft(): Promise<void> {
    const state = this.#state;
    const piece = this.#piece;
    if (!state || !piece || !state.changed) {
      return;
    }
    const check = this.#checked();
    if (!check?.ok) {
      this.#showTab('text');
      setText(this.#textLine, EDITOR_TEXTS.saveProblems);
      return;
    }
    const text = state.text;
    const instruction = state.instruction;
    const note = instruction === null ? '' : instruction.slice(0, LIMITS.noteChars);
    const origin = instruction === null ? 'manual' : 'ai-edit';
    let detail: PieceDetail;
    try {
      detail = await saveRevision(piece.id, { parent: this.#head, text, origin, note });
    } catch (error) {
      this.#saveFailed(error instanceof Error ? error : new ApiFailure('server'));
      return;
    }

    this.#head = detail.revision;
    this.#fromMidi = false;
    if (state.text === text) {
      state.markSaved();
    }
    this.#savedText = text;
    const host = this.#context.host;
    if (this.#stageText !== text) {
      this.#stageText = text;
      await host.replaceBytes(check.midi.bytes, text, 0, false);
    }
    host.setHead(piece.id, 'score', text);
    this.#context.onPiece(detail);
    this.#render();
    if (this.#tab === 'versions') {
      await this.#loadVersions();
    }
  }

  #saveFailed(error: Error): void {
    if (!(error instanceof ApiFailure)) {
      console.error(error);
      this.#setStatus(LIBRARY_TEXTS.serverFailed);
      return;
    }
    if (error.code === 'conflict') {
      this.#showNotice(EDITOR_TEXTS.newerHead, true);
    } else if (error.code === 'limit') {
      this.#showNotice(EDITOR_TEXTS.atLimit, false);
    } else if (error.code === 'score') {
      this.#showTab('text');
    } else {
      this.#context.onFailure(error, LIBRARY_TEXTS.serverFailed);
    }
  }

  #showNotice(text: string, load: boolean): void {
    setText(this.#noticeText, text);
    this.#noticeAction.hidden = !load;
    this.#notice.hidden = false;
  }

  async #loadVersions(): Promise<void> {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    let revisions: readonly RevisionInfo[];
    try {
      revisions = await listRevisions(piece.id);
    } catch (error) {
      if (error instanceof Error) {
        this.#context.onFailure(error, LIBRARY_TEXTS.serverFailed);
      }
      return;
    }
    const original = revisions.findLast((revision) => revision.origin === 'upload');
    this.#versions.replaceChildren(
      ...revisions.map((revision) => this.#versionRow(revision, revision === original)),
    );
  }

  #versionRow(revision: RevisionInfo, original: boolean): HTMLLIElement {
    const item = createElement('li', '');
    const what = createElement('span', 'what', versionText(revision));
    const current = revision.number === this.#head;
    if (original) {
      what.append(createElement('span', 'chip', EDITOR_TEXTS.original));
    }
    if (current) {
      what.append(createElement('span', 'chip gold', EDITOR_TEXTS.current));
    }
    const date = new Date(revision.createdAt);
    const facts = [`${DAY_FORMAT.format(date)}, ${TIME_FORMAT.format(date)}`];
    if (revision.origin === 'restore' && revision.parent !== null) {
      facts.push(restoredText(revision.parent));
    }
    if (revision.note) {
      facts.push(revision.note);
    }
    const acts = createElement('span', 'acts');
    const listen = textButton('button-line', EDITOR_TEXTS.listen);
    listen.setAttribute('aria-label', `${EDITOR_TEXTS.listen}: version ${revision.number}`);
    listen.addEventListener('click', () => {
      this.#listen(revision).catch(reportError);
    });
    acts.append(listen);
    if (!current) {
      const restore = textButton('button-line', EDITOR_TEXTS.restore);
      restore.setAttribute('aria-label', `${EDITOR_TEXTS.restore}: version ${revision.number}`);
      restore.addEventListener('click', () => {
        this.#restore(revision, restore).catch(reportError);
      });
      const remove = textButton('button-line', EDITOR_TEXTS.delete);
      remove.setAttribute('aria-label', `${EDITOR_TEXTS.delete}: version ${revision.number}`);
      remove.addEventListener('click', () => {
        this.#deleteVersion(revision, remove).catch(reportError);
      });
      acts.append(restore, remove);
    }
    item.append(what, createElement('small', '', facts.join(' · ')), acts);
    return item;
  }

  async #listen(revision: RevisionInfo): Promise<void> {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    try {
      const content = await revisionContent(piece.id, revision.number);
      this.#stageText = content.text ?? `version ${revision.number}`;
      await this.#context.host.replaceBytes(content.bytes, content.text, 0, true);
    } catch (error) {
      if (error instanceof Error) {
        this.#context.onFailure(error, LIBRARY_TEXTS.serverFailed);
      }
    }
  }

  async #restore(revision: RevisionInfo, opener: HTMLElement): Promise<void> {
    const piece = this.#piece;
    const state = this.#state;
    if (!piece || !state) {
      return;
    }
    if (state.changed && !(await this.#discardDialog.ask(EDITOR_TEXTS.discardQuestion, opener))) {
      return;
    }
    const host = this.#context.host;
    try {
      const detail = await saveRevision(piece.id, { parent: this.#head, restore: revision.number });
      const content = await revisionContent(piece.id, detail.revision);
      await host.replaceBytes(content.bytes, content.text, 0, false);
      host.setHead(piece.id, detail.kind, content.text);
      this.#context.onPiece(detail);
      const text = content.text ?? (await host.transcribe(content.bytes));
      if (text === null) {
        this.#setStatus(EDITOR_TEXTS.tooLong);
        return;
      }
      this.#start({ revision: detail.revision, midi: detail.kind === 'midi', text });
      await this.#loadVersions();
    } catch (error) {
      this.#saveFailed(error instanceof Error ? error : new ApiFailure('server'));
    }
  }

  async #deleteVersion(revision: RevisionInfo, opener: HTMLElement): Promise<void> {
    const piece = this.#piece;
    if (!piece || !(await this.#deleteDialog.ask(EDITOR_TEXTS.deleteVersion, opener))) {
      return;
    }
    try {
      await deleteRevision(piece.id, revision.number);
    } catch (error) {
      this.#saveFailed(error instanceof Error ? error : new ApiFailure('server'));
      return;
    }
    this.#notice.hidden = true;
    await this.#loadVersions();
  }

  #showKeyLine(): void {
    this.#context
      .aiState()
      .then((state) => {
        showKeyLine(this.#keyLine, state);
      })
      .catch(() => undefined);
  }

  async #changeScore(): Promise<void> {
    const piece = this.#piece;
    const state = this.#state;
    const instruction = this.#instruction.value.trim();
    if (!piece || !state || this.#run) {
      return;
    }
    if (!instruction) {
      this.#instruction.focus();
      return;
    }
    const bars = this.#pageBars();
    const ai = await this.#context.aiState().catch(() => null);
    const provider = ai ? userProvider(ai) : null;
    const body: EditRequest = {
      pieceId: piece.id,
      text: state.text,
      instruction,
      scope: this.#wholeScore.checked
        ? { kind: 'all' }
        : { kind: 'bars', from: bars.first, to: bars.last },
    };
    if (provider) {
      body.provider = provider;
    }

    const run = new AbortController();
    this.#run = run;
    this.#result.hidden = true;
    this.#changeButton.hidden = true;
    this.#progress.hidden = false;
    setText(
      this.#progressText,
      progressText(
        { type: 'status', phase: 'write', call: 1, bars: 0, problems: 0 },
        AI_LIMITS.calls,
      ),
    );
    let text: string | null = null;
    let message: string | null = null;
    try {
      const last = await runAiRequest('/ai/edit', body, run.signal, (event) => {
        if (event.type === 'status') {
          setText(this.#progressText, progressText(event, AI_LIMITS.calls));
        }
      });
      if (last?.type === 'done' && last.text !== undefined) {
        text = last.text;
        message = EDITOR_TEXTS.changed;
      } else if (last?.type === 'error') {
        message = AI_ERROR_TEXTS[last.code];
        text = last.code === 'invalid' ? (last.text ?? null) : null;
      } else if (!run.signal.aborted) {
        message = AI_ERROR_TEXTS.service;
      }
    } catch (error) {
      if (!run.signal.aborted && error instanceof Error) {
        message = refusalText(error);
      }
    }
    this.#run = null;
    this.#changeButton.hidden = false;
    this.#progress.hidden = true;
    if (this.#state !== state) {
      return;
    }
    if (text !== null) {
      state.push(text, null, instruction);
      if (message !== EDITOR_TEXTS.changed) {
        this.#tab = 'text';
      }
    }
    if (message !== null) {
      setText(this.#result, message);
      this.#result.classList.toggle('failed', message !== EDITOR_TEXTS.changed);
      this.#result.hidden = false;
    }
    this.#render();
    this.#showKeyLine();
  }
}

export { GenerateForm, KeysDialog } from './ai-dialogs.ts';
