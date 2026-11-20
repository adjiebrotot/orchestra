import type { AiKeyInfo, PieceDetail, PieceSummary, ServerConfig } from '../api.ts';
import type { LibraryHost } from '../host.ts';

/** The AI facts of the server and of the user, for the key line and the requests (design 11.8). */
export interface AiState {
  /** The settings of the server: the models and the key of the server. */
  readonly config: ServerConfig;
  /** The AI keys of the user, with the last four characters only. */
  readonly keys: readonly AiKeyInfo[];
  /** The free requests that remain today. */
  readonly freeLeft: number;
}

/**
 * The parts of the library panel that the chunk `editor` uses (design 10.10, 11.9): the host of
 * the app, the AI facts, and the changes of the list.
 */
export interface EditorContext {
  /** The parts of the app that the library uses. */
  readonly host: LibraryHost;
  /**
   * Reads the AI facts again, so that the key line and the free count are current.
   *
   * @returns The facts.
   */
  aiState(): Promise<AiState>;
  /**
   * Shows a piece of the user on the stage, as a click on its row does (design 10.2).
   *
   * @param piece The piece.
   * @param play True if the piece starts when its samples are ready.
   * @returns True if the piece shows.
   */
  showPiece(piece: PieceSummary, play: boolean): Promise<boolean>;
  /**
   * Replaces the row of a changed piece: a save or a restore changes its kind and its time.
   *
   * @param piece The piece.
   */
  onPiece(piece: PieceSummary): void;
  /**
   * Adds the row of a new piece of the AI, and plays the piece (design 11.8).
   *
   * @param piece The piece.
   */
  onNewPiece(piece: PieceDetail): void;
  /**
   * Replaces the row of a piece after "Change with AI" saved its new version, and tells the
   * result in the library (design 11.8). The dialog plays the new version before this call.
   *
   * @param piece The piece with its new head.
   */
  onChangedPiece(piece: PieceDetail): void;
  /**
   * Shows the text of a failed request. An ended session shows the signed-out library.
   *
   * @param error The error.
   * @param fallback The text of a failure with no answer.
   */
  onFailure(error: Error, fallback: string): void;
  /**
   * Opens the dialog "AI keys" (design 11.8).
   *
   * @param opener The control that opens it.
   */
  openKeys(opener: HTMLElement): void;
}
