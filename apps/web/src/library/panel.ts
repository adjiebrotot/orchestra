import { createButton, createElement, setAttribute, setText } from '../ui/dom.ts';
import { LIMITS, PIECE_EVENT, SESSION_EVENT, piecePath } from '@pawchestra/core/contract/api.ts';
import type {
  AuthProvider,
  DevUser,
  DiscoverPiece,
  MeUser,
  PieceSummary,
  PieceUpdate,
  ReportReason,
  ServerConfig,
  SessionChange,
} from '@pawchestra/core/contract/api.ts';
import { devSignIn, signIn, signOut } from './auth-client.ts';
import {
  ApiFailure,
  base64Text,
  deleteMe,
  deletePiece,
  getConfig,
  getMe,
  getPiece,
  listPieces,
  midiUrl,
  pieceMidi,
  putShareImage,
  reportPiece,
  updateMe,
  updatePiece,
  uploadPiece,
} from './client.ts';
import {
  ConfirmDialog,
  DetailsDialog,
  ReportDialog,
  ShareDialog,
  SignInDialog,
  libraryDialog,
  nameField,
  textButton,
} from './dialogs.ts';
import type { ReportedPiece } from './dialogs.ts';
import { CreatePage } from './create-page.ts';
import type { CreateView } from './create-page.ts';
import { DiscoverPage } from './discover-page.ts';
import { DiscoverPanel } from './discover.ts';
import type { AiState, EditorContext } from './editor/context.ts';
import type { GenerateForm, KeysDialog, ScoreEditor } from './editor/editor.ts';
import type { CheckedFile, CheckedScore, LibraryHost, LibraryPiece } from './host.ts';
import { libraryIcon } from './icons.ts';
import { keepFile, keepIntent, takeFile, takeIntent } from './intent.ts';
import type { SignInIntent } from './intent.ts';
import './library.css';
import { Menu } from './menu.ts';
import { shareImage } from './share-image.ts';
import { StatusLine } from './status-line.ts';
import {
  DISCOVER_TEXTS,
  LIBRARY_TEXTS,
  PAGE_TEXTS,
  accountText,
  aiMadeText,
  changedText,
  countText,
  deleteText,
  editText,
  moreText,
  noMatchText,
  uploadingText,
} from './texts.ts';

/** The number of pieces from which the library shows its search field (design 10.2). */
const SEARCH_MIN = 6;

/**
 * In milliseconds. The sign-in buttons stay off while the page leaves for a provider, and show on
 * again if the page comes back from history.
 */
const LEAVE_WAIT_MS = 10_000;

const SIGN_IN_REASONS: Readonly<Record<SignInIntent, string>> = {
  library: LIBRARY_TEXTS.signInIntro,
  make: LIBRARY_TEXTS.signInToMake,
  save: LIBRARY_TEXTS.signInToSave,
  report: LIBRARY_TEXTS.signInToReport,
};

type PanelState = 'loading' | 'failed' | 'signed-out' | 'signed-in';

interface EditorScreens {
  readonly editor: ScoreEditor;
  readonly generate: GenerateForm;
  readonly keys: KeysDialog;
}

function stateText(piece: PieceSummary): string {
  if (piece.visibility !== 'public') {
    return LIBRARY_TEXTS.private;
  }
  return piece.listed ? LIBRARY_TEXTS.inDiscover : LIBRARY_TEXTS.public;
}

function pieceUrl(id: string): string {
  return new URL(piecePath(id), window.location.href).href;
}

function libraryPiece(
  piece: PieceSummary,
  bytes: Uint8Array,
  score: CheckedScore | null,
): LibraryPiece {
  const { id, title, composer, kind } = piece;
  return { id, title, composer, sharedBy: null, bytes, score, owner: true, kind, text: null };
}

function newestFirst(pieces: readonly PieceSummary[]): PieceSummary[] {
  return pieces.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Dispatches the session event for the agent tools (design 12.6). */
function tellSession(signedIn: boolean): void {
  const detail: SessionChange = { signedIn };
  document.dispatchEvent(new CustomEvent(SESSION_EVENT, { detail }));
}

/**
 * The library of the user, the account menu, and the "Discover" and "Create" pages (design 2.3,
 * 10.2, 10.10).
 */
export class LibraryPanel {
  readonly createPage: CreatePage;
  readonly account: HTMLButtonElement;
  readonly #discover: DiscoverPanel;
  readonly discoverPage: DiscoverPage;
  readonly #host: LibraryHost;
  readonly #status: HTMLElement;
  readonly #statusText: HTMLElement;
  readonly #retry: HTMLButtonElement;
  readonly #signInButton: HTMLButtonElement;
  readonly #avatar: HTMLElement;
  readonly #who: HTMLElement;
  readonly #uploadButton: HTMLButtonElement;
  readonly #search: HTMLElement;
  readonly #searchInput: HTMLInputElement;
  readonly #list: HTMLUListElement;
  readonly #empty: HTMLElement;
  readonly #noMatch: HTMLElement;
  readonly #count: HTMLElement;
  readonly #statusLine = new StatusLine();
  readonly #rowMenu: Menu;
  readonly #accountMenu: Menu;
  readonly #accountHead: HTMLElement;
  readonly #accountEmail: HTMLElement;
  readonly #deleteDialog: ConfirmDialog;
  readonly #deleteAccountDialog: ConfirmDialog;
  readonly #shareDialog: ShareDialog;
  readonly #detailsDialog: DetailsDialog;
  readonly #reportDialog: ReportDialog;
  readonly #nameDialog: { readonly show: (opener: HTMLElement) => void };
  readonly #nameInput: HTMLInputElement;
  #signInDialog: SignInDialog | null = null;
  #signInIntent: SignInIntent = 'library';
  #saveLater: { readonly file: File; readonly checked: CheckedFile | null } | null = null;
  #afterSignIn: (() => void) | null = null;
  #firstLoad = true;
  #state: PanelState = 'loading';
  #view: 'discover' | 'library' = 'library';
  #config: ServerConfig | null = null;
  #user: MeUser | null = null;
  #pieces: PieceSummary[] = [];
  #query = '';
  readonly #rows = new Map<string, HTMLLIElement>();
  #menuPiece: PieceSummary | null = null;
  #uploading: HTMLLIElement | null = null;
  #current: string | null;
  #loaded: Promise<void>;
  #screens: Promise<EditorScreens> | null = null;
  #editor: ScoreEditor | null = null;

  constructor(host: LibraryHost) {
    this.#host = host;
    this.#current = host.currentId;
    const { tools } = host;

    this.#status = createElement('div', 'empty');
    this.#statusText = createElement('p', '');
    this.#statusText.setAttribute('role', 'status');
    this.#retry = textButton('button-line', LIBRARY_TEXTS.tryAgain);
    this.#retry.addEventListener('click', () => {
      this.#loaded = this.#load();
    });
    this.#status.append(this.#statusText, this.#retry);

    this.#signInButton = textButton('button-gold', PAGE_TEXTS.signInToStart);
    this.#signInButton.setAttribute('aria-haspopup', 'dialog');
    this.#signInButton.addEventListener('click', () => {
      this.#openSignIn(this.#signInButton, 'library', null);
    });

    this.#avatar = createElement('span', 'avatar');
    this.#who = createElement('span', 'who');
    this.account = createButton('account', LIBRARY_TEXTS.account);
    this.account.append(this.#avatar, this.#who, libraryIcon('chevron-down'));

    const input = createElement('input');
    input.type = 'file';
    input.accept = tools.fileTypes;
    input.hidden = true;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) {
        this.#upload(file, null).catch(reportError);
      }
    });
    // A wide file button of design 2.8 below the card of the AI, with its help line in it.
    this.#uploadButton = createButton('file-button upload-wide', '');
    const uploadText = createElement('span', 'upload-text');
    uploadText.append(
      createElement('span', '', LIBRARY_TEXTS.upload),
      createElement('small', '', PAGE_TEXTS.uploadHelp),
    );
    this.#uploadButton.append(
      libraryIcon('upload', 'file-icon'),
      uploadText,
      tools.icon('chevron', 'chevron'),
    );
    this.#uploadButton.addEventListener('click', () => {
      input.click();
    });

    this.#search = createElement('div', 'search');
    this.#searchInput = createElement('input', 'text-input');
    this.#searchInput.type = 'search';
    this.#searchInput.placeholder = LIBRARY_TEXTS.search;
    this.#searchInput.setAttribute('aria-label', LIBRARY_TEXTS.search);
    this.#searchInput.autocomplete = 'off';
    this.#searchInput.addEventListener('input', () => {
      this.#query = this.#searchInput.value.trim().toLowerCase();
      this.#renderRows();
    });
    this.#searchInput.addEventListener('keydown', (event) => {
      // The page does not get the keys of the text field. Escape clears a search text first.
      event.stopPropagation();
      if (event.key === 'Escape' && this.#searchInput.value) {
        event.preventDefault();
        this.#searchInput.value = '';
        this.#query = '';
        this.#renderRows();
      }
    });
    this.#search.append(libraryIcon('search'), this.#searchInput);

    this.#list = createElement('ul', 'list');
    this.#list.setAttribute('aria-label', 'Library');
    this.#empty = createElement('div', 'empty');
    this.#empty.append(
      tools.icon('music'),
      createElement('p', 'strong', LIBRARY_TEXTS.empty),
      createElement('p', '', LIBRARY_TEXTS.emptyHelp),
    );
    this.#noMatch = createElement('p', 'no-match');
    this.#noMatch.setAttribute('role', 'status');

    this.#count = createElement('span', 'count');
    this.createPage = new CreatePage(host, {
      status: this.#status,
      signIn: this.#signInButton,
      upload: [this.#uploadButton, input],
      search: this.#search,
      list: this.#list,
      empty: this.#empty,
      noMatch: this.#noMatch,
      statusLine: this.#statusLine.element,
      count: this.#count,
    });

    this.#rowMenu = new Menu('');
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.share,
      () => {
        this.#share();
      },
      libraryIcon('share'),
    );
    // The score editor gives the change with AI and the versions, so "Edit" of the row opens them.
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.rename,
      () => {
        const piece = this.#menuPiece;
        const opener = piece ? this.#moreButton(piece.id) : null;
        if (piece && opener) {
          this.#detailsDialog.show(piece, opener);
        }
      },
      libraryIcon('rename'),
    );
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.download,
      () => {
        this.#download();
      },
      libraryIcon('download'),
    );
    this.#rowMenu.addSeparator();
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.delete,
      () => {
        this.#delete().catch(reportError);
      },
      libraryIcon('delete'),
      true,
    );

    const account = this.account;
    this.#accountMenu = new Menu(LIBRARY_TEXTS.account);
    this.#accountHead = createElement('span', '');
    this.#accountEmail = createElement('small', '');
    this.#accountMenu.addHead(this.#accountHead, this.#accountEmail);
    this.#accountMenu.addItem(LIBRARY_TEXTS.publicName, () => {
      this.#nameInput.value = this.#user?.publicName ?? '';
      this.#nameDialog.show(account);
    });
    this.#accountMenu.addItem(LIBRARY_TEXTS.aiKeys, () => {
      this.#withScreens((screens) => {
        screens.keys.show(account);
      });
    });
    this.#accountMenu.addItem(LIBRARY_TEXTS.signOut, () => {
      this.#signOut().catch(reportError);
    });
    this.#accountMenu.addSeparator();
    this.#accountMenu.addItem(
      LIBRARY_TEXTS.deleteAccount,
      () => {
        this.#deleteAccount(account).catch(reportError);
      },
      null,
      true,
    );
    this.#accountMenu.attach(account);

    this.#deleteDialog = new ConfirmDialog(
      tools,
      'delete-dialog',
      LIBRARY_TEXTS.delete,
      LIBRARY_TEXTS.delete,
    );
    this.#deleteAccountDialog = new ConfirmDialog(
      tools,
      'delete-account-dialog',
      LIBRARY_TEXTS.deleteAccount,
      LIBRARY_TEXTS.deleteAccount,
    );
    this.#shareDialog = new ShareDialog(tools, {
      onUpdate: (piece, update) => this.#update(piece, update),
      onImage: (piece) => this.#makeImage(piece),
      onName: (name) => this.#saveName(name),
    });
    this.#detailsDialog = new DetailsDialog(tools, (piece, title, composer) =>
      this.#saveDetails(piece, title, composer),
    );
    this.#reportDialog = new ReportDialog(tools, (piece, reason) => this.#report(piece, reason));
    const name = nameField('account-name', (value) => this.#saveName(value));
    this.#nameInput = name.input;
    const nameDialog = libraryDialog(tools, 'name-dialog', LIBRARY_TEXTS.publicName, name.element);
    this.#nameDialog = {
      show: (opener) => {
        nameDialog.show(opener);
      },
    };
    document.body.append(
      this.#deleteDialog.element,
      this.#deleteAccountDialog.element,
      this.#shareDialog.element,
      this.#detailsDialog.element,
      this.#reportDialog.element,
      nameDialog.element,
    );

    this.#discover = new DiscoverPanel(host, {
      play: (piece) => this.#playShared(piece),
      copyLink: (piece) => {
        this.#copyLink(piece.id, piece.title, this.#discover.status);
      },
      report: (piece, opener) => {
        this.#askReport(piece, opener);
      },
      canReport: (piece) => !this.#pieces.some((own) => own.id === piece.id),
    });
    this.discoverPage = new DiscoverPage(host, this.#discover);

    document.addEventListener(PIECE_EVENT, (event) => {
      // SAFETY: the agent tools dispatch this event with a `PieceSummary` (design 12.6).
      this.#showPiece((event as CustomEvent<PieceSummary>).detail);
    });
    this.#loaded = this.#load();
  }

  /** True while the score editor holds a changed draft (design 11.7, 12.5). */
  get editing(): boolean {
    return this.#editor?.changed ?? false;
  }

  showCurrent(id: string | null): void {
    this.#current = id;
    for (const [rowId, item] of this.#rows) {
      const row = item.querySelector<HTMLElement>('.demo');
      if (row) {
        setAttribute(row, 'aria-current', String(rowId === id));
      }
    }
    const row = id === null ? undefined : this.#rows.get(id);
    this.#discover.showCurrent(id, this.#view === 'discover' || !row);
    this.discoverPage.show();
  }

  showView(view: 'discover' | 'library'): void {
    this.#view = view;
    if (view === 'discover') {
      this.#discover.show();
      this.discoverPage.show();
    } else if (this.#state === 'signed-in') {
      this.#loadForm(false);
    }
    this.showCurrent(this.#current);
  }

  /** Checks the size before a sign-in so that nobody signs in for a file above the limit (design 10.2). */
  saveFile(file: File, checked: CheckedFile | null, opener: HTMLElement): void {
    if (file.size > LIMITS.uploadBytes) {
      this.#host.showSaveError(LIBRARY_TEXTS.uploadTooLarge);
      return;
    }
    const save = async (): Promise<void> => {
      const id = await this.#upload(file, checked);
      if (id !== null) {
        this.#host.showSavedFile();
        this.#rows.get(id)?.querySelector<HTMLElement>('.demo')?.focus();
      }
    };
    this.#loaded
      .then(async () => {
        if (this.#state === 'signed-out') {
          this.#saveLater = { file, checked };
          this.#openSignIn(opener, 'save', () => {
            save().catch(reportError);
          });
          return;
        }
        await save();
      })
      .catch(reportError);
  }

  async #saveKept(file: File): Promise<void> {
    const id = await this.#upload(file, null);
    if (id !== null) {
      this.#host.showSavedFile();
      this.#rows.get(id)?.querySelector<HTMLElement>('.demo')?.focus();
    }
  }

  editPiece(id: string): void {
    this.#loaded
      .then(() => {
        const piece = this.#pieces.find((item) => item.id === id);
        if (piece) {
          this.#withScreens((screens) => {
            screens.editor.edit(piece).catch(reportError);
          });
        }
      })
      .catch(reportError);
  }

  #withScreens(action: (screens: EditorScreens) => void): void {
    if (!this.#screens) {
      const context = this.#editorContext();
      const load = this.#host.loadEditor().then((module) => {
        const editor = new module.ScoreEditor(context);
        this.#editor = editor;
        return {
          editor,
          generate: new module.GenerateForm(context),
          keys: new module.KeysDialog(context),
        };
      });
      load.catch((error: Error) => {
        this.#screens = null;
        console.error(error);
        this.#host.showMessage(LIBRARY_TEXTS.serverFailed);
      });
      this.#screens = load;
    }
    this.#screens.then(action).catch(() => undefined);
  }

  #showGenerate(): void {
    this.#host.pages.showPage('create');
    if (this.#state === 'signed-in') {
      this.#loadForm(true);
    }
  }

  #loadForm(focus: boolean): void {
    this.#withScreens((screens) => {
      const { aiSlot } = this.createPage;
      if (screens.generate.element.parentElement !== aiSlot) {
        aiSlot.replaceChildren(screens.generate.element);
      }
      screens.generate.show(focus);
    });
  }

  #editorContext(): EditorContext {
    return {
      host: this.#host,
      aiState: async (): Promise<AiState> => {
        const known = this.#config;
        const [config, me] = await Promise.all([known ? known : getConfig(), getMe()]);
        return { config, keys: me.keys, freeLeft: me.freeLeft };
      },
      showPiece: async (piece, play) => {
        const bytes = await this.#attempt(pieceMidi(piece.id), LIBRARY_TEXTS.serverFailed);
        return bytes ? this.#host.openPiece(libraryPiece(piece, bytes, null), play) : false;
      },
      onPiece: (piece) => {
        this.#replace(piece);
      },
      onNewPiece: (piece) => {
        this.#pieces = newestFirst([piece, ...this.#pieces.filter((p) => p.id !== piece.id)]);
        this.#clearSearch();
        this.#renderRows();
        // The user sees where the new music is before the piece plays on the stage.
        this.#host.showLibrary();
        this.#statusLine.show(aiMadeText(piece.title));
        this.#play(piece).catch(reportError);
      },
      onFailure: (error) => {
        this.#fail(error, LIBRARY_TEXTS.serverFailed);
      },
      openKeys: (opener) => {
        this.#withScreens((screens) => {
          screens.keys.show(opener);
        });
      },
    };
  }

  openSignIn(opener: HTMLElement): void {
    if (this.#state === 'failed') {
      this.#loaded = this.#load();
    }
    this.#loaded
      .then(() => {
        if (this.#state === 'signed-out') {
          this.#openSignIn(opener, 'library', null);
        } else if (this.#state === 'failed') {
          this.#host.showMessage(LIBRARY_TEXTS.serverFailed);
        }
      })
      .catch(reportError);
  }

  showSignInError(): void {
    this.#host.showMessage(LIBRARY_TEXTS.signInFailed);
  }

  async #load(): Promise<void> {
    this.#show('loading');
    const loaded = await Promise.all([getConfig(), getMe()])
      .then(async ([config, me]) => {
        const pieces = me.user ? await listPieces() : [];
        return { config, user: me.user, pieces };
      })
      .catch((error: Error) => {
        console.error(error);
        return null;
      });
    const intent = this.#firstLoad ? takeIntent() : null;
    // Each first load removes a kept file, also after a sign-in that did not finish.
    const kept = this.#firstLoad ? takeFile() : null;
    this.#firstLoad = false;
    if (!loaded) {
      this.#show('failed');
      return;
    }
    this.#config = loaded.config;
    this.#user = loaded.user;
    this.#pieces = newestFirst(loaded.pieces);
    this.#show(loaded.user ? 'signed-in' : 'signed-out');
    tellSession(Boolean(loaded.user));
    if (loaded.user && intent === 'make') {
      this.#showGenerate();
    } else if (loaded.user && intent === 'save' && kept) {
      this.#saveKept(kept).catch(reportError);
    } else if (loaded.user && intent === 'save') {
      // The line stands in the library, below "Upload a MIDI file", which is the next step of the
      // user.
      this.#statusLine.keep(LIBRARY_TEXTS.signedInUploadAgain);
    }
  }

  async #attempt<T>(request: Promise<T>, fallback: string): Promise<T | null> {
    return request.catch((error: Error) => {
      this.#fail(error, fallback);
      return null;
    });
  }

  #show(state: PanelState): void {
    this.#state = state;
    const signedIn = state === 'signed-in';
    let view: CreateView = 'status';
    if (state === 'signed-in' || state === 'signed-out') {
      view = state;
    }
    this.createPage.show(view);
    setText(
      this.#statusText,
      state === 'failed' ? LIBRARY_TEXTS.loadFailed : LIBRARY_TEXTS.loading,
    );
    this.#retry.hidden = state !== 'failed';
    this.account.hidden = !signedIn;
    const user = this.#user;
    if (signedIn && user) {
      setText(this.#avatar, [...user.name.trim()][0]?.toUpperCase() ?? '');
      setText(this.#who, user.name);
      setAttribute(this.account, 'aria-label', accountText(user.name));
      setText(this.#accountHead, user.name);
      setText(this.#accountEmail, user.email);
    }
    this.#renderRows();
    if (signedIn && this.#view === 'library') {
      this.#loadForm(false);
    }
  }

  #clearSearch(): void {
    this.#searchInput.value = '';
    this.#query = '';
  }

  #renderRows(): void {
    const signedIn = this.#state === 'signed-in';
    const query = this.#query;
    const items: HTMLLIElement[] = [];
    const now = new Date();
    this.#rows.clear();
    if (signedIn) {
      for (const piece of this.#pieces) {
        const text = `${piece.title}\n${piece.composer}`.toLowerCase();
        if (query && !text.includes(query)) {
          continue;
        }
        const item = this.#createRow(piece, now);
        this.#rows.set(piece.id, item);
        items.push(item);
      }
    }
    if (this.#uploading) {
      items.unshift(this.#uploading);
    }
    const count = this.#pieces.length;
    this.#list.replaceChildren(...items);
    this.#list.hidden = !signedIn || items.length === 0;
    this.#empty.hidden = !signedIn || count > 0 || Boolean(this.#uploading);
    this.#search.hidden = !signedIn || (count < SEARCH_MIN && !query);
    const noMatch = signedIn && count > 0 && items.length === 0;
    this.#noMatch.hidden = !noMatch;
    setText(this.#noMatch, noMatch ? noMatchText(this.#searchInput.value.trim()) : '');
    setText(this.#count, count > 0 ? countText(count, LIMITS.pieces) : '');
    this.showCurrent(this.#current);
  }

  #moreButton(id: string): HTMLElement | null {
    return this.#rows.get(id)?.querySelector<HTMLElement>('.more') ?? null;
  }

  #createRow(piece: PieceSummary, now: Date): HTMLLIElement {
    const { tools } = this.#host;
    const item = createElement('li', 'library-row');
    const state = stateText(piece);
    const changed = changedText(piece.updatedAt, now);
    const spoken = tools.spokenTime(piece.durationSec);
    const row = createButton('demo', `${piece.title}, ${state}, ${changed}, ${spoken}`);
    // A row with the focus gives Space to the page, as a row of the demo list does (design 2.4).
    row.dataset['focusKind'] = 'page';
    const play = createElement('span', 'play-mark');
    play.append(libraryIcon('play', 'fill play-icon'), libraryIcon('bars', 'bars-icon'));
    const mark = createElement('span', piece.visibility === 'public' ? 'state shared' : 'state');
    mark.append(libraryIcon(piece.visibility === 'public' ? 'globe' : 'lock'), state);
    row.append(
      play,
      createElement('span', 'name', piece.title),
      mark,
      createElement('span', 'length', tools.clockText(piece.durationSec)),
      createElement('span', 'changed', changed),
    );
    row.addEventListener('click', () => {
      this.#play(piece).catch(reportError);
    });
    const edit = createButton('row-edit', editText(piece.title));
    edit.append(libraryIcon('edit'), PAGE_TEXTS.edit);
    // The editor is a panel over the stage, and the page "Create" covers the stage (design 11.7).
    edit.addEventListener('click', () => {
      this.#host.pages.showPage('stage');
      this.editPiece(piece.id);
    });
    const more = createButton('more', moreText(piece.title));
    more.append(libraryIcon('more', 'fill'));
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
      if (this.#rowMenu.open && this.#menuPiece?.id === piece.id) {
        this.#rowMenu.close(true);
        return;
      }
      this.#menuPiece = piece;
      this.#rowMenu.element.setAttribute('aria-label', moreText(piece.title));
      this.#rowMenu.show(more);
    });
    const actions = createElement('span', 'row-actions');
    actions.append(edit, more);
    item.append(row, actions);
    return item;
  }

  async #play(piece: PieceSummary): Promise<void> {
    const host = this.#host;
    if (host.currentId === piece.id) {
      host.playCurrent();
      return;
    }
    const bytes = await this.#attempt(pieceMidi(piece.id), LIBRARY_TEXTS.serverFailed);
    if (!bytes) {
      return;
    }
    await host.openPiece(libraryPiece(piece, bytes, null), true);
  }

  async #playShared(piece: DiscoverPiece): Promise<boolean> {
    const host = this.#host;
    if (host.currentId === piece.id) {
      host.playCurrent();
      return true;
    }
    try {
      const [detail, bytes] = await Promise.all([getPiece(piece.id), pieceMidi(piece.id)]);
      const { id, title, composer, sharedBy, owner, kind } = detail;
      await host.openPiece(
        { id, title, composer, sharedBy, bytes, score: null, owner, kind, text: null },
        true,
      );
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'not-found') {
        return false;
      }
      this.#fail(
        error instanceof Error ? error : new ApiFailure('server'),
        LIBRARY_TEXTS.serverFailed,
      );
    }
    return true;
  }

  #copyLink(id: string, title: string, status: StatusLine): void {
    const { tools } = this.#host;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    tools
      .shareLink(navigator, pieceUrl(id), title, touch)
      .then((result) => {
        status.show(tools.shareStatusText(result));
      })
      .catch(reportError);
  }

  #askReport(piece: DiscoverPiece, opener: HTMLElement): void {
    this.#loaded
      .then(() => {
        if (this.#state === 'signed-out') {
          this.#openSignIn(opener, 'report', () => {
            this.#reportDialog.show(piece, opener);
          });
        } else if (this.#state === 'signed-in') {
          this.#reportDialog.show(piece, opener);
        } else {
          this.#host.showMessage(LIBRARY_TEXTS.loadFailed);
        }
      })
      .catch(reportError);
  }

  async #report(piece: ReportedPiece, reason: ReportReason): Promise<boolean> {
    const sent = reportPiece(piece.id, reason).then(() => true);
    if (!(await this.#attempt(sent, LIBRARY_TEXTS.serverFailed))) {
      return false;
    }
    this.#discover.status.show(DISCOVER_TEXTS.reported);
    return true;
  }

  async #upload(file: File, checked: CheckedFile | null): Promise<string | null> {
    const host = this.#host;
    if (this.#uploading) {
      return null;
    }
    if (file.size > LIMITS.uploadBytes) {
      host.showMessage(LIBRARY_TEXTS.uploadTooLarge);
      return null;
    }
    let ready = checked;
    if (!ready) {
      const result = await host.checkFile(file);
      if ('text' in result) {
        host.showMessage(result.text);
        return null;
      }
      ready = result.file;
    }

    const row = createElement('li', 'library-row uploading');
    const button = createButton('demo', '');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.append(
      createElement('span', 'play-mark'),
      createElement('span', 'name', uploadingText(file.name)),
      createElement('span', 'state', LIBRARY_TEXTS.private),
    );
    row.append(button);
    this.#uploading = row;
    this.#clearSearch();
    this.#renderRows();
    const upload = { fileName: file.name, midi: base64Text(ready.bytes) };
    const piece = await this.#attempt(uploadPiece(upload), LIBRARY_TEXTS.uploadFailed);
    this.#uploading = null;
    if (!piece) {
      this.#renderRows();
      return null;
    }
    this.#pieces = newestFirst([piece, ...this.#pieces.filter((p) => p.id !== piece.id)]);
    this.#renderRows();
    await host.openPiece(libraryPiece(piece, ready.bytes, ready), true);
    return piece.id;
  }

  #showPiece(piece: PieceSummary): void {
    if (this.#state !== 'signed-in') {
      return;
    }
    this.#pieces = newestFirst([piece, ...this.#pieces.filter((p) => p.id !== piece.id)]);
    this.#discover.markStale();
    this.#renderRows();
  }

  #replace(piece: PieceSummary): void {
    this.#pieces = newestFirst(this.#pieces.map((p) => (p.id === piece.id ? piece : p)));
    this.#discover.markStale();
    this.#renderRows();
  }

  async #saveDetails(piece: PieceSummary, title: string, composer: string): Promise<boolean> {
    if (title === piece.title && composer === piece.composer) {
      return true;
    }
    const changed = await this.#attempt(
      updatePiece(piece.id, { title, composer }),
      LIBRARY_TEXTS.serverFailed,
    );
    if (!changed) {
      return false;
    }
    this.#replace(changed);
    this.#host.renamePiece(changed.id, changed.title, changed.composer);
    return true;
  }

  #download(): void {
    const piece = this.#menuPiece;
    if (!piece) {
      return;
    }
    const link = createElement('a');
    link.href = midiUrl(piece.id);
    link.download = '';
    link.click();
  }

  async #delete(): Promise<void> {
    const piece = this.#menuPiece;
    const opener = piece ? this.#moreButton(piece.id) : null;
    if (!piece || !opener) {
      return;
    }
    if (!(await this.#deleteDialog.ask(deleteText(piece.title), opener))) {
      return;
    }
    const deleted = deletePiece(piece.id).then(() => true);
    if (!(await this.#attempt(deleted, LIBRARY_TEXTS.serverFailed))) {
      return;
    }
    const index = this.#pieces.indexOf(piece);
    this.#pieces = this.#pieces.filter((p) => p.id !== piece.id);
    this.#discover.markStale();
    this.#renderRows();
    this.#host.unlinkPiece(piece.id);
    // The focus goes to the row that took the place of the deleted row, else to the upload.
    const next = this.#pieces[Math.min(index, this.#pieces.length - 1)];
    const row = next ? this.#rows.get(next.id)?.querySelector<HTMLElement>('.demo') : null;
    (row ?? this.#uploadButton).focus();
  }

  #share(): void {
    const piece = this.#menuPiece;
    const opener = piece ? this.#moreButton(piece.id) : null;
    if (piece && opener) {
      this.#shareDialog.show(piece, this.#user?.publicName ?? null, opener);
    }
  }

  async #update(piece: PieceSummary, update: PieceUpdate): Promise<PieceSummary | null> {
    const changed = await this.#attempt(updatePiece(piece.id, update), LIBRARY_TEXTS.serverFailed);
    if (changed) {
      this.#replace(changed);
    }
    return changed;
  }

  async #makeImage(piece: PieceSummary): Promise<Blob | null> {
    const host = this.#host;
    if (host.currentId !== piece.id) {
      const bytes = await this.#attempt(pieceMidi(piece.id), LIBRARY_TEXTS.serverFailed);
      if (!bytes || !(await host.openPiece(libraryPiece(piece, bytes, null), false))) {
        return null;
      }
    }
    const lines = { title: piece.title, composer: piece.composer };
    const made = shareImage(host.captureStage(), lines, host.tools.marks).then(async (image) => {
      await putShareImage(piece.id, image);
      return image;
    });
    const image = await this.#attempt(made, LIBRARY_TEXTS.serverFailed);
    const stored = this.#pieces.find((p) => p.id === piece.id);
    if (image && stored) {
      this.#replace({ ...stored, hasShareImage: true });
    }
    return image;
  }

  async #saveName(name: string | null): Promise<boolean> {
    if (name === (this.#user?.publicName ?? null)) {
      return false;
    }
    const me = await this.#attempt(updateMe({ publicName: name }), LIBRARY_TEXTS.serverFailed);
    if (!me) {
      return false;
    }
    this.#user = me.user;
    this.#discover.markStale();
    return true;
  }

  #openSignIn(opener: HTMLElement, intent: SignInIntent, then: (() => void) | null): void {
    const config = this.#config;
    if (!config) {
      return;
    }
    if (!this.#signInDialog) {
      const dialog = new SignInDialog(this.#host.tools, config, {
        onProvider: (provider) => this.#signInAt(provider),
        onDevUser: (user) => this.#devSignIn(user),
      });
      document.body.append(dialog.element);
      this.#signInDialog = dialog;
    }
    this.#signInIntent = intent;
    this.#afterSignIn = then;
    const save = intent === 'save';
    if (!save) {
      this.#saveLater = null;
    }
    this.#signInDialog.show(
      opener,
      SIGN_IN_REASONS[intent],
      save ? LIBRARY_TEXTS.signInKeepsFile : null,
    );
  }

  async #signInAt(provider: AuthProvider): Promise<void> {
    keepIntent(this.#signInIntent);
    const later = this.#saveLater;
    if (later) {
      const bytes = later.checked?.bytes ?? new Uint8Array(await later.file.arrayBuffer());
      keepFile(later.file.name, base64Text(bytes));
    }
    const left = signIn(provider).then(() => true);
    if (!(await this.#attempt(left, LIBRARY_TEXTS.serverFailed))) {
      takeIntent();
      takeFile();
      return;
    }
    // The page leaves now. The buttons stay off until then.
    await new Promise((resolve) => {
      setTimeout(resolve, LEAVE_WAIT_MS);
    });
  }

  async #devSignIn(user: DevUser): Promise<void> {
    const done = devSignIn(user).then(() => true);
    if (!(await this.#attempt(done, LIBRARY_TEXTS.serverFailed))) {
      return;
    }
    const then = this.#afterSignIn;
    this.#afterSignIn = null;
    this.#signInDialog?.close();
    this.#loaded = this.#load();
    await this.#loaded;
    if (this.#state !== 'signed-in') {
      return;
    }
    if (then) {
      then();
    } else {
      // "Sign in" of the nav hides after the sign-in, so its focus goes to the account button.
      this.account.focus();
    }
  }

  async #signOut(): Promise<void> {
    const done = signOut().then(() => true);
    if (!(await this.#attempt(done, LIBRARY_TEXTS.serverFailed))) {
      return;
    }
    this.#endSession();
    this.#signInButton.focus();
  }

  async #deleteAccount(opener: HTMLElement): Promise<void> {
    if (!(await this.#deleteAccountDialog.ask(LIBRARY_TEXTS.deleteAccountText, opener))) {
      return;
    }
    const done = deleteMe().then(() => true);
    if (!(await this.#attempt(done, LIBRARY_TEXTS.serverFailed))) {
      return;
    }
    const current = this.#current;
    if (current !== null && this.#pieces.some((piece) => piece.id === current)) {
      this.#host.unlinkPiece(current);
    }
    this.#discover.markStale();
    this.#endSession();
    this.#signInButton.focus();
  }

  #endSession(): void {
    this.#user = null;
    this.#pieces = [];
    this.#clearSearch();
    this.#rowMenu.close(false);
    this.#accountMenu.close(false);
    this.#show('signed-out');
    tellSession(false);
  }

  #fail(error: Error, fallback: string): void {
    if (!(error instanceof ApiFailure)) {
      console.error(error);
      this.#host.showMessage(LIBRARY_TEXTS.serverFailed);
      return;
    }
    const texts: Partial<Record<ApiFailure['code'], string>> = {
      network: fallback,
      limit: LIBRARY_TEXTS.full,
      'too-large': LIBRARY_TEXTS.uploadTooLarge,
      'signed-out': LIBRARY_TEXTS.sessionEnded,
    };
    if (error.code === 'file' && error.fileError) {
      this.#host.showMessage(this.#host.tools.fileErrorText(error.fileError));
    } else {
      this.#host.showMessage(texts[error.code] ?? LIBRARY_TEXTS.serverFailed);
    }
    if (error.code === 'signed-out') {
      this.#endSession();
    }
  }
}
