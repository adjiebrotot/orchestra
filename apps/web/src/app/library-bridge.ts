import type { DiscoverPiece } from '@pawchestra/core/contract/api.ts';
import type { AppPage } from './pages.ts';
import type { LibraryHost, LibraryPiece, StageCapture } from '../library/host.ts';
import type { LibraryPanel } from '../library/panel.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import type { SectionSize } from '@pawchestra/core/score/types.ts';
import { PAW_MARKUP, WORDMARK_PATH, WORDMARK_VIEW_BOX, createIcon } from '../ui/icons.ts';
import { CLOSE_DIALOG_LABEL, ModalDialog } from '../ui/modal-dialog.ts';
import type { Ui } from '../ui/ui.ts';
import { ACCOUNTS } from './accounts.ts';
import { DEFAULT_DEMO, DEMOS, DEMO_IDS } from '@pawchestra/core/contract/demos.ts';
import { FEATURED_DEMO, isDemoId } from './demos.ts';
import type { StageFile } from '@pawchestra/core/contract/demos.ts';
import { FILE_ERROR_TEXTS, MIDI_FILE_TYPES, readScoreFile } from './file-rules.ts';
import type { TitleLines } from '@pawchestra/core/contract/file-title.ts';
import { failureMessage, textMessage } from './messages.ts';
import type { Message } from './messages.ts';
import { REPOSITORY_URL, pageTitle } from '@pawchestra/core/contract/page-title.ts';
import { LIBRARY_HASH, SIGN_IN_ERROR_HASH } from './piece-link.ts';
import type { Piece } from './piece.ts';
import { sheetTools } from './strips.ts';
import { shareLink, shareStatusText } from './share-link.ts';
import { clockText, spokenTime, wholeSeconds } from './time-text.ts';

/** The parts of the app that {@link LibraryBridge} uses. */
interface LibraryStage {
  /**
   * Gives the current piece.
   *
   * @returns The piece, or `null` before the first piece.
   */
  current(): Piece | null;
  /**
   * Gives the number of the last selection. A later selection replaces an earlier one.
   *
   * @returns The number.
   */
  selection(): number;
  /**
   * Gives the value of the setting "Section size" (design 2.8, 3.8).
   *
   * @returns The section size.
   */
  sectionSize(): SectionSize;
  /**
   * Gives the name of each seat of the current piece (design 2.8).
   *
   * @returns The names.
   */
  seatNames(): readonly string[];
  /**
   * Tells if the transport plays.
   *
   * @returns True while the transport plays, also in the count-in.
   */
  playing(): boolean;
  /** Resumes the suspended audio context in a user gesture (design 2.4, 6.8). */
  resume(): void;
  /** Does the action of a click on play (design 2.4). */
  clickPlay(): void;
  /**
   * Shows a demo (`App.select()`).
   *
   * @param file The demo, or `perf-60.mid`.
   * @param play True if the piece starts when its samples are ready.
   * @returns True if the file shows.
   */
  select(file: StageFile, play: boolean): Promise<boolean>;
  /**
   * Shows a piece of a library (`App.openPiece()`).
   *
   * @param piece The piece and its bytes.
   * @param play True if the piece starts when its samples are ready.
   * @returns True if the piece shows.
   */
  openPiece(piece: LibraryPiece, play: boolean): Promise<boolean>;
  /**
   * Replaces the bytes of the piece of a library on the stage (design 11.7).
   *
   * @param bytes The MIDI bytes.
   * @param text The score text of the bytes, or `null`.
   * @param startSec The song time of the start, in seconds.
   * @param play True if the piece plays from the start when its samples are ready.
   * @returns True if the bytes show.
   */
  replaceBytes(
    bytes: Uint8Array,
    text: string | null,
    startSec: number,
    play: boolean,
  ): Promise<boolean>;
  /**
   * Shows the title of a piece at the top left and in the title of the page (design 2.8).
   *
   * @param lines The title lines.
   * @param page The title of the page, from `pageTitle()`.
   */
  showTitle(lines: TitleLines, page: string): void;
  /** Writes the address of the current piece (design 2.2, 10.3). */
  writeLink(): void;
  /**
   * Shows a page of the top nav, or the stage, with a new entry in the history (design 2.3).
   *
   * @param page The page.
   */
  showPage(page: AppPage): void;
  /**
   * Shows a message at the bottom center (design 2.8). It replaces the message that shows.
   *
   * @param message The message.
   */
  showMessage(message: Message): void;
  /**
   * Draws a frame of the stage, for the share image (design 10.4).
   *
   * @returns The canvas and the frame of its camera.
   */
  captureStage(): StageCapture;
}

/**
 * The connection of the app to the chunk `library` (design 10.2, 10.10). It loads the library
 * panel at its first use, and gives the panel the parts of the app that it uses. A build with no
 * server has no library (`ACCOUNTS`), so the minifier drops its code.
 */
export class LibraryBridge {
  /** The UI, which holds the panel. */
  readonly #ui: Ui;
  /** The parts of the app that the panel uses. */
  readonly #stage: LibraryStage;
  /** The library panel, or `null` until the chunk `library` loads at the first use (10.10). */
  #panel: LibraryPanel | null = null;
  /** The load of the chunk `library`, or `null` before the first use and after a failure. */
  #load: Promise<LibraryPanel> | null = null;
  /** True after the chunk `library` did not load: "Try again" loads it again. */
  #failed = false;
  /**
   * The public piece of another user that the address of the page opened (design 10.3), or
   * `null`. The list "Discover" shows it as a row (`LibraryHost.linkedPiece`).
   */
  #linked: DiscoverPiece | null = null;

  /**
   * Makes the bridge with no panel. The panel loads at its first use.
   *
   * @param ui The UI, which holds the panel.
   * @param stage The parts of the app that the panel uses.
   */
  constructor(ui: Ui, stage: LibraryStage) {
    this.#ui = ui;
    this.#stage = stage;
  }

  /** True after the chunk `library` did not load: "Try again" loads it again. */
  get failed(): boolean {
    return this.#failed;
  }

  /** True if the score editor holds a changed draft (design 11.7). */
  get editing(): boolean {
    return this.#panel?.editing ?? false;
  }

  /**
   * Gives the panel an action after its load. A load that fails shows its message, so the action
   * then has no other report.
   *
   * @param act The action.
   */
  withPanel(act: (panel: LibraryPanel) => void): void {
    this.#loadPanel()
      .then(act)
      .catch(() => undefined);
  }

  /**
   * Opens the sign-in dialog: "Sign in" of the top nav (design 10.2). The chunk `library` loads
   * first, and the panel reads the session.
   *
   * @param opener The button, which gets the focus again when the dialog closes.
   */
  signIn(opener: HTMLElement): void {
    this.withPanel((panel) => {
      panel.openSignIn(opener);
    });
  }

  /** Loads the chunk `library` again after a failure: "Try again" of its message. */
  retry(): void {
    this.withPanel(() => undefined);
  }

  /**
   * Loads the chunk `library` after the first piece shows (design 2.3, 10.10), so that the top nav
   * shows "Sign in" or the account button. A failed load shows no message, and the first use of
   * the library loads again.
   */
  preload(): void {
    if (ACCOUNTS && !this.#load) {
      this.#loadPanel(true).catch(() => undefined);
    }
  }

  /**
   * Marks the row of the current piece in the library panel (design 10.2). The row of a piece of
   * the library takes the meter after the demo list gave it up.
   *
   * @param id The id of the piece of a library, or `null` for each other piece.
   */
  showCurrent(id: string | null): void {
    this.#panel?.showCurrent(id);
  }

  /**
   * Opens the score editor for the piece of a library on the stage: the button "Edit the score"
   * of the sheet music (design 11.6, 11.7). The chunk `library` loads first.
   */
  editScore(): void {
    const id = this.#stage.current()?.libraryId ?? null;
    if (!ACCOUNTS || id === null) {
      return;
    }
    this.withPanel((panel) => {
      panel.editPiece(id);
    });
  }

  /**
   * Uploads the last file of the user: "Save to the library" of its row (design 10.2). While the
   * file plays, the panel takes its bytes and its score, so that the stage does not build it again.
   *
   * @param file The last file of the user.
   * @param button The button, which gets the focus after a dialog.
   */
  saveFile(file: File, button: HTMLButtonElement): void {
    const piece = this.#stage.current();
    const playing = piece?.file === null && piece.libraryId === null ? piece : null;
    const checked = playing
      ? { bytes: playing.bytes, score: playing.score, size: this.#stage.sectionSize() }
      : null;
    this.withPanel((panel) => {
      panel.saveFile(file, checked, button);
    });
  }

  /**
   * Opens the link `/m/<id>` of a piece of a library (design 10.3): `library/piece-client.ts`
   * loads the piece and its bytes before the first frame. A link with no piece for this user shows
   * the default demo with the message of 10.2, and the address goes back to the start page. A
   * selection during the load replaces the link.
   *
   * @param id The id of the path.
   */
  async openLink(id: string): Promise<void> {
    if (!ACCOUNTS) {
      return;
    }
    const stage = this.#stage;
    const ticket = stage.selection();
    const { loadLinkedPiece } = await import('../library/piece-client.ts');
    const linked = await loadLinkedPiece(id);
    if (ticket !== stage.selection()) {
      return;
    }
    if ('detail' in linked) {
      const { detail, bytes } = linked;
      const { title, composer, sharedBy, owner, kind } = detail;
      const piece = { id, title, composer, sharedBy, bytes, score: null, owner, kind, text: null };
      const shown = await stage.openPiece(piece, false);
      const score = stage.current()?.score;
      if (!shown || !score) {
        return;
      }
      // The list "Discover" shows the piece of a link of another person as a row (design 10.2).
      if (!owner) {
        const durationSec = wholeSeconds(score.durationSec);
        this.#linked = { id, title, composer, sharedBy, durationSec, listedAt: '' };
      }
      return;
    }

    const shown = await stage.select(DEFAULT_DEMO, false);
    if (!shown) {
      return;
    }
    // A new piece clears the message, so it shows after the default demo.
    stage.showMessage(textMessage(linked.text, performance.now() / 1000));
    if (linked.missing) {
      stage.writeLink();
    }
  }

  /**
   * Shows the page "Create" for the hash `#library`, and also shows the message of a failed
   * sign-in for `#sign-in-error` (design 10.2, 10.7). The hash then goes from the address. Each
   * other hash does nothing.
   *
   * @param hash The hash of the address.
   * @returns True for one of the two hashes.
   */
  showHashPanel(hash: string): boolean {
    if (hash !== LIBRARY_HASH && hash !== SIGN_IN_ERROR_HASH) {
      return false;
    }
    const { pathname, search } = window.location;
    history.replaceState(history.state, '', `${pathname}${search}`);
    this.#stage.showPage('create');
    if (hash === SIGN_IN_ERROR_HASH) {
      this.withPanel((panel) => {
        panel.showSignInError();
      });
    }
    return true;
  }

  /**
   * Loads the chunk `library` at its first use (design 10.10): the first show of "Discover" or of
   * "Create", the hash `#library`, or "Save to the library". The panel then reads the session. A
   * failed load shows the message with "Try again".
   *
   * @param quiet True for a load before the first use, which shows no message after a failure.
   * @returns The panel.
   */
  #loadPanel(quiet = false): Promise<LibraryPanel> {
    // A build with no server has no library, so the minifier drops the code below (design 10.1).
    if (!ACCOUNTS) {
      return Promise.reject(new Error('This build has no library.'));
    }
    if (this.#load) {
      return this.#load;
    }

    this.#failed = false;
    const load = import('../library/panel.ts').then(({ LibraryPanel: Panel }) => {
      const panel = new Panel(this.#host());
      this.#ui.placeLibrary(panel.createPage.element, panel.discoverPage.element, panel.account);
      this.#panel = panel;
      return panel;
    });
    load.catch((error: Error) => {
      this.#load = null;
      if (quiet) {
        return;
      }
      this.#failed = true;
      this.#stage.showMessage(failureMessage('library', performance.now() / 1000));
      reportError(error);
    });
    this.#load = load;
    return load;
  }

  /**
   * Gives the library panel the parts of the app that it uses (design 10.2). The functions of the
   * first download come with it, so that the chunk imports none of their modules (10.10).
   *
   * @returns The host of the panel.
   */
  #host(): LibraryHost {
    const ui = this.#ui;
    const stage = this.#stage;
    const currentId = (): string | null => stage.current()?.libraryId ?? null;
    const linkedPiece = (): DiscoverPiece | null => this.#linked;
    return {
      pages: {
        demos: DEMO_IDS.map((id) => {
          const { title, composer, lengthSec } = DEMOS[id];
          return { id, title, composer, lengthSec };
        }),
        featured: FEATURED_DEMO,
        get currentDemo() {
          return stage.current()?.file ?? null;
        },
        base: import.meta.env.BASE_URL,
        repositoryUrl: REPOSITORY_URL,
        playDemo: (id) => {
          if (!isDemoId(id)) {
            return;
          }
          stage.resume();
          stage.showPage('stage');
          stage.select(id, true).catch(reportError);
        },
        showPage: (page) => {
          stage.showPage(page);
        },
        openCredits: (opener) => {
          ui.openCredits(opener);
        },
      },
      tools: {
        icon: (name, className) => createIcon(name, className),
        dialog: (className, heading, ...content) =>
          new ModalDialog(className, heading, CLOSE_DIALOG_LABEL, ...content),
        clockText,
        spokenTime,
        shareLink,
        shareStatusText,
        fileTypes: MIDI_FILE_TYPES,
        fileErrorText: (error) => FILE_ERROR_TEXTS[error],
        marks: { paw: PAW_MARKUP, wordmark: WORDMARK_PATH, wordmarkViewBox: WORDMARK_VIEW_BOX },
      },
      meter: ui.demoList.meter,
      get currentId() {
        return currentId();
      },
      get linkedPiece() {
        return linkedPiece();
      },
      checkFile: async (file) => {
        const size = stage.sectionSize();
        const result = await readScoreFile(file, size);
        return result.ok
          ? { file: { bytes: result.bytes, score: result.score, size } }
          : { text: FILE_ERROR_TEXTS[result.error] };
      },
      openPiece: (piece, play) => {
        stage.resume();
        // A piece plays on the stage, so a page of the top nav gives way (design 2.3).
        if (play) {
          stage.showPage('stage');
        }
        return stage.openPiece(piece, play);
      },
      playCurrent: () => {
        stage.resume();
        stage.showPage('stage');
        const piece = stage.current();
        if (piece && !stage.playing() && !piece.playWhenReady) {
          stage.clickPlay();
        }
      },
      renamePiece: (id, title, composer) => {
        const piece = stage.current();
        if (piece?.libraryId !== id) {
          return;
        }
        // Only the owner renames a piece, and the title of the owner shows no "Shared by" part.
        const lines = { title, composer };
        piece.title = lines;
        piece.pageTitle = pageTitle(lines, true);
        stage.showTitle(lines, piece.pageTitle);
        ui.endCard.setPiece(title, lines.composer, null);
      },
      unlinkPiece: (id) => {
        const piece = stage.current();
        if (piece?.libraryId === id) {
          piece.libraryId = null;
          this.#panel?.showCurrent(null);
          stage.writeLink();
        }
      },
      showMessage: (text) => {
        stage.showMessage(textMessage(text, performance.now() / 1000));
      },
      captureStage: () => stage.captureStage(),
      showLibrary: () => {
        stage.showPage('create');
      },
      showSavedFile: () => {
        ui.demoList.hideSaveFile();
        stage.showPage('create');
      },
      showSaveError: (text) => {
        ui.demoList.showSaveError(text);
      },
      closeDrawer: () => {
        ui.closeDrawer();
      },
      transcribe: async (bytes) => {
        const { transcribeBytes } = await import('../sheet/sheet.ts');
        return transcribeBytes(bytes, stage.seatNames(), sheetTools());
      },
      replaceBytes: (bytes, text, startSec, play) => {
        stage.resume();
        return stage.replaceBytes(bytes, text, startSec, play);
      },
      setHead: (id, kind, text) => {
        const piece = stage.current();
        if (piece?.libraryId === id) {
          piece.library = { owner: true, kind, text };
        }
      },
      togglePlay: () => {
        stage.resume();
        stage.clickPlay();
      },
      checkBytes: (bytes) => {
        const built = buildScore(bytes, 'auto');
        return built.ok ? null : built.error;
      },
      loadEditor: () => import('../library/editor/editor.ts'),
    };
  }
}
