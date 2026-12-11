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
import { DEFAULT_DEMO, DEMO_IDS, demoInfo } from '@pawchestra/core/contract/demos.ts';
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

interface LibraryStage {
  readonly current: Piece | null;
  readonly selection: number;
  readonly sectionSize: SectionSize;
  readonly seatNames: readonly string[];
  readonly playing: boolean;
  resume(): void;
  clickPlay(): void;
  select(file: StageFile, play: boolean): Promise<boolean>;
  openPiece(piece: LibraryPiece, play: boolean): Promise<boolean>;
  /** `startSec` is in seconds (design 11.7). */
  replaceBytes(
    bytes: Uint8Array,
    text: string | null,
    startSec: number,
    play: boolean,
  ): Promise<boolean>;
  showTitle(lines: TitleLines, page: string): void;
  writeLink(): void;
  showPage(page: AppPage): void;
  showMessage(message: Message): void;
  captureStage(): StageCapture;
}

/**
 * Connects the app to the lazy chunk `library` (design 10.2, 10.10). In a build with no server,
 * the minifier drops its code behind `ACCOUNTS`.
 */
export class LibraryBridge {
  readonly #ui: Ui;
  readonly #stage: LibraryStage;
  #panel: LibraryPanel | null = null;
  #load: Promise<LibraryPanel> | null = null;
  #failed = false;
  /** The public piece of another user opened by link, shown in "Discover" (design 10.3). */
  #linked: DiscoverPiece | null = null;

  constructor(ui: Ui, stage: LibraryStage) {
    this.#ui = ui;
    this.#stage = stage;
  }

  get failed(): boolean {
    return this.#failed;
  }

  get editing(): boolean {
    return this.#panel?.editing ?? false;
  }

  withPanel(act: (panel: LibraryPanel) => void): void {
    this.#loadPanel()
      .then(act)
      .catch(() => undefined);
  }

  signIn(opener: HTMLElement): void {
    this.withPanel((panel) => {
      panel.openSignIn(opener);
    });
  }

  retry(): void {
    this.withPanel(() => undefined);
  }

  /**
   * Preloads `library` quietly so the top nav shows "Sign in" or the account (design 2.3, 10.10).
   */
  preload(): void {
    if (ACCOUNTS && !this.#load) {
      this.#loadPanel(true).catch(() => undefined);
    }
  }

  showCurrent(id: string | null): void {
    this.#panel?.showCurrent(id);
  }

  editScore(): void {
    const id = this.#stage.current?.libraryId ?? null;
    if (!ACCOUNTS || id === null) {
      return;
    }
    this.withPanel((panel) => {
      panel.editPiece(id);
    });
  }

  /**
   * Reuses the bytes and score when the file is already playing, to avoid rebuilding (design 10.2).
   */
  saveFile(file: File, button: HTMLButtonElement): void {
    const piece = this.#stage.current;
    const playing = piece?.file === null && piece.libraryId === null ? piece : null;
    const checked = playing
      ? { bytes: playing.bytes, score: playing.score, size: this.#stage.sectionSize }
      : null;
    this.withPanel((panel) => {
      panel.saveFile(file, checked, button);
    });
  }

  /** Opens `/m/<id>` or falls back to the default demo with a message (design 10.2, 10.3). */
  async openLink(id: string): Promise<void> {
    if (!ACCOUNTS) {
      return;
    }
    const stage = this.#stage;
    const ticket = stage.selection;
    const { loadLinkedPiece } = await import('../library/piece-client.ts');
    const linked = await loadLinkedPiece(id);
    if (ticket !== stage.selection) {
      return;
    }
    if ('detail' in linked) {
      const { detail, bytes } = linked;
      const { title, composer, sharedBy, owner, kind } = detail;
      const piece = { id, title, composer, sharedBy, bytes, score: null, owner, kind, text: null };
      const shown = await stage.openPiece(piece, false);
      const score = stage.current?.score;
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

    // A site with no demo shows the message over the first screen.
    const shown = DEFAULT_DEMO !== null && (await stage.select(DEFAULT_DEMO, false));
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
   * Shows "Create" for `#library` and `#sign-in-error`, then clears the hash (design 10.2, 10.7).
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
   * Gives the panel the first-download helpers so the chunk imports none of them (design 10.10).
   */
  #host(): LibraryHost {
    const ui = this.#ui;
    const stage = this.#stage;
    const currentId = (): string | null => stage.current?.libraryId ?? null;
    const linkedPiece = (): DiscoverPiece | null => this.#linked;
    return {
      pages: {
        demos: DEMO_IDS.map((id) => {
          const { title, composer, lengthSec } = demoInfo(id);
          return { id, title, composer, lengthSec };
        }),
        featured: FEATURED_DEMO,
        get currentDemo() {
          return stage.current?.file ?? null;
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
        const size = stage.sectionSize;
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
        const piece = stage.current;
        if (piece && !stage.playing && !piece.playWhenReady) {
          stage.clickPlay();
        }
      },
      renamePiece: (id, title, composer) => {
        const piece = stage.current;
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
        const piece = stage.current;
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
        return transcribeBytes(bytes, stage.seatNames, sheetTools());
      },
      replaceBytes: (bytes, text, startSec, play) => {
        stage.resume();
        return stage.replaceBytes(bytes, text, startSec, play);
      },
      setHead: (id, kind, text) => {
        const piece = stage.current;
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
