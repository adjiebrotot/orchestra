import type { clockText, spokenTime } from '../app/time-text.ts';
import type { shareLink, shareStatusText } from '../app/share-link.ts';
import type { FileError, Score, SectionSize } from '../score/types.ts';
import type { ViewFrame } from '../shots/frame.ts';
import type { IconName } from '../ui/icons.ts';
import type { ModalDialog } from '../ui/modal-dialog.ts';
import type { BytesCheck } from '../notation/score-check.ts';
import type { DiscoverPiece, RevisionKind } from './api.ts';
import type * as EditorScreens from './editor/editor.ts';

/** A demo for the classics of the page "Discover" (design 2.3, 8.2). */
export interface PageDemo {
  /** The id of the demo, for {@link PageHost.playDemo}. */
  readonly id: string;
  /** The title, as the demo list shows it. */
  readonly title: string;
  /** The composer. */
  readonly composer: string;
  /** The song length in whole seconds. */
  readonly lengthSec: number;
}

/** The parts of the app that the pages of the top nav use (design 2.3). */
export interface PageHost {
  /** The demos, in the order of the demo list. */
  readonly demos: readonly PageDemo[];
  /** The id of the demo of the featured card of "Discover". */
  readonly featured: string;
  /** The id of the demo on the stage, or `null` for each other piece. */
  readonly currentDemo: string | null;
  /** The base path of the site, with a final `/`, for the images and the links of the pages. */
  readonly base: string;
  /** The URL of the repository on GitHub, for the footer. */
  readonly repositoryUrl: string;
  /**
   * Plays a demo, and shows the stage.
   *
   * @param id The id of the demo.
   */
  playDemo(id: string): void;
  /**
   * Shows a page of the top nav, or the stage, with a new entry in the history.
   *
   * @param page The page.
   */
  showPage(page: 'stage' | 'discover' | 'create'): void;
  /**
   * Opens the credits dialog.
   *
   * @param opener The control that gets the focus after the dialog.
   */
  openCredits(opener: HTMLElement): void;
}

/** A score that the page built from the bytes of a file, with its section size. */
export interface CheckedScore {
  readonly score: Score;
  /** The section size of the build (design 3.8). */
  readonly size: SectionSize;
}

/** A file that passed the file rules of design 3.3. */
export interface CheckedFile extends CheckedScore {
  /** The bytes of the file. */
  readonly bytes: Uint8Array;
}

/** A piece of a library for the stage (design 10.2, 10.3). */
export interface LibraryPiece {
  /** The id of the link. */
  readonly id: string;
  /** The title. */
  readonly title: string;
  /** The composer, or an empty text. */
  readonly composer: string;
  /** The public name of the owner that the title shows, or `null` for none. */
  readonly sharedBy: string | null;
  /** The MIDI bytes of the head. */
  readonly bytes: Uint8Array;
  /** The score of the bytes when the page built it already, or `null`. */
  readonly score: CheckedScore | null;
  /** True if the user owns the piece: the sheet music shows "Edit the score" (design 11.6). */
  readonly owner: boolean;
  /** The kind of the head (design 11.5). */
  readonly kind: RevisionKind;
  /** The score text of the head when the page has it, or `null` (design 11.6). */
  readonly text: string | null;
}

/** One rendered frame of the stage, for the share image (design 10.4). */
export interface StageCapture {
  /** The canvas of the stage, which holds the frame until the task ends. */
  readonly canvas: HTMLCanvasElement;
  /** The frame of the camera on the canvas, in CSS pixels, or `null` with no layout. */
  readonly frame: ViewFrame | null;
}

/**
 * The functions and the texts of the first download that the chunk `library` uses. The app gives
 * them, so that the chunk imports no module of the first download: such an import makes common
 * chunks (design 7.2, 10.10). Only `ui/dom.ts` is in a common chunk already.
 */
export interface LibraryTools {
  /** Makes an icon of the UI: `createIcon()` of `ui/icons.ts`. */
  readonly icon: (name: IconName, className?: string) => SVGSVGElement;
  /** Makes a modal dialog of design 2.8 with the close label of the page: `ModalDialog`. */
  readonly dialog: (className: string, heading: string, ...content: Element[]) => ModalDialog;
  /** Gives the length text of a row: `clockText()` of `app/time-text.ts`. */
  readonly clockText: typeof clockText;
  /** Gives the spoken length of a row: `spokenTime()` of `app/time-text.ts`. */
  readonly spokenTime: typeof spokenTime;
  /** Copies or shares a link: `shareLink()` of `app/share-link.ts`. */
  readonly shareLink: typeof shareLink;
  /** Gives the status line of a copy: `shareStatusText()` of `app/share-link.ts`. */
  readonly shareStatusText: typeof shareStatusText;
  /** The file types of the file dialog: `MIDI_FILE_TYPES` of `app/file-rules.ts`. */
  readonly fileTypes: string;
  /** Gives the message of a reason of the file rules: `FILE_ERROR_TEXTS` (design 3.3). */
  readonly fileErrorText: (error: FileError) => string;
  /** The paw, the wordmark, and its view box of the logo, for the share image (design 10.4). */
  readonly marks: {
    readonly paw: string;
    readonly wordmark: string;
    readonly wordmarkViewBox: string;
  };
}

/** The parts of the app that the library panel uses (design 10.2). */
export interface LibraryHost {
  /** The functions of the first download. */
  readonly tools: LibraryTools;
  /** The parts of the app that the pages of the top nav use (design 2.3). */
  readonly pages: PageHost;
  /** The level meter of the current row (`DemoList.meter`), which the current row holds. */
  readonly meter: HTMLElement;
  /** The id of the piece of a library on the stage, or `null`. */
  readonly currentId: string | null;
  /**
   * The public piece of another user that the address of the page opened (design 10.3), or
   * `null`. The list "Discover" shows it as its first row when the list does not hold it, so that
   * the visitor of a link has the actions of a row and a way back to the piece.
   */
  readonly linkedPiece: DiscoverPiece | null;
  /**
   * Reads a file with the file rules of design 3.3, and builds its score.
   *
   * @param file The file.
   * @returns The file, or the message of a refused file.
   */
  checkFile(file: File): Promise<{ readonly file: CheckedFile } | { readonly text: string }>;
  /**
   * Shows a piece of the library on the stage (`App.openPiece()`).
   *
   * @param piece The piece and its bytes.
   * @param play True if the piece starts when its samples are ready.
   * @returns True if the piece shows.
   */
  openPiece(piece: LibraryPiece, play: boolean): Promise<boolean>;
  /** Plays the piece on the stage, as a click on the current demo does. */
  playCurrent(): void;
  /**
   * Shows the new title and the new composer of a piece of the user when the stage shows it.
   *
   * @param id The id.
   * @param title The title.
   * @param composer The composer, or an empty text.
   */
  renamePiece(id: string, title: string, composer: string): void;
  /**
   * Removes the link of a deleted piece from the address of the page. The piece keeps playing.
   *
   * @param id The id.
   */
  unlinkPiece(id: string): void;
  /**
   * Shows a message of design 2.8 with no button.
   *
   * @param text The text.
   */
  showMessage(text: string): void;
  /**
   * Renders one frame of the stage now, for the share image (design 10.4).
   *
   * @returns The canvas and the frame of the camera.
   */
  captureStage(): StageCapture;
  /** Closes the sheet of the phone layout after a selection in it (design 2.8). */
  closeSheet(): void;
  /**
   * Shows "Library" in the tab "Music", so that the user sees a new piece of the AI in its list
   * (design 11.8). The drawer opens on a screen wider than the phone layout.
   */
  showLibrary(): void;
  /**
   * Shows that "Save to the library" saved the file of the device (design 10.2): the row "Your
   * file" loses its button, and the tab "Music" shows "Library" with the row of the new piece.
   */
  showSavedFile(): void;
  /**
   * Shows why "Save to the library" cannot save the file of the device, at the row "Your file"
   * in place of the button (design 10.2).
   *
   * @param text The text.
   */
  showSaveError(text: string): void;
  /** Closes the drawer, so that the score editor has the stage (design 11.7). */
  closeDrawer(): void;
  /**
   * Makes the score text of MIDI bytes with `transcribe()` (design 11.3), with the seat names of
   * the piece on the stage. The chunk `sheet` loads at the first use.
   *
   * @param bytes The bytes of the piece on the stage.
   * @returns The text, or `null` for music that the score cannot hold.
   */
  transcribe(bytes: Uint8Array): Promise<string | null>;
  /**
   * Replaces the bytes of the piece of a library on the stage, and keeps its link and its title:
   * a draft of the editor or an older version (design 11.7).
   *
   * @param bytes The MIDI bytes.
   * @param text The score text of the bytes, or `null` to make it with `transcribe()`.
   * @param startSec The song time of the start, in seconds.
   * @param play True if the piece plays from the start when its samples are ready.
   * @returns True if the bytes show. False if a later selection replaced them.
   */
  replaceBytes(
    bytes: Uint8Array,
    text: string | null,
    startSec: number,
    play: boolean,
  ): Promise<boolean>;
  /**
   * Gives the piece on the stage the new head of a save or a restore (design 11.5), so that the
   * sheet music shows its text.
   *
   * @param id The id.
   * @param kind The kind of the new head.
   * @param text The score text of the new head, or `null` for the kind `midi`.
   */
  setHead(id: string, kind: RevisionKind, text: string | null): void;
  /** Plays or pauses the piece on the stage, as Space does (design 2.4). */
  togglePlay(): void;
  /** Checks the MIDI bytes of a score text with the file rules: `buildScore()` (design 11.4). */
  readonly checkBytes: BytesCheck;
  /**
   * Loads the chunk `editor` (design 10.10). The app loads it, so that the chunk `library` has no
   * dynamic import, which would split the preload helper of Vite out of the first download.
   *
   * @returns The module of the score editor and the AI screens.
   */
  loadEditor(): Promise<typeof EditorScreens>;
}
