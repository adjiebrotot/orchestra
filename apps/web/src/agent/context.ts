import type { AgentControls, Strip } from '../app/agent-controls.ts';
import type { CameraMode } from '../app/camera-mode.ts';
import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import type { AgentIndicator } from './indicator.ts';
import { AGENT_LIMITS } from './limits.ts';

/** The library status of `AgentState` (design 12.3): `off` in a build with no accounts. */
type LibraryStatus = 'off' | 'signed-out' | 'signed-in';

/** The piece on the stage for an agent (design 12.3), with the bytes that play. */
export interface AgentPiece {
  readonly source: 'demo' | 'device' | 'library';
  /** The id of the demo or of the piece of the library, or `null`. */
  readonly id: string | null;
  readonly title: string;
  readonly composer: string;
  readonly durationSec: number;
  /** The link that opens the piece (2.2, 10.3), or `null` for a piece of the device. */
  readonly link: string | null;
  readonly bytes: Uint8Array;
}

/** The state of the player for an agent (design 12.3). It holds no data of the account. */
export interface AgentState {
  readonly piece:
    | (Omit<AgentPiece, 'bytes'> & {
        /** `text` for a score text of an agent or of a `score` revision, else `from-midi`. */
        readonly score: 'text' | 'from-midi';
      })
    | null;
  readonly transport: {
    readonly status: 'loading' | 'needs-user-gesture' | 'paused' | 'playing' | 'ended';
    readonly positionSec: number;
    readonly speed: number;
    /** The position of the volume slider, from 0 to 100. */
    readonly volume: number;
    readonly muted: boolean;
  };
  readonly view: { readonly camera: CameraMode; readonly strip: Strip };
  /** `off` in a build with no accounts (10.1). */
  readonly library: LibraryStatus;
}

/** One demo for the tool `list_demos` (design 12.4). */
export interface AgentDemo {
  readonly id: DemoId;
  readonly title: string;
  readonly composer: string;
  /** The length in whole seconds. */
  readonly lengthSec: number;
}

/** One seat of the tool `list_seats` (design 12.4). */
interface AgentSeat {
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

/**
 * The loads of the lazy parts of the agent tools: the score code, which shares abcjs with the
 * chunk `sheet`, and the library tools (design 12.6). The entry of the page makes them, so that the
 * chunk `agent` holds no dynamic import. Such an import needs the preload helper of Vite, and a
 * helper that two chunks share became a chunk of the first download (design 7.2).
 */
export interface AgentLoaders {
  /** Loads the score code of `play_abc` and `get_score_text`. */
  readonly scoreText: () => Promise<typeof import('./score-text.ts')>;
  /** Loads the tools of the library group. */
  readonly libraryTools: () => Promise<typeof import('./library-tools.ts')>;
}

/** The hint of a play that waits for a user gesture (design 12.5). */
export const GESTURE_HINT =
  'The browser starts the sound only after a user gesture. Ask the user to push the play button on the page once.';

/** The shared parts of the agent tools: the app, the chip, and the facts of the pieces. */
export class AgentContext {
  readonly controls: AgentControls;
  readonly indicator: AgentIndicator;
  readonly loaders: AgentLoaders;
  /** The score text of the bytes of a piece: a text of an agent or of a `score` revision. */
  readonly texts = new WeakMap<Uint8Array, string>();
  /** The text of `transcribe()` of the bytes of a piece, so that a second page needs no work. */
  readonly transcripts = new WeakMap<Uint8Array, string>();
  /** The bytes that an agent gave: their save asks no question (design 12.5). */
  readonly given = new WeakSet<Uint8Array>();
  /** The library status of the session. */
  library: LibraryStatus;
  /** True while a play of an agent waits for a user gesture. */
  #waiting = false;
  #watch: ReturnType<typeof setInterval> | undefined;

  /**
   * Creates the context.
   *
   * @param controls The facade of the app.
   * @param indicator The agent chip.
   * @param loaders The loads of the lazy parts.
   * @param accounts True in a build with accounts (design 10.1).
   */
  constructor(
    controls: AgentControls,
    indicator: AgentIndicator,
    loaders: AgentLoaders,
    accounts: boolean,
  ) {
    this.controls = controls;
    this.indicator = indicator;
    this.loaders = loaders;
    this.library = accounts ? 'signed-out' : 'off';
  }

  /**
   * Gives the piece on the stage with its source and its link.
   *
   * @returns The piece, or `null` before the first piece.
   */
  piece(): AgentPiece | null {
    const piece = this.controls.state().piece;
    if (!piece) {
      return null;
    }
    const { file, libraryId, title, durationSec, bytes } = piece;
    let link: string | null = null;
    if (libraryId !== null) {
      link = new URL(`/m/${libraryId}`, location.href).href;
    } else if (file !== null) {
      link = new URL(`${import.meta.env.BASE_URL}#demo=${file}`, location.href).href;
    }
    return {
      source: file !== null ? 'demo' : libraryId === null ? 'device' : 'library',
      id: file ?? libraryId,
      title: title.title,
      composer: title.composer,
      durationSec,
      link,
      bytes,
    };
  }

  /**
   * Gives the state of the player for an agent (design 12.3).
   *
   * @returns The state.
   */
  state(): AgentState {
    const stage = this.controls.state();
    const piece = this.piece();
    const loaded = stage.piece;
    let status: AgentState['transport']['status'] = 'loading';
    if (stage.playing) {
      status = 'playing';
      this.#setWaiting(false);
    } else if (this.#waiting) {
      status = 'needs-user-gesture';
    } else if (loaded && loaded.samples !== 'loading') {
      const ended =
        loaded.samples === 'ready' && loaded.played && stage.songSec >= loaded.durationSec;
      status = ended ? 'ended' : 'paused';
    }
    let strip: Strip = 'none';
    if (stage.noteLights) {
      strip = 'note-lights';
    } else if (stage.sheet) {
      strip = 'sheet';
    }
    return {
      piece: piece && {
        source: piece.source,
        id: piece.id,
        title: piece.title,
        composer: piece.composer,
        durationSec: Math.round(piece.durationSec * 10) / 10,
        score: this.texts.has(piece.bytes) ? 'text' : 'from-midi',
        link: piece.link,
      },
      transport: {
        status,
        positionSec: Math.round(stage.songSec * 10) / 10,
        speed: stage.speed,
        volume: stage.volume,
        muted: stage.muted,
      },
      view: { camera: stage.camera, strip },
      library: this.library,
    };
  }

  /**
   * Gives the demos for the tool `list_demos`.
   *
   * @returns The demos, in the order of the demo list.
   */
  demos(): AgentDemo[] {
    const { demoIds, demos } = this.controls.tools;
    return demoIds.map((id) => {
      const { title, composer, lengthSec } = demos[id];
      return { id, title, composer, lengthSec };
    });
  }

  /**
   * Gives the seats of the piece for the tool `list_seats`.
   *
   * @returns The seats, or an empty list with no piece.
   */
  seats(): AgentSeat[] {
    const seats = this.controls.seats();
    if (!seats) {
      return [];
    }
    return seats.rows.map((row, index) => ({
      index,
      name: row.name,
      animals: row.animals,
      muted: seats.flags[index]?.muted ?? false,
      soloed: seats.flags[index]?.soloed ?? false,
      audible: seats.audible[index] ?? true,
    }));
  }

  /**
   * Resumes the audio context and waits `AGENT_LIMITS.resumeWaitMs` (design 12.5). The audio
   * module loads after the first frame of a piece, so the wait also covers its load.
   *
   * @returns True if the context runs, so that a play makes sound.
   */
  async audioRuns(): Promise<boolean> {
    const controls = this.controls;
    await until(() => controls.resumeAudio() !== null, AUDIO_LOAD_MS);
    if (controls.resumeAudio() === 'running') {
      return true;
    }
    await delay(AGENT_LIMITS.resumeWaitMs);
    return controls.resumeAudio() === 'running';
  }

  /**
   * Marks a play that waits for a user gesture: the first screen shows the line of the agent
   * until the music plays.
   */
  waitForGesture(): void {
    this.#setWaiting(true);
  }

  /**
   * Shows or hides the wait for a gesture, and follows the transport until the music plays.
   *
   * @param waiting True while a play waits.
   */
  #setWaiting(waiting: boolean): void {
    this.#waiting = waiting;
    this.indicator.showWaiting(waiting);
    clearInterval(this.#watch);
    if (waiting) {
      this.#watch = setInterval(() => {
        if (this.controls.state().playing) {
          this.#setWaiting(false);
        }
      }, 250);
    }
  }
}

/** The longest wait for the audio module, in milliseconds. */
const AUDIO_LOAD_MS = 5000;

/**
 * Waits until a test is true, or until a time ends. It tests every 100 ms.
 *
 * @param test The test.
 * @param maxMs The longest wait, in milliseconds.
 * @returns A promise that resolves when the test is true or the time ends.
 */
function until(test: () => boolean, maxMs: number): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (): void => {
      if (test() || performance.now() - start >= maxMs) {
        resolve();
      } else {
        setTimeout(step, 100);
      }
    };
    step();
  });
}

/**
 * Waits for a time.
 *
 * @param ms The time, in milliseconds.
 * @returns A promise that resolves after the time.
 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
