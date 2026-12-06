import type { clockText, spokenTime } from '../app/time-text.ts';
import type { shareLink, shareStatusText } from '../app/share-link.ts';
import type { FileError, Score, SectionSize } from '@pawchestra/core/score/types.ts';
import type { ViewFrame } from '@pawchestra/core/shots/frame.ts';
import type { IconName } from '../ui/icons.ts';
import type { ModalDialog } from '../ui/modal-dialog.ts';
import type { BytesCheck } from '@pawchestra/core/notation/score-check.ts';
import type { DiscoverPiece, RevisionKind } from '@pawchestra/core/contract/api.ts';
import type * as EditorScreens from './editor/editor.ts';

export interface PageDemo {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  /** In whole seconds. */
  readonly lengthSec: number;
}

/** The parts of the app that the pages of the top nav use (design 2.3). */
interface PageHost {
  readonly demos: readonly PageDemo[];
  readonly featured: string;
  readonly currentDemo: string | null;
  /** The base path of the site, with a final `/`. */
  readonly base: string;
  readonly repositoryUrl: string;
  playDemo(id: string): void;
  showPage(page: 'stage' | 'discover' | 'create'): void;
  openCredits(opener: HTMLElement): void;
}

export interface CheckedScore {
  readonly score: Score;
  readonly size: SectionSize;
}

export interface CheckedFile extends CheckedScore {
  readonly bytes: Uint8Array;
}

/** A piece of a library for the stage (design 10.2, 10.3). */
export interface LibraryPiece {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  readonly sharedBy: string | null;
  readonly bytes: Uint8Array;
  readonly score: CheckedScore | null;
  readonly owner: boolean;
  readonly kind: RevisionKind;
  readonly text: string | null;
}

/** One rendered frame of the stage, for the share image (design 10.4). */
export interface StageCapture {
  /** Holds the frame only until the current task ends. */
  readonly canvas: HTMLCanvasElement;
  /** In CSS pixels, or `null` with no layout. */
  readonly frame: ViewFrame | null;
}

/**
 * The functions and the texts of the first download that the chunk `library` uses. The app gives
 * them, so that the chunk imports no module of the first download: such an import makes common
 * chunks (design 7.2, 10.10). Only `ui/dom.ts` is in a common chunk already.
 */
export interface LibraryTools {
  readonly icon: (name: IconName, className?: string) => SVGSVGElement;
  readonly dialog: (className: string, heading: string, ...content: Element[]) => ModalDialog;
  readonly clockText: typeof clockText;
  readonly spokenTime: typeof spokenTime;
  readonly shareLink: typeof shareLink;
  readonly shareStatusText: typeof shareStatusText;
  readonly fileTypes: string;
  readonly fileErrorText: (error: FileError) => string;
  readonly marks: {
    readonly paw: string;
    readonly wordmark: string;
    readonly wordmarkViewBox: string;
  };
}

/** The parts of the app that the library panel uses (design 10.2). */
export interface LibraryHost {
  readonly tools: LibraryTools;
  readonly pages: PageHost;
  readonly meter: HTMLElement;
  readonly currentId: string | null;
  /**
   * The public piece of another user that the address of the page opened (design 10.3), or `null`.
   */
  readonly linkedPiece: DiscoverPiece | null;
  checkFile(file: File): Promise<{ readonly file: CheckedFile } | { readonly text: string }>;
  openPiece(piece: LibraryPiece, play: boolean): Promise<boolean>;
  playCurrent(): void;
  renamePiece(id: string, title: string, composer: string): void;
  unlinkPiece(id: string): void;
  showMessage(text: string): void;
  captureStage(): StageCapture;
  showLibrary(): void;
  showSavedFile(): void;
  showSaveError(text: string): void;
  closeDrawer(): void;
  transcribe(bytes: Uint8Array): Promise<string | null>;
  /** `startSec` is in seconds. */
  replaceBytes(
    bytes: Uint8Array,
    text: string | null,
    startSec: number,
    play: boolean,
  ): Promise<boolean>;
  setHead(id: string, kind: RevisionKind, text: string | null): void;
  togglePlay(): void;
  readonly checkBytes: BytesCheck;
  /**
   * Loads the chunk `editor` (design 10.10). The app loads it, so that the chunk `library` has no
   * dynamic import, which would split the preload helper of Vite out of the first download.
   */
  loadEditor(): Promise<typeof EditorScreens>;
}
