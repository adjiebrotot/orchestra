import { plainBytes } from '@pawchestra/audio/plain-bytes.ts';
import type { LibraryPiece } from '../library/host.ts';
import { MAX_FILE_BYTES } from '@pawchestra/core/midi/parse.ts';
import { assignSeatsSteps } from '@pawchestra/core/score/seats.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { buildTimelineSteps } from '@pawchestra/core/score/timeline.ts';
import type { FileError } from '@pawchestra/core/score/types.ts';
import { CLOSE_DIALOG_LABEL, ModalDialog } from '../ui/modal-dialog.ts';
import { SPEEDS } from './bar-rules.ts';
import type { Speed } from './bar-rules.ts';
import type { CameraMode } from './camera-mode.ts';
import { DEMO_IDS, DEMOS } from '@pawchestra/core/contract/demos.ts';
import type { DemoId, StageFile } from '@pawchestra/core/contract/demos.ts';
import type { TitleLines } from '@pawchestra/core/contract/file-title.ts';
import type { SampleState } from './play-control.ts';
import type { SeatFlags } from './seat-flags.ts';
import type { SeatRowText } from './seat-text.ts';
import { runSliced } from '@pawchestra/render/slices.ts';

/**
 * The app gives these functions and values so that the chunk `agent` imports no module of the
 * first download: such an import makes common chunks (design 7.2, 12.6).
 */
export interface AgentTools {
  readonly run: <T>(steps: Steps<T>, live: () => boolean) => Promise<T | null>;
  readonly timelineSteps: typeof buildTimelineSteps;
  readonly seatSteps: typeof assignSeatsSteps;
  readonly plainBytes: typeof plainBytes;
  readonly dialog: (className: string, heading: string, ...content: Element[]) => ModalDialog;
  readonly demoIds: readonly DemoId[];
  readonly demos: typeof DEMOS;
  readonly speeds: readonly Speed[];
  /** In bytes (design 3.3). */
  readonly maxFileBytes: number;
}

export function agentTools(): AgentTools {
  return {
    run: runSliced,
    timelineSteps: buildTimelineSteps,
    seatSteps: assignSeatsSteps,
    plainBytes,
    dialog: (className, heading, ...content) =>
      new ModalDialog(className, heading, CLOSE_DIALOG_LABEL, ...content),
    demoIds: DEMO_IDS,
    demos: DEMOS,
    speeds: SPEEDS,
    maxFileBytes: MAX_FILE_BYTES,
  };
}

export type Strip = 'none' | 'note-lights' | 'sheet';

interface StagePiece {
  readonly file: StageFile | null;
  readonly libraryId: string | null;
  readonly title: TitleLines;
  readonly durationSec: number;
  readonly bytes: Uint8Array;
  readonly samples: SampleState;
  readonly played: boolean;
  readonly playWhenReady: boolean;
}

/** Plain stage values so that the first download holds no rule of the agent tools (design 12.3). */
export interface StageState {
  readonly piece: StagePiece | null;
  readonly playing: boolean;
  /** In seconds. */
  readonly songSec: number;
  readonly speed: Speed;
  /** From 0 to 100. */
  readonly volume: number;
  readonly muted: boolean;
  readonly camera: CameraMode;
  readonly noteLights: boolean;
  readonly sheet: boolean;
}

interface StageSeats {
  readonly rows: readonly SeatRowText[];
  readonly flags: readonly SeatFlags[];
  readonly audible: readonly boolean[];
}

export interface PlaybackChange {
  readonly playing?: boolean;
  readonly positionSec?: number;
  readonly speed?: Speed;
  readonly volume?: number;
  readonly muted?: boolean;
}

export interface ViewChange {
  readonly camera?: CameraMode;
  readonly strip?: Strip;
}

export type OpenFailure = FileError | 'load' | 'replaced';

/** The facade of the app for the agent tools (design 12.6). */
export interface AgentControls {
  readonly tools: AgentTools;
  readonly firstScreen: HTMLElement;
  state(): StageState;
  seats(): StageSeats | null;
  readonly editing: boolean;
  resumeAudio(): AudioContextState | null;
  selectDemo(id: DemoId, play: boolean): Promise<OpenFailure | null>;
  openBytes(
    bytes: Uint8Array,
    fileName: string,
    play: boolean,
    text: string | null,
  ): Promise<OpenFailure | null>;
  openPiece(piece: LibraryPiece, play: boolean): Promise<boolean>;
  /** Changes the playback in the order speed, volume, mute, position, and play (design 12.4). */
  setPlayback(change: PlaybackChange): 'no-piece' | 'not-ready' | null;
  setView(change: ViewChange): void;
  setSeatFlags(flags: readonly SeatFlags[]): void;
}
