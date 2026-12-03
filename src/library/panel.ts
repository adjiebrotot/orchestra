import { createButton, createElement, setAttribute, setText } from '../ui/dom.ts';
import { LIMITS, PIECE_EVENT, SESSION_EVENT } from './api.ts';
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
} from './api.ts';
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
import type { ChangeDialog, GenerateForm, KeysDialog, ScoreEditor } from './editor/editor.ts';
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
  aiChangedText,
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
 * The time that the sign-in buttons stay off after the page starts to leave for a provider, in
 * milliseconds. A page that comes back from the history shows them on again.
 */
const LEAVE_WAIT_MS = 10_000;

/** The line of the sign-in dialog for each intent (design 10.2). */
const SIGN_IN_REASONS: Readonly<Record<SignInIntent, string>> = {
  library: LIBRARY_TEXTS.signInIntro,
  make: LIBRARY_TEXTS.signInToMake,
  save: LIBRARY_TEXTS.signInToSave,
  report: LIBRARY_TEXTS.signInToReport,
};

/** The state of the panel: the load, a failed load, or the library of a user or of nobody. */
type PanelState = 'loading' | 'failed' | 'signed-out' | 'signed-in';

/** The screens of the chunk `editor` (design 10.10, 11.9). */
interface EditorScreens {
  readonly editor: ScoreEditor;
  readonly generate: GenerateForm;
  readonly change: ChangeDialog;
  readonly keys: KeysDialog;
}

/**
 * Gives the state of a piece for its row (design 10.2): "Private", "Public", or "In Discover" for
 * a public piece that the list "Discover" shows.
 *
 * @param piece The piece.
 * @returns The text.
 */
function stateText(piece: PieceSummary): string {
  if (piece.visibility !== 'public') {
    return LIBRARY_TEXTS.private;
  }
  return piece.listed ? LIBRARY_TEXTS.inDiscover : LIBRARY_TEXTS.public;
}

/**
 * Gives the link of a piece on the origin of the page (design 10.3).
 *
 * @param id The id of the piece.
 * @returns The address.
 */
function pieceUrl(id: string): string {
  return new URL(`/m/${id}`, window.location.href).href;
}

/**
 * Gives a piece of the user for the stage (design 10.2).
 *
 * @param piece The piece.
 * @param bytes The MIDI bytes of the head.
 * @param score The score of the bytes when the page built it already, or `null`.
 * @returns The piece for `LibraryHost.openPiece()`.
 */
function libraryPiece(
  piece: PieceSummary,
  bytes: Uint8Array,
  score: CheckedScore | null,
): LibraryPiece {
  const { id, title, composer, kind } = piece;
  return { id, title, composer, sharedBy: null, bytes, score, owner: true, kind, text: null };
}

/**
 * Orders the pieces with the newest change first, as the list of the server (design 10.6).
 *
 * @param pieces The pieces.
 * @returns The ordered pieces.
 */
function newestFirst(pieces: readonly PieceSummary[]): PieceSummary[] {
  return pieces.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Dispatches the session event of the page (design 12.6), which the agent tools follow.
 *
 * @param signedIn True while a user is signed in.
 */
function tellSession(signedIn: boolean): void {
  const detail: SessionChange = { signedIn };
  document.dispatchEvent(new CustomEvent(SESSION_EVENT, { detail }));
}

/**
 * The library of the user and its controls (design 10.2). The panel lays them out on the page
 * "Create": a user with no session sees what Create does and "Sign in to start", and a user sees
 * the form "Make music with AI", "Upload a MIDI file", and the rows of the pieces. The account
 * button with its menu, or "Sign in", stands in the top nav. The panel also makes the list
 * "Discover", and gives it the sign-in and the stage. It reads the session when the chunk loads,
 * at the first show of a page (10.10).
 */
export class LibraryPanel {
  /** The page "Create" of the top nav, which holds the library (design 2.3). */
  readonly createPage: CreatePage;
  /** The account button, or "Sign in" for a user with no session, for the top nav (design 2.3). */
  readonly account: HTMLElement;
  /** The list "Discover", which the tab "Music" shows in its own slot. */
  readonly discover: DiscoverPanel;
  /** The page "Discover" of the top nav, which holds {@link LibraryPanel.discover} (design 2.3). */
  readonly discoverPage: DiscoverPage;
  readonly #host: LibraryHost;
  /** The load state, and the failure with its "Try again". */
  readonly #status: HTMLElement;
  readonly #statusText: HTMLElement;
  readonly #retry: HTMLButtonElement;
  /** The button "Sign in to start" of the page "Create". */
  readonly #signInButton: HTMLButtonElement;
  /** The button "Sign in" of the top nav. */
  readonly #navSignIn: HTMLButtonElement;
  readonly #account: HTMLButtonElement;
  readonly #avatar: HTMLElement;
  readonly #who: HTMLElement;
  readonly #uploadButton: HTMLButtonElement;
  readonly #search: HTMLElement;
  readonly #searchInput: HTMLInputElement;
  readonly #list: HTMLUListElement;
  readonly #empty: HTMLElement;
  readonly #noMatch: HTMLElement;
  readonly #count: HTMLElement;
  /** The status line, for the result of "Copy link". */
  readonly #statusLine = new StatusLine();
  readonly #rowMenu: Menu;
  /** The item "Copy link" of the row menu, which only a public piece shows. */
  readonly #copyItem: HTMLButtonElement;
  /** The button "Change with AI", which the current row holds below its row button. */
  readonly #changeLink: HTMLButtonElement;
  readonly #accountMenu: Menu;
  readonly #accountHead: HTMLElement;
  readonly #accountEmail: HTMLElement;
  readonly #deleteDialog: ConfirmDialog;
  readonly #deleteAccountDialog: ConfirmDialog;
  readonly #shareDialog: ShareDialog;
  readonly #detailsDialog: DetailsDialog;
  readonly #reportDialog: ReportDialog;
  /** The dialog "Public name", with its text field. */
  readonly #nameDialog: { readonly show: (opener: HTMLElement) => void };
  readonly #nameInput: HTMLInputElement;
  #signInDialog: SignInDialog | null = null;
  /** The intent of the open sign-in dialog, which a sign-in at a provider keeps (10.2). */
  #signInIntent: SignInIntent = 'library';
  /**
   * The file of "Save to the library" while the sign-in dialog shows for it, or `null`. A
   * sign-in at a provider keeps it in the session storage (design 10.2).
   */
  #saveLater: { readonly file: File; readonly checked: CheckedFile | null } | null = null;
  /** The action after a sign-in that does not leave the page, or `null`. */
  #afterSignIn: (() => void) | null = null;
  /** True until the first load, which reads the kept intent of a sign-in at a provider. */
  #firstLoad = true;
  #state: PanelState = 'loading';
  /** The list of the panel that the tab "Music" shows, or showed last. */
  #view: 'discover' | 'library' = 'library';
  #config: ServerConfig | null = null;
  #user: MeUser | null = null;
  #pieces: PieceSummary[] = [];
  /** The search text of the list, in lower case, or an empty text. */
  #query = '';
  /** The row of each piece that shows, by its id. */
  readonly #rows = new Map<string, HTMLLIElement>();
  /** The piece of the open row menu, or `null`. */
  #menuPiece: PieceSummary | null = null;
  /** The row of the running upload, or `null`. */
  #uploading: HTMLLIElement | null = null;
  /** The id of the piece on the stage, or `null`. */
  #current: string | null;
  /** The end of the running load. */
  #loaded: Promise<void>;
  /** The load of the chunk `editor`, or `null` before the first use and after a failure. */
  #screens: Promise<EditorScreens> | null = null;
  /** The score editor after the load of the chunk `editor`, or `null` before it. */
  #editor: ScoreEditor | null = null;

  /**
   * Creates the panel and starts its load: the settings of the server and the user, then the list.
   *
   * @param host The parts of the app that the panel uses.
   */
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
    this.#navSignIn = textButton('nav-sign-in', LIBRARY_TEXTS.signIn);
    this.#navSignIn.setAttribute('aria-haspopup', 'dialog');
    this.#navSignIn.addEventListener('click', () => {
      this.#openSignIn(this.#navSignIn, 'library', null);
    });

    this.#avatar = createElement('span', 'avatar');
    this.#who = createElement('span', 'who');
    this.#account = createButton('account', LIBRARY_TEXTS.account);
    this.#account.append(this.#avatar, this.#who, libraryIcon('chevron-down'));
    this.account = createElement('div', 'account-slot');
    this.account.append(this.#account, this.#navSignIn);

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
    this.#copyItem = this.#rowMenu.addItem(
      LIBRARY_TEXTS.copyLink,
      () => {
        const piece = this.#menuPiece;
        if (piece) {
          this.#copyLink(piece.id, piece.title, this.#statusLine);
        }
      },
      libraryIcon('link'),
    );
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.changeWithAi,
      () => {
        const piece = this.#menuPiece;
        const opener = piece ? this.#moreButton(piece.id) : null;
        if (piece && opener) {
          this.#changeWithAi(piece, opener);
        }
      },
      tools.icon('sparkle'),
    );
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.editScore,
      () => {
        const piece = this.#menuPiece;
        if (piece) {
          this.#host.closeSheet();
          this.editPiece(piece.id);
        }
      },
      libraryIcon('edit'),
    );
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.versions,
      () => {
        const piece = this.#menuPiece;
        if (piece) {
          this.#host.closeSheet();
          this.editPiece(piece.id, true);
        }
      },
      libraryIcon('versions'),
    );

    // "Change with AI" stands below the current row: the action of the piece that plays, as
    // "Save to the library" stands below the row of a file of the device.
    this.#changeLink = createButton('text-link row-action', '');
    this.#changeLink.textContent = LIBRARY_TEXTS.changeWithAi;
    this.#changeLink.setAttribute('aria-haspopup', 'dialog');
    this.#changeLink.addEventListener('click', () => {
      const piece = this.#pieces.find((item) => item.id === this.#current);
      if (piece) {
        this.#changeWithAi(piece, this.#changeLink);
      }
    });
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

    const account = this.#account;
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

    this.discover = new DiscoverPanel(host, {
      play: (piece) => this.#playShared(piece),
      copyLink: (piece) => {
        this.#copyLink(piece.id, piece.title, this.discover.status);
      },
      report: (piece, opener) => {
        this.#askReport(piece, opener);
      },
      canReport: (piece) => !this.#pieces.some((own) => own.id === piece.id),
    });
    this.discoverPage = new DiscoverPage(host, this.discover);

    document.addEventListener(PIECE_EVENT, (event) => {
      // SAFETY: the agent tools dispatch this event with a `PieceSummary` (design 12.6).
      this.#showPiece((event as CustomEvent<PieceSummary>).detail);
    });
    this.#loaded = this.#load();
  }

  /**
   * True while the score editor holds a changed draft (design 11.7). A tool of an agent that
   * replaces the piece then gives `busy` (12.5).
   */
  get editing(): boolean {
    return this.#editor?.changed ?? false;
  }

  /**
   * Marks the row of the piece on the stage in the library and in "Discover", and gives it the
   * level meter (design 10.2). A piece in both lists shows the meter in the list that the tab
   * shows.
   *
   * @param id The id of the piece of a library on the stage, or `null`.
   */
  showCurrent(id: string | null): void {
    this.#current = id;
    for (const [rowId, item] of this.#rows) {
      const row = item.querySelector<HTMLElement>('.demo');
      if (row) {
        setAttribute(row, 'aria-current', String(rowId === id));
      }
      item.classList.toggle('has-action', rowId === id);
    }
    const row = id === null ? undefined : this.#rows.get(id);
    if (row) {
      row.append(this.#changeLink);
    } else {
      this.#changeLink.remove();
    }
    this.discover.showCurrent(id, this.#view === 'discover' || !row);
    this.discoverPage.show();
  }

  /**
   * Prepares a page at its show (design 2.3): "Discover" loads its list at the first show, and
   * "Create" puts the form "Make music with AI" into its card for a user.
   *
   * @param view The list of the page: "discover" for "Discover", "library" for "Create".
   */
  showView(view: 'discover' | 'library'): void {
    this.#view = view;
    if (view === 'discover') {
      this.discover.show();
      this.discoverPage.show();
    } else if (this.#state === 'signed-in') {
      this.#loadForm(false);
    }
    this.showCurrent(this.#current);
  }

  /**
   * Uploads the file of the device that played (design 10.2, "Save to the library"). A file above
   * the upload limit gets its text at its row, before a sign-in, so that nobody signs in for a
   * file that the library cannot keep. A user with no session gets the sign-in dialog first. A
   * sign-in that does not leave the page then uploads the file. After the upload, the tab "Music"
   * shows "Library" with the new row, so that the user sees the result.
   *
   * @param file The file.
   * @param checked The bytes and the score of the file that plays now, or `null` to read the file.
   * @param opener The control of the action, which gets the focus after a dialog.
   */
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

  /**
   * Uploads the file that the session storage kept through a sign-in at a provider (design
   * 10.2), as "Save to the library" does after a sign-in that stays on the page.
   *
   * @param file The kept file.
   */
  async #saveKept(file: File): Promise<void> {
    const id = await this.#upload(file, null);
    if (id !== null) {
      this.#host.showSavedFile();
      this.#rows.get(id)?.querySelector<HTMLElement>('.demo')?.focus();
    }
  }

  /**
   * Shows the page "Create" with the focus in the form "Make music with AI" (design 2.3, 11.8). A
   * user with no session sees "Sign in to start" on the page.
   */
  makeMusic(): void {
    this.#showGenerate();
  }

  /**
   * Opens the score editor for a piece of the user (design 11.7): "Edit the score" of the row
   * menu and of the sheet music. The chunk `editor` loads at the first use.
   *
   * @param id The id of the piece.
   * @param versions True to open the tab "Versions": the item "Versions" of the row menu.
   */
  editPiece(id: string, versions = false): void {
    this.#loaded
      .then(() => {
        const piece = this.#pieces.find((item) => item.id === id);
        if (piece) {
          this.#withScreens((screens) => {
            screens.editor.edit(piece, versions).catch(reportError);
          });
        }
      })
      .catch(reportError);
  }

  /**
   * Opens the dialog "Change the music with AI" for a piece of the user (design 11.8): the
   * button below the current row, and the item of the row menu. An open score editor closes
   * first, because the change makes a new head, and a draft of the editor has the old head.
   *
   * @param piece The piece.
   * @param opener The control that opens the dialog.
   */
  #changeWithAi(piece: PieceSummary, opener: HTMLElement): void {
    this.#withScreens((screens) => {
      const show = async (): Promise<void> => {
        if (screens.editor.open && !(await screens.editor.close())) {
          return;
        }
        screens.change.show(piece, opener);
      };
      show().catch(reportError);
    });
  }

  /**
   * Runs an action with the screens of the chunk `editor`, which loads at the first use (design
   * 10.10). A failed load shows the message of a server failure, and the next use loads again.
   *
   * @param action The action.
   */
  #withScreens(action: (screens: EditorScreens) => void): void {
    if (!this.#screens) {
      const context = this.#editorContext();
      const load = this.#host.loadEditor().then((module) => {
        const editor = new module.ScoreEditor(context);
        this.#editor = editor;
        return {
          editor,
          generate: new module.GenerateForm(context),
          change: new module.ChangeDialog(context),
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

  /** Shows the page "Create", and gives the focus to the form "Make music with AI" of a user. */
  #showGenerate(): void {
    this.#host.pages.showPage('create');
    if (this.#state === 'signed-in') {
      this.#loadForm(true);
    }
  }

  /**
   * Puts the form "Make music with AI" into its card on the page "Create" (design 2.3, 11.8). The
   * chunk `editor` loads at the first call. The form then reads the AI facts.
   *
   * @param focus True to give the focus to the text field of the form.
   */
  #loadForm(focus: boolean): void {
    this.#withScreens((screens) => {
      const { aiSlot } = this.createPage;
      if (screens.generate.element.parentElement !== aiSlot) {
        aiSlot.replaceChildren(screens.generate.element);
      }
      screens.generate.show(focus);
    });
  }

  /**
   * Gives the chunk `editor` the parts of the panel that it uses (design 11.9).
   *
   * @returns The context.
   */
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
        // The user sees where the new music is, also after a start from the first screen.
        this.#host.showLibrary();
        this.#statusLine.show(aiMadeText(piece.title));
        this.#play(piece).catch(reportError);
      },
      onChangedPiece: (piece) => {
        this.#replace(piece);
        this.#host.showLibrary();
        this.#statusLine.show(aiChangedText(piece.title));
      },
      onFailure: (error, fallback) => {
        this.#fail(error, fallback);
      },
      openKeys: (opener) => {
        this.#withScreens((screens) => {
          screens.keys.show(opener);
        });
      },
    };
  }

  /** Tells the user that the sign-in at a provider did not finish (design 10.2, 10.7). */
  showSignInError(): void {
    this.#host.showMessage(LIBRARY_TEXTS.signInFailed);
  }

  /**
   * Loads the settings of the server, the user, and the list of the user. The first load after
   * the return from a provider also continues the action of the user (design 10.2).
   */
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
    tellSession(loaded.user !== null);
    if (loaded.user && intent === 'make') {
      this.#showGenerate();
    } else if (loaded.user && intent === 'save' && kept) {
      this.#saveKept(kept).catch(reportError);
    } else if (loaded.user && intent === 'save') {
      // The line stands above "Upload a MIDI file", which is the next step of the user.
      this.#statusLine.keep(LIBRARY_TEXTS.signedInUploadAgain);
    }
  }

  /**
   * Runs a request, and shows the text of its failure (design 10.2).
   *
   * @param request The request.
   * @param fallback The text of a failure with no answer.
   * @returns The result, or `null` after a failure.
   */
  async #attempt<T>(request: Promise<T>, fallback: string): Promise<T | null> {
    return request.catch((error: Error) => {
      this.#fail(error, fallback);
      return null;
    });
  }

  /**
   * Shows a state of the panel.
   *
   * @param state The state.
   */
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
    this.#account.hidden = !signedIn;
    this.#navSignIn.hidden = state !== 'signed-out';
    const user = this.#user;
    if (signedIn && user) {
      setText(this.#avatar, [...user.name.trim()][0]?.toUpperCase() ?? '');
      setText(this.#who, user.name);
      setAttribute(this.#account, 'aria-label', accountText(user.name));
      setText(this.#accountHead, user.name);
      setText(this.#accountEmail, user.email);
    }
    this.#renderRows();
    if (signedIn && this.#view === 'library') {
      this.#loadForm(false);
    }
  }

  /** Empties the search field, so that a new or changed piece shows in the list. */
  #clearSearch(): void {
    this.#searchInput.value = '';
    this.#query = '';
  }

  /**
   * Writes the rows of the pieces again, with the row of a running upload at the top. A search
   * text keeps only the pieces whose title or composer holds it.
   */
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
    this.#empty.hidden = !signedIn || count > 0 || this.#uploading !== null;
    this.#search.hidden = !signedIn || (count < SEARCH_MIN && !query);
    const noMatch = signedIn && count > 0 && items.length === 0;
    this.#noMatch.hidden = !noMatch;
    setText(this.#noMatch, noMatch ? noMatchText(this.#searchInput.value.trim()) : '');
    setText(this.#count, count > 0 ? countText(count, LIMITS.pieces) : '');
    this.showCurrent(this.#current);
  }

  /**
   * Gives the menu button of the row of a piece.
   *
   * @param id The id of the piece.
   * @returns The button, or `null` for a piece with no row.
   */
  #moreButton(id: string): HTMLElement | null {
    return this.#rows.get(id)?.querySelector<HTMLElement>('.more') ?? null;
  }

  /**
   * Creates the row of a piece (design 10.2): the row button, which plays the piece, then "Edit"
   * and the menu button. The row button shows the columns of the table of the page "Create": a
   * round play mark, the title, the state, the length, and the date of the last change.
   *
   * @param piece The piece.
   * @param now The time of now, for the date.
   * @returns The list item.
   */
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
    edit.addEventListener('click', () => {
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
      this.#copyItem.hidden = piece.visibility !== 'public';
      this.#rowMenu.element.setAttribute('aria-label', moreText(piece.title));
      this.#rowMenu.show(more);
    });
    const actions = createElement('span', 'row-actions');
    actions.append(edit, more);
    item.append(row, actions);
    return item;
  }

  /**
   * Plays a piece: a click on its row (design 10.2). The bytes come from the server, and a click
   * on the row of the piece that shows only plays it.
   *
   * @param piece The piece.
   */
  async #play(piece: PieceSummary): Promise<void> {
    const host = this.#host;
    if (host.currentId === piece.id) {
      host.closeSheet();
      host.playCurrent();
      return;
    }
    const bytes = await this.#attempt(pieceMidi(piece.id), LIBRARY_TEXTS.serverFailed);
    if (!bytes) {
      return;
    }
    await host.openPiece(libraryPiece(piece, bytes, null), true);
  }

  /**
   * Plays a piece of "Discover" (design 10.2): the piece and its bytes come in two requests at
   * the same time, as for a link.
   *
   * @param piece The piece.
   * @returns False if the piece is not public now.
   */
  async #playShared(piece: DiscoverPiece): Promise<boolean> {
    const host = this.#host;
    if (host.currentId === piece.id) {
      host.closeSheet();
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

  /**
   * Copies the link of a public piece, or opens the share sheet of a touch device (design 2.2),
   * and shows the result in a status line.
   *
   * @param id The id of the piece.
   * @param title The title of the piece.
   * @param status The status line of the list of the action.
   */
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

  /**
   * Opens the dialog "Report this music" for a piece of "Discover". A user with no session gets
   * the sign-in dialog first.
   *
   * @param piece The piece.
   * @param opener The menu button of the row.
   */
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

  /**
   * Sends a report (design 10.8).
   *
   * @param piece The piece.
   * @param reason The reason.
   * @returns True after the report.
   */
  async #report(piece: ReportedPiece, reason: ReportReason): Promise<boolean> {
    const sent = reportPiece(piece.id, reason).then(() => true);
    if (!(await this.#attempt(sent, LIBRARY_TEXTS.serverFailed))) {
      return false;
    }
    this.discover.status.show(DISCOVER_TEXTS.reported);
    return true;
  }

  /**
   * Uploads a file (design 10.2). The page checks the size and the file rules first, so that a bad
   * file costs no upload. The row "Uploading {file name}" shows during the request. Then the
   * piece plays, and its row is the current row.
   *
   * @param file The file.
   * @param checked The bytes and the score of the file, or `null` to read the file.
   * @returns The id of the new piece, or `null` when the file did not upload.
   */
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

  /**
   * Shows a piece that an agent added or changed (design 12.6): a new row, or the new state of its
   * row. A signed-out panel shows no row.
   *
   * @param piece The piece.
   */
  #showPiece(piece: PieceSummary): void {
    if (this.#state !== 'signed-in') {
      return;
    }
    this.#pieces = newestFirst([piece, ...this.#pieces.filter((p) => p.id !== piece.id)]);
    this.discover.markStale();
    this.#renderRows();
  }

  /**
   * Replaces a piece of the list with its changed copy from the server. The list "Discover" can
   * show the piece, so it loads again at its next show.
   *
   * @param piece The changed piece.
   */
  #replace(piece: PieceSummary): void {
    this.#pieces = newestFirst(this.#pieces.map((p) => (p.id === piece.id ? piece : p)));
    this.discover.markStale();
    this.#renderRows();
  }

  /**
   * Saves the title and the composer of a piece: the dialog "Rename" (design 10.2).
   *
   * @param piece The piece.
   * @param title The new title.
   * @param composer The new composer, or an empty text.
   * @returns True after the save.
   */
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

  /** Downloads the MIDI file of the piece of the row menu. The server names the file. */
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

  /** Asks, then deletes the piece of the row menu with each version. */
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
    this.discover.markStale();
    this.#renderRows();
    this.#host.unlinkPiece(piece.id);
    // The focus goes to the row that took the place of the deleted row, else to the upload.
    const next = this.#pieces[Math.min(index, this.#pieces.length - 1)];
    const row = next ? this.#rows.get(next.id)?.querySelector<HTMLElement>('.demo') : null;
    (row ?? this.#uploadButton).focus();
  }

  /** Opens the dialog "Share" for the piece of the row menu. */
  #share(): void {
    const piece = this.#menuPiece;
    const opener = piece ? this.#moreButton(piece.id) : null;
    if (piece && opener) {
      this.#shareDialog.show(piece, this.#user?.publicName ?? null, opener);
    }
  }

  /**
   * Changes the visibility of a piece, or its place in "Discover" (design 10.2).
   *
   * @param piece The piece.
   * @param update The changed fields.
   * @returns The changed piece, or `null` after a failure.
   */
  async #update(piece: PieceSummary, update: PieceUpdate): Promise<PieceSummary | null> {
    const changed = await this.#attempt(updatePiece(piece.id, update), LIBRARY_TEXTS.serverFailed);
    if (changed) {
      this.#replace(changed);
    }
    return changed;
  }

  /**
   * Makes the share image of a piece from the current view of the stage, and stores it (design
   * 10.4). A piece that the stage does not show opens on the stage first, with no play.
   *
   * @param piece The piece.
   * @returns The image, or `null` after a failure.
   */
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

  /**
   * Saves the public name of the user (design 10.2).
   *
   * @param name The name, or `null` for none.
   * @returns True after a save. False for the same name and after a failure.
   */
  async #saveName(name: string | null): Promise<boolean> {
    if (name === (this.#user?.publicName ?? null)) {
      return false;
    }
    const me = await this.#attempt(updateMe({ publicName: name }), LIBRARY_TEXTS.serverFailed);
    if (!me) {
      return false;
    }
    this.#user = me.user;
    this.discover.markStale();
    return true;
  }

  /**
   * Opens the sign-in dialog. The dialog needs the settings of the server, so it is made at the
   * first use.
   *
   * @param opener The control that opens it.
   * @param intent What the user wanted to do. The dialog tells it, and the return from a provider
   *   continues it.
   * @param then The action after a sign-in that does not leave the page, or `null`.
   */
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

  /**
   * Sends the browser to a provider (design 10.7). The session storage keeps the intent of the
   * user for the return, and the file of "Save to the library".
   *
   * @param provider The provider.
   */
  async #signInAt(provider: AuthProvider): Promise<void> {
    keepIntent(this.#signInIntent);
    const later = this.#saveLater;
    if (later) {
      const bytes = later.checked?.bytes ?? new Uint8Array(await later.file.arrayBuffer());
      keepFile(later.file.name, base64Text(bytes));
    }
    const left = signIn(provider, window).then(() => true);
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

  /**
   * Signs in a dev user, loads the library, and continues the action of the user (design 10.7).
   *
   * @param user The dev user.
   */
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
      this.#account.focus();
    }
  }

  /** Ends the session, and shows the signed-out library. */
  async #signOut(): Promise<void> {
    const done = signOut().then(() => true);
    if (!(await this.#attempt(done, LIBRARY_TEXTS.serverFailed))) {
      return;
    }
    this.#endSession();
    this.#signInButton.focus();
  }

  /**
   * Asks, then deletes the account with each piece (design 10.2, 10.9).
   *
   * @param opener The account button.
   */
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
    this.discover.markStale();
    this.#endSession();
    this.#signInButton.focus();
  }

  /** Forgets the user and the pieces, and shows the signed-out library. */
  #endSession(): void {
    this.#user = null;
    this.#pieces = [];
    this.#clearSearch();
    this.#rowMenu.close(false);
    this.#accountMenu.close(false);
    this.#show('signed-out');
    tellSession(false);
  }

  /**
   * Shows the text of a failed request (design 10.2): an ended session shows the signed-out
   * library, and each other code has its text.
   *
   * @param error The error.
   * @param fallback The text of a failure with no answer.
   */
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
