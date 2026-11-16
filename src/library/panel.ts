import { createButton, createElement, setAttribute, setText } from '../ui/dom.ts';
import { LIMITS, PIECE_EVENT, SESSION_EVENT } from './api.ts';
import type {
  AuthProvider,
  DevUser,
  SessionChange,
  MeUser,
  PieceSummary,
  ServerConfig,
  Visibility,
} from './api.ts';
import { devSignIn, signIn, signOut } from './auth-client.ts';
import {
  ApiFailure,
  base64Text,
  deleteMe,
  deletePiece,
  getConfig,
  getMe,
  listPieces,
  midiUrl,
  pieceMidi,
  putShareImage,
  updateMe,
  updatePiece,
  uploadPiece,
} from './client.ts';
import {
  ConfirmDialog,
  ShareDialog,
  SignInDialog,
  libraryDialog,
  nameField,
  textButton,
} from './dialogs.ts';
import type { AiState, EditorContext } from './editor/context.ts';
import type { GenerateDialog, KeysDialog, ScoreEditor } from './editor/editor.ts';
import type { CheckedFile, CheckedScore, LibraryHost, LibraryPiece } from './host.ts';
import { libraryIcon } from './icons.ts';
import './library.css';
import { Menu } from './menu.ts';
import { shareImage } from './share-image.ts';
import { LIBRARY_TEXTS, deleteText, moreText, uploadingText } from './texts.ts';

/** The state of the panel: the load, a failed load, or the library of a user or of nobody. */
type PanelState = 'loading' | 'failed' | 'signed-out' | 'signed-in';

/** The screens of the chunk `editor` (design 10.10, 11.9). */
interface EditorScreens {
  readonly editor: ScoreEditor;
  readonly generate: GenerateDialog;
  readonly keys: KeysDialog;
}

/**
 * Gives the second line of a row (design 10.2): "{Private or Public} · {MIDI file or Score}".
 *
 * @param piece The piece.
 * @returns The line.
 */
function rowLine(piece: PieceSummary): string {
  const visibility = piece.visibility === 'public' ? LIBRARY_TEXTS.public : LIBRARY_TEXTS.private;
  const kind = piece.kind === 'score' ? LIBRARY_TEXTS.scoreKind : LIBRARY_TEXTS.midiKind;
  return `${visibility} · ${kind}`;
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
 * The library in the tab "Music" (design 10.2): the sign-in for a user with no session, and the
 * head row with the account menu, the rows of the pieces, and the button "Upload a MIDI file" for
 * a user. It reads the session only when it loads, at the first show of "Library", so that a
 * visitor who never opens the library makes no request (10.10).
 */
export class LibraryPanel {
  /** The panel, which the tab "Music" shows in place of the demo list. */
  readonly element: HTMLElement;
  readonly #host: LibraryHost;
  /** The load state, and the failure with its "Try again". */
  readonly #status: HTMLElement;
  readonly #statusText: HTMLElement;
  readonly #retry: HTMLButtonElement;
  readonly #signedOut: HTMLElement;
  readonly #signInButton: HTMLButtonElement;
  readonly #head: HTMLElement;
  readonly #avatar: HTMLElement;
  readonly #who: HTMLElement;
  readonly #list: HTMLUListElement;
  readonly #empty: HTMLElement;
  readonly #picker: HTMLElement;
  readonly #uploadButton: HTMLButtonElement;
  readonly #rowMenu: Menu;
  readonly #accountMenu: Menu;
  readonly #accountHead: HTMLElement;
  readonly #accountEmail: HTMLElement;
  readonly #deleteDialog: ConfirmDialog;
  readonly #deleteAccountDialog: ConfirmDialog;
  readonly #shareDialog: ShareDialog;
  /** The dialog "Public name", with its text field. */
  readonly #nameDialog: { readonly show: (opener: HTMLElement) => void };
  readonly #nameInput: HTMLInputElement;
  #signInDialog: SignInDialog | null = null;
  #state: PanelState = 'loading';
  #config: ServerConfig | null = null;
  #user: MeUser | null = null;
  #pieces: PieceSummary[] = [];
  /** The row of each piece by its id. */
  readonly #rows = new Map<string, HTMLLIElement>();
  /** The piece of the open row menu, or `null`. */
  #menuPiece: PieceSummary | null = null;
  /** The id of the piece whose title is a text field, or `null`. */
  #renaming: string | null = null;
  /** The text of the field of "Rename" after a failed save, or `null` for the title. */
  #renameText: string | null = null;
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
    this.element = createElement('div', 'library');

    this.#status = createElement('div', 'empty');
    this.#statusText = createElement('p', '');
    this.#statusText.setAttribute('role', 'status');
    this.#retry = textButton('button-line', LIBRARY_TEXTS.tryAgain);
    this.#retry.addEventListener('click', () => {
      this.#loaded = this.#load();
    });
    this.#status.append(this.#statusText, this.#retry);

    this.#signedOut = createElement('div', 'empty');
    this.#signInButton = textButton('button-primary', LIBRARY_TEXTS.signIn);
    this.#signInButton.setAttribute('aria-haspopup', 'dialog');
    this.#signInButton.addEventListener('click', () => {
      this.#openSignIn(this.#signInButton);
    });
    this.#signedOut.append(
      tools.icon('paw', 'fill'),
      createElement('h3', '', LIBRARY_TEXTS.heading),
      createElement('p', '', LIBRARY_TEXTS.signedOut),
      this.#signInButton,
    );

    this.#head = createElement('div', 'library-head');
    this.#avatar = createElement('span', 'avatar');
    this.#avatar.setAttribute('aria-hidden', 'true');
    this.#who = createElement('span', 'who');
    const account = createButton('text-button', '');
    account.append(LIBRARY_TEXTS.account, libraryIcon('chevron-down'));
    this.#head.append(this.#avatar, this.#who, account);

    this.#list = createElement('ul', 'list');
    this.#list.setAttribute('aria-label', 'Library');
    this.#empty = createElement('div', 'empty');
    this.#empty.append(tools.icon('music'), createElement('p', '', LIBRARY_TEXTS.empty));

    this.#picker = createElement('div', 'file-picker');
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
    this.#uploadButton = createButton('file-button', '');
    this.#uploadButton.append(
      libraryIcon('upload', 'file-icon'),
      LIBRARY_TEXTS.upload,
      tools.icon('chevron', 'chevron'),
    );
    this.#uploadButton.addEventListener('click', () => {
      input.click();
    });
    const aiButton = createButton('file-button', '');
    aiButton.setAttribute('aria-haspopup', 'dialog');
    aiButton.append(
      libraryIcon('sparkle', 'file-icon'),
      LIBRARY_TEXTS.makeWithAi,
      tools.icon('chevron', 'chevron'),
    );
    aiButton.addEventListener('click', () => {
      this.#withScreens((screens) => {
        screens.generate.show(aiButton);
      });
    });
    this.#picker.append(
      this.#uploadButton,
      aiButton,
      input,
      createElement('p', 'hint', LIBRARY_TEXTS.uploadHint),
    );

    this.element.append(
      this.#status,
      this.#signedOut,
      this.#head,
      this.#list,
      this.#empty,
      this.#picker,
    );

    this.#rowMenu = new Menu('');
    this.#rowMenu.addItem(
      LIBRARY_TEXTS.share,
      () => {
        this.#share();
      },
      libraryIcon('share'),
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
      LIBRARY_TEXTS.rename,
      () => {
        this.#startRename();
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
      onVisibility: (piece, visibility) => this.#setVisibility(piece, visibility),
      onImage: (piece) => this.#makeImage(piece),
      onName: (name) => {
        this.#saveName(name);
      },
    });
    const name = nameField('account-name', (value) => {
      this.#saveName(value);
    });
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
      nameDialog.element,
    );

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
   * Marks the row of the piece on the stage, and gives it the level meter (design 10.2).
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
    }
    const length = id === null ? null : this.#rows.get(id)?.querySelector('.length');
    length?.before(this.#host.meter);
  }

  /**
   * Uploads the file of the device that played (design 10.2, "Save to the library"). A user with
   * no session gets the sign-in dialog first.
   *
   * @param file The file.
   * @param checked The bytes and the score of the file that plays now, or `null` to read the file.
   * @param opener The control of the action, which gets the focus after a dialog.
   */
  saveFile(file: File, checked: CheckedFile | null, opener: HTMLElement): void {
    this.#loaded
      .then(async () => {
        if (this.#state === 'signed-out') {
          this.#openSignIn(opener);
          return;
        }
        await this.#upload(file, checked);
      })
      .catch(reportError);
  }

  /**
   * Opens the score editor for a piece of the user (design 11.7): "Edit the score" of the row
   * menu and of the sheet music. The chunk `editor` loads at the first use.
   *
   * @param id The id of the piece.
   */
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
          generate: new module.GenerateDialog(context),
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
        this.#renderRows();
        this.#play(piece).catch(reportError);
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

  /** Loads the settings of the server, the user, and the list of the user. */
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
    if (!loaded) {
      this.#show('failed');
      return;
    }
    this.#config = loaded.config;
    this.#user = loaded.user;
    this.#pieces = newestFirst(loaded.pieces);
    this.#show(loaded.user ? 'signed-in' : 'signed-out');
    tellSession(loaded.user !== null);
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
    this.#status.hidden = state !== 'loading' && state !== 'failed';
    setText(
      this.#statusText,
      state === 'failed' ? LIBRARY_TEXTS.loadFailed : LIBRARY_TEXTS.loading,
    );
    this.#retry.hidden = state !== 'failed';
    this.#signedOut.hidden = state !== 'signed-out';
    this.#head.hidden = !signedIn;
    this.#picker.hidden = !signedIn;
    const user = this.#user;
    if (signedIn && user) {
      setText(this.#avatar, [...user.name.trim()][0]?.toUpperCase() ?? '');
      setText(this.#who, user.name);
      setText(this.#accountHead, user.name);
      setText(this.#accountEmail, user.email);
    }
    this.#renderRows();
  }

  /** Writes the rows of the pieces again, with the row of a running upload at the top. */
  #renderRows(): void {
    const signedIn = this.#state === 'signed-in';
    const items: HTMLLIElement[] = [];
    this.#rows.clear();
    if (signedIn) {
      for (const piece of this.#pieces) {
        const item = this.#createRow(piece);
        this.#rows.set(piece.id, item);
        items.push(item);
      }
    }
    if (this.#uploading) {
      items.unshift(this.#uploading);
    }
    this.#list.replaceChildren(...items);
    this.#list.hidden = !signedIn || items.length === 0;
    this.#empty.hidden = !signedIn || items.length > 0;
    this.showCurrent(this.#current);
  }

  /**
   * Creates the row of a piece: the row button, which plays the piece, and its menu button. During
   * "Rename", the title is a text field and the row is no button.
   *
   * @param piece The piece.
   * @returns The list item.
   */
  #createRow(piece: PieceSummary): HTMLLIElement {
    const { tools } = this.#host;
    const item = createElement('li', 'piece');
    const line = rowLine(piece);
    const length = createElement('span', 'length', tools.clockText(piece.durationSec));
    if (this.#renaming === piece.id) {
      const row = createElement('div', 'demo');
      row.append(this.#createRenameField(piece), createElement('small', '', line), length);
      item.append(row);
      return item;
    }

    const spoken = tools.spokenTime(piece.durationSec);
    const row = createButton('demo', `${piece.title}, ${line.replace(' · ', ', ')}, ${spoken}`);
    // A row with the focus gives Space to the page, as a row of the demo list does (design 2.4).
    row.dataset['focusKind'] = 'page';
    row.append(
      createElement('span', 'name', piece.title),
      createElement('small', '', line),
      length,
    );
    row.addEventListener('click', () => {
      this.#play(piece).catch(reportError);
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
    item.append(row, more);
    return item;
  }

  /**
   * Creates the text field of "Rename" (design 10.2): Enter or a move of the focus saves the
   * title, and Escape cancels.
   *
   * @param piece The piece.
   * @returns The text field.
   */
  #createRenameField(piece: PieceSummary): HTMLInputElement {
    const input = createElement('input', 'rename');
    input.value = this.#renameText ?? piece.title;
    this.#renameText = null;
    input.maxLength = LIMITS.titleChars;
    input.setAttribute('aria-label', `Title of ${piece.title}`);
    let done = false;
    const end = (save: boolean): void => {
      if (done) {
        return;
      }
      done = true;
      const title = input.value.trim();
      this.#renaming = null;
      if (save && title && title !== piece.title) {
        this.#rename(piece, title).catch(reportError);
      } else {
        this.#renderRows();
      }
      this.#rows.get(piece.id)?.querySelector<HTMLElement>('.more')?.focus();
    };
    input.addEventListener('keydown', (event) => {
      // The page does not get the keys of the text field, so that Escape does not close the
      // drawer.
      event.stopPropagation();
      if (event.key === 'Enter') {
        event.preventDefault();
        end(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        end(false);
      }
    });
    input.addEventListener('blur', () => {
      end(true);
    });
    return input;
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
   * Uploads a file (design 10.2). The page checks the size and the file rules first, so that a bad
   * file costs no upload. The row "Uploading {file name}" shows during the request. Then the
   * piece plays, and its row is the current row.
   *
   * @param file The file.
   * @param checked The bytes and the score of the file, or `null` to read the file.
   */
  async #upload(file: File, checked: CheckedFile | null): Promise<void> {
    const host = this.#host;
    if (this.#uploading) {
      return;
    }
    if (file.size > LIMITS.uploadBytes) {
      host.showMessage(LIBRARY_TEXTS.uploadTooLarge);
      return;
    }
    let ready = checked;
    if (!ready) {
      const result = await host.checkFile(file);
      if ('text' in result) {
        host.showMessage(result.text);
        return;
      }
      ready = result.file;
    }

    const row = createElement('li', 'piece uploading');
    const button = createButton('demo', '');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.append(
      createElement('span', 'name', uploadingText(file.name)),
      createElement('small', '', LIBRARY_TEXTS.midiKind),
    );
    row.append(button);
    this.#uploading = row;
    this.#renderRows();
    const upload = { fileName: file.name, midi: base64Text(ready.bytes) };
    const piece = await this.#attempt(uploadPiece(upload), LIBRARY_TEXTS.uploadFailed);
    if (!piece) {
      this.#uploading = null;
      this.#renderRows();
      return;
    }
    this.#uploading = null;
    this.#pieces = newestFirst([piece, ...this.#pieces.filter((p) => p.id !== piece.id)]);
    this.#renderRows();
    await host.openPiece(libraryPiece(piece, ready.bytes, ready), true);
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
    this.#renderRows();
  }

  /**
   * Replaces a piece of the list with its changed copy from the server.
   *
   * @param piece The changed piece.
   */
  #replace(piece: PieceSummary): void {
    this.#pieces = newestFirst(this.#pieces.map((p) => (p.id === piece.id ? piece : p)));
    this.#renderRows();
  }

  /** Starts "Rename" for the piece of the row menu. */
  #startRename(): void {
    const piece = this.#menuPiece;
    if (!piece) {
      return;
    }
    this.#renaming = piece.id;
    this.#renderRows();
    const input = this.#rows.get(piece.id)?.querySelector('input');
    input?.focus();
    input?.select();
  }

  /**
   * Saves a new title.
   *
   * @param piece The piece.
   * @param title The new title.
   */
  async #rename(piece: PieceSummary, title: string): Promise<void> {
    this.#replace({ ...piece, title });
    const changed = await this.#attempt(
      updatePiece(piece.id, { title }),
      LIBRARY_TEXTS.serverFailed,
    );
    if (changed) {
      this.#replace(changed);
      this.#host.renamePiece(changed.id, changed.title, changed.composer);
      return;
    }
    // The field comes back with the new title, so that the text does not go.
    this.#renaming = piece.id;
    this.#renameText = title;
    this.#replace(piece);
    this.#rows.get(piece.id)?.querySelector('input')?.focus();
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
    const item = piece ? this.#rows.get(piece.id) : undefined;
    const opener = item?.querySelector<HTMLElement>('.more');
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
    this.#pieces = this.#pieces.filter((p) => p.id !== piece.id);
    this.#renderRows();
    this.#host.unlinkPiece(piece.id);
    this.#uploadButton.focus();
  }

  /** Opens the dialog "Share" for the piece of the row menu. */
  #share(): void {
    const piece = this.#menuPiece;
    const opener = piece ? this.#rows.get(piece.id)?.querySelector<HTMLElement>('.more') : null;
    if (piece && opener) {
      this.#shareDialog.show(piece, this.#user?.publicName ?? null, opener);
    }
  }

  /**
   * Changes the visibility of a piece (design 10.2).
   *
   * @param piece The piece.
   * @param visibility The new visibility.
   * @returns The changed piece, or `null` after a failure.
   */
  async #setVisibility(piece: PieceSummary, visibility: Visibility): Promise<PieceSummary | null> {
    const changed = await this.#attempt(
      updatePiece(piece.id, { visibility }),
      LIBRARY_TEXTS.serverFailed,
    );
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
   */
  #saveName(name: string | null): void {
    if (name === (this.#user?.publicName ?? null)) {
      return;
    }
    updateMe({ publicName: name })
      .then((me) => {
        this.#user = me.user;
      })
      .catch((error: Error) => {
        this.#fail(error, LIBRARY_TEXTS.serverFailed);
      });
  }

  /**
   * Opens the sign-in dialog. The dialog needs the settings of the server, so it is made at the
   * first use.
   *
   * @param opener The control that opens it.
   */
  #openSignIn(opener: HTMLElement): void {
    const config = this.#config;
    if (!config) {
      return;
    }
    if (!this.#signInDialog) {
      const dialog = new SignInDialog(this.#host.tools, config, {
        onProvider: (provider) => {
          this.#signInAt(provider);
        },
        onDevUser: (user) => {
          this.#devSignIn(user).catch(reportError);
        },
      });
      document.body.append(dialog.element);
      this.#signInDialog = dialog;
    }
    this.#signInDialog.show(opener);
  }

  /**
   * Sends the browser to a provider (design 10.7).
   *
   * @param provider The provider.
   */
  #signInAt(provider: AuthProvider): void {
    signIn(provider, window).catch((error: Error) => {
      this.#fail(error, LIBRARY_TEXTS.serverFailed);
    });
  }

  /**
   * Signs in a dev user, and loads the library (design 10.7).
   *
   * @param user The dev user.
   */
  async #devSignIn(user: DevUser): Promise<void> {
    const done = devSignIn(user).then(() => true);
    if (!(await this.#attempt(done, LIBRARY_TEXTS.serverFailed))) {
      return;
    }
    this.#signInDialog?.close();
    this.#loaded = this.#load();
    await this.#loaded;
    this.#uploadButton.focus();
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
    if (current !== null && this.#rows.has(current)) {
      this.#host.unlinkPiece(current);
    }
    this.#endSession();
    this.#signInButton.focus();
  }

  /** Forgets the user and the pieces, and shows the signed-out library. */
  #endSession(): void {
    this.#user = null;
    this.#pieces = [];
    this.#renaming = null;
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
