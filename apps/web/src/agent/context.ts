import { piecePath } from '@pawchestra/core/contract/api.ts';
import type { AgentControls, Strip } from '../app/agent-controls.ts';
import type { CameraMode } from '../app/camera-mode.ts';
import { demoInfo } from '@pawchestra/core/contract/demos.ts';
import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import type { AgentIndicator } from './indicator.ts';
import { AGENT_LIMITS } from './limits.ts';

type LibraryStatus = 'off' | 'signed-out' | 'signed-in';

/** The piece on the stage for an agent (design 12.3). */
export interface AgentPiece {
  readonly source: 'demo' | 'device' | 'library';
  readonly id: string | null;
  readonly title: string;
  readonly composer: string;
  readonly durationSec: number;
  readonly link: string | null;
  readonly bytes: Uint8Array;
}

/** The state of the player for an agent (design 12.3). It holds no data of the account. */
export interface AgentState {
  readonly piece:
    | (Omit<AgentPiece, 'bytes'> & {
        readonly score: 'text' | 'from-midi';
      })
    | null;
  readonly transport: {
    readonly status: 'loading' | 'needs-user-gesture' | 'paused' | 'playing' | 'ended';
    readonly positionSec: number;
    readonly speed: number;
    /** From 0 to 100. */
    readonly volume: number;
    readonly muted: boolean;
  };
  readonly view: { readonly camera: CameraMode; readonly strip: Strip };
  readonly library: LibraryStatus;
}

export interface AgentDemo {
  readonly id: DemoId;
  readonly title: string;
  readonly composer: string;
  /** In whole seconds. */
  readonly lengthSec: number;
}

interface AgentSeat {
  readonly index: number;
  readonly name: string;
  readonly animals: string;
  readonly muted: boolean;
  readonly soloed: boolean;
  readonly audible: boolean;
}

/**
 * The entry of the page makes these loaders so that the chunk `agent` holds no dynamic import:
 * the Vite preload helper shared by two chunks became a chunk of the first download (design 7.2,
 * 12.6).
 */
export interface AgentLoaders {
  readonly scoreText: () => Promise<typeof import('./score-text.ts')>;
  readonly libraryTools: () => Promise<typeof import('./library-tools.ts')>;
}

/** The hint of a play that waits for a user gesture (design 12.5). */
export const GESTURE_HINT =
  'The browser starts the sound only after a user gesture. Ask the user to push the play button on the page once.';

export class AgentContext {
  readonly controls: AgentControls;
  readonly indicator: AgentIndicator;
  readonly loaders: AgentLoaders;
  /** The score text of an agent or of a `score` revision, keyed by MIDI bytes. */
  readonly texts = new WeakMap<Uint8Array, string>();
  readonly transcripts = new WeakMap<Uint8Array, string>();
  /** The bytes that an agent gave: their save asks no question (design 12.5). */
  readonly given = new WeakSet<Uint8Array>();
  library: LibraryStatus;
  #waiting = false;
  #watch: ReturnType<typeof setInterval> | undefined;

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

  piece(): AgentPiece | null {
    const piece = this.controls.state().piece;
    if (!piece) {
      return null;
    }
    const { file, libraryId, title, durationSec, bytes } = piece;
    let link: string | null = null;
    if (libraryId !== null) {
      link = new URL(piecePath(libraryId), location.href).href;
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

  demos(): AgentDemo[] {
    const { demoIds, demos } = this.controls.tools;
    return demoIds.map((id) => {
      const { title, composer, lengthSec } = demos[id] ?? demoInfo(id);
      return { id, title, composer, lengthSec };
    });
  }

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

  waitForGesture(): void {
    this.#setWaiting(true);
  }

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

const AUDIO_LOAD_MS = 5000;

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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
