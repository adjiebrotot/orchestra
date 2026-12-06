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
 * The functions and the values of the first download that the chunk `agent` uses. The app gives
 * them, so that the chunk imports no module of the first download: such an import makes common
 * chunks (design 7.2, 12.6).
 */
export interface AgentTools {
  /** Runs steps in slices of the main thread: `runSliced()` of `scene/slices.ts`. */
  readonly run: <T>(steps: Steps<T>, live: () => boolean) => Promise<T | null>;
  /** Builds the timeline of MIDI bytes in steps: `buildTimelineSteps()` of `score/timeline.ts`. */
  readonly timelineSteps: typeof buildTimelineSteps;
  /** Gives the seats of a timeline in steps: `assignSeatsSteps()` of `score/seats.ts`. */
  readonly seatSteps: typeof assignSeatsSteps;
  /** Removes the gzip layer of a file: `plainBytes()` of `audio/plain-bytes.ts` (design 7.2). */
  readonly plainBytes: typeof plainBytes;
  /** Makes a modal dialog of design 2.8 with the close label of the page: `ModalDialog`. */
  readonly dialog: (className: string, heading: string, ...content: Element[]) => ModalDialog;
  /** The ids of the demos, in the order of the demo list (design 8.2). */
  readonly demoIds: readonly DemoId[];
  /** The texts and the length of each demo. */
  readonly demos: typeof DEMOS;
  /** The speeds of the speed menu (design 2.4). */
  readonly speeds: readonly Speed[];
  /** The largest MIDI file, in bytes: `MAX_FILE_BYTES` of the file rules (design 3.3). */
  readonly maxFileBytes: number;
}

/**
 * Gives the functions and the values of the first download for the chunk `agent`.
 *
 * @returns The tools.
 */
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

/** The strip above the bar (design 2.8, 11.6). */
export type Strip = 'none' | 'note-lights' | 'sheet';

/** The piece on the stage, as the app gives it to the agent tools. */
interface StagePiece {
  /** The demo or `perf-60.mid`, or `null` for a piece of the device or of a library. */
  readonly file: StageFile | null;
  /** The id of a piece of a library (design 10.3), or `null`. */
  readonly libraryId: string | null;
  readonly title: TitleLines;
  readonly durationSec: number;
  /** The bytes that play. */
  readonly bytes: Uint8Array;
  readonly samples: SampleState;
  /** True after the first play of the piece. */
  readonly played: boolean;
  /** True if the piece starts when its samples are ready (design 2.2). */
  readonly playWhenReady: boolean;
}

/**
 * The state of the stage with plain values. The agent tools make `AgentState` (design 12.3) from
 * it, so that the first download holds no rule of the tools.
 */
export interface StageState {
  readonly piece: StagePiece | null;
  readonly playing: boolean;
  /** The song time that the bar shows, in seconds. */
  readonly songSec: number;
  readonly speed: Speed;
  /** The position of the volume slider, from 0 to 100. */
  readonly volume: number;
  readonly muted: boolean;
  readonly camera: CameraMode;
  readonly noteLights: boolean;
  readonly sheet: boolean;
}

/** The seats of the piece for the tool `list_seats` (design 12.4). */
interface StageSeats {
  /** The texts of each seat row (design 2.8). */
  readonly rows: readonly SeatRowText[];
  /** The mute and the solo flags of each seat. A missing entry has no flag. */
  readonly flags: readonly SeatFlags[];
  /** True for each seat that sounds (design 6.6). */
  readonly audible: readonly boolean[];
}

/** The changes of the tool `set_playback`. A missing value stays. */
export interface PlaybackChange {
  readonly playing?: boolean;
  readonly positionSec?: number;
  readonly speed?: Speed;
  readonly volume?: number;
  readonly muted?: boolean;
}

/** The changes of the tool `set_view`. A missing value stays. */
export interface ViewChange {
  readonly camera?: CameraMode;
  readonly strip?: Strip;
}

/**
 * The reason that a new piece does not show: a reason of the file rules (design 3.3), `load` for a
 * demo file that did not load, or `replaced` when a later selection replaced it.
 */
export type OpenFailure = FileError | 'load' | 'replaced';

/**
 * The parts of the app that the agent tools use (design 12.6), from `App.agentControls()`. Each
 * method calls the function that a control of the UI calls, so the UI shows each change of an
 * agent. The values are plain.
 */
export interface AgentControls {
  /** The functions and the values of the first download. */
  readonly tools: AgentTools;
  /** The first screen with its large play button (design 2.2), for the line of a waiting play. */
  readonly firstScreen: HTMLElement;
  /** Gives the state of the stage. */
  state(): StageState;
  /** Gives the seats of the piece, or `null` with no piece. */
  seats(): StageSeats | null;
  /** Tells if the score editor holds a changed draft (design 11.7). */
  editing(): boolean;
  /**
   * Resumes the audio context, as a click does (design 12.5), and gives its state.
   *
   * @returns The state, or `null` before the audio module loads.
   */
  resumeAudio(): AudioContextState | null;
  /**
   * Shows a demo, as a row of the demo list does.
   *
   * @param id The demo.
   * @param play True if the piece starts when its samples are ready.
   * @returns `null` when the demo shows, else the reason.
   */
  selectDemo(id: DemoId, play: boolean): Promise<OpenFailure | null>;
  /**
   * Shows MIDI bytes as a file of the device, as a dropped file does (design 2.1, 10.1).
   *
   * @param bytes The bytes.
   * @param fileName The name of the file.
   * @param play True if the piece starts when its samples are ready.
   * @param text The score text of the bytes (`play_abc`), which the sheet music shows, or `null`.
   * @returns `null` when the piece shows, else the reason.
   */
  openBytes(
    bytes: Uint8Array,
    fileName: string,
    play: boolean,
    text: string | null,
  ): Promise<OpenFailure | null>;
  /**
   * Shows a piece of a library (`App.openPiece()`). A piece whose bytes play already only takes
   * the new title and link.
   *
   * @param piece The piece and its bytes.
   * @param play True if the piece starts when its samples are ready.
   * @returns True if the piece shows.
   */
  openPiece(piece: LibraryPiece, play: boolean): Promise<boolean>;
  /**
   * Changes the playback in the order speed, volume, mute, position, and play (design 12.4).
   *
   * @param change The changes.
   * @returns `no-piece` or `not-ready` for a change that cannot act, with no change, else `null`.
   */
  setPlayback(change: PlaybackChange): 'no-piece' | 'not-ready' | null;
  /**
   * Changes the camera mode and the strip, as the toggles of the bar do.
   *
   * @param change The changes.
   */
  setView(change: ViewChange): void;
  /**
   * Sets the mute and the solo flags of the seats (design 6.6), as the toggles of the seat list do.
   *
   * @param flags The new flags of each seat.
   */
  setSeatFlags(flags: readonly SeatFlags[]): void;
}
