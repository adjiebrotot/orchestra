import type {
  AiKeyInfo,
  PieceDetail,
  PieceSummary,
  ServerConfig,
} from '@pawchestra/core/contract/api.ts';
import type { LibraryHost } from '../host.ts';

/** The AI facts of the server and of the user (design 11.8). */
export interface AiState {
  readonly config: ServerConfig;
  readonly keys: readonly AiKeyInfo[];
  readonly freeLeft: number;
}

/** The parts of the library panel that the chunk `editor` uses (design 10.10, 11.9). */
export interface EditorContext {
  readonly host: LibraryHost;
  aiState(): Promise<AiState>;
  showPiece(piece: PieceSummary, play: boolean): Promise<boolean>;
  onPiece(piece: PieceSummary): void;
  onNewPiece(piece: PieceDetail): void;
  onFailure(error: Error, fallback: string): void;
  openKeys(opener: HTMLElement): void;
}
