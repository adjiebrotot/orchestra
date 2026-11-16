import { plainBytes } from '../audio/plain-bytes.ts';
import type { LibraryPiece } from '../library/host.ts';
import { MAX_FILE_BYTES } from '../midi/parse.ts';
import { assignSeatsSteps } from '../score/seats.ts';
import type { Steps } from '../score/steps.ts';
import { buildTimelineSteps } from '../score/timeline.ts';
import type { FileError } from '../score/types.ts';
import { CLOSE_DIALOG_LABEL, ModalDialog } from '../ui/modal-dialog.ts';
import { SPEEDS } from './bar-rules.ts';
import type { Speed } from './bar-rules.ts';
import type { CameraMode } from './camera-mode.ts';
import { DEMO_IDS, DEMOS } from './demos.ts';
import type { DemoId } from './demos.ts';
import { runSliced } from './slices.ts';

/** One demo for the tool `list_demos` (design 12.4). */
export interface AgentDemo {
  readonly id: DemoId;
  readonly title: string;
  readonly composer: string;
  /** The length in whole seconds. */
  readonly lengthSec: number;
}

/**
 * The functions and the values of the first download that the chunk `agent` uses. The app gives
 * them, so that the chunk imports no module of the first download: such an import makes common
 * chunks (design 7.2, 12.6).
 */
export interface AgentTools {
  /** Runs steps in slices of the main thread: `runSliced()` of `app/slices.ts`. */
  readonly run: <T>(steps: Steps<T>, live: () => boolean) => Promise<T | null>;
  /** Builds the timeline of MIDI bytes in steps: `buildTimelineSteps()` of `score/timeline.ts`. */
  readonly timelineSteps: typeof buildTimelineSteps;
  /** Gives the seats of a timeline in steps: `assignSeatsSteps()` of `score/seats.ts`. */
  readonly seatSteps: typeof assignSeatsSteps;
  /** Removes the gzip layer of a file: `plainBytes()` of `audio/plain-bytes.ts` (design 7.2). */
  readonly plainBytes: typeof plainBytes;
  /** Makes a modal dialog of design 2.8 with the close label of the page: `ModalDialog`. */
  readonly dialog: (className: string, heading: string, ...content: Element[]) => ModalDialog;
  /** The demos, in the order of the demo list (design 8.2). */
  readonly demos: readonly AgentDemo[];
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
    demos: DEMO_IDS.map((id) => {
      const { title, composer, lengthSec } = DEMOS[id];
      return { id, title, composer, lengthSec };
    }),
    speeds: SPEEDS,
    maxFileBytes: MAX_FILE_BYTES,
  };
}

/** The strip above the bar (design 2.8, 11.6). */
export type Strip = 'none' | 'note-lights' | 'sheet';

/** The piece on the stage, as the app gives it to the agent tools (design 12.3). */
export interface StagePiece {
  readonly source: 'demo' | 'device' | 'library';
  /** The id of the demo or of the piece of the library, or `null`. */
  readonly id: string | null;
  readonly title: string;
  /** The second title line: the composer, the name of a file, or an empty text. */
  readonly composer: string;
  readonly durationSec: number;
  /** The full URL that opens the piece (design 2.2, 10.3), or `null` for a piece of the device. */
  readonly link: string | null;
  /** The bytes that play. */
  readonly bytes: Uint8Array;
}

/** The state of the stage that the app gives to the agent tools (`AgentState` of design 12.3). */
export interface StageState {
  readonly piece: StagePiece | null;
  readonly transport: {
    /** `needs-user-gesture` comes from the agent tools, which know their wait (design 12.5). */
    readonly status: 'loading' | 'paused' | 'playing' | 'ended';
    readonly positionSec: number;
    readonly speed: Speed;
    /** The position of the volume slider, from 0 to 100. */
    readonly volume: number;
    readonly muted: boolean;
  };
  readonly view: { readonly camera: CameraMode; readonly strip: Strip };
}

/** One seat of the tool `list_seats` (design 12.4). */
export interface AgentSeat {
  readonly index: number;
  /** The name of the seat row, such as "Violins 1" (design 2.8). */
  readonly name: string;
  /** The players of the seat, such as "5 rabbits". */
  readonly animals: string;
  readonly muted: boolean;
  readonly soloed: boolean;
  /** True if the seat sounds (design 6.6). */
  readonly audible: boolean;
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
  /** Gives the seats of the piece, or an empty list with no piece. */
  seats(): AgentSeat[];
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
   * @returns `null` when the piece shows, else the reason.
   */
  openBytes(bytes: Uint8Array, fileName: string, play: boolean): Promise<OpenFailure | null>;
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
   * Sets the mute and the solo flags of the seats (design 6.6). A list replaces its flag for all
   * seats, and `null` keeps the flag.
   *
   * @param mute The seats to mute, or `null`.
   * @param solo The seats to play alone, or `null`.
   */
  setSeatFlags(mute: readonly number[] | null, solo: readonly number[] | null): void;
}
