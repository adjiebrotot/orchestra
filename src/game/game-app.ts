import { playWithSilentSwitch, warmAudioOutput } from '../app/audio-session.ts';
import { DEFAULT_VOLUME, volumeGain } from '../app/bar-rules.ts';
import { DEFAULT_DEMO, DEMO_IDS, DEMOS, demoUrl, isDemoId } from '../app/demos.ts';
import type { DemoId } from '../app/demos.ts';
import { mixOfQuery } from '../app/mix-query.ts';
import { planFileSteps } from '../app/scene-plan.ts';
import type { PlannedScore, ScoreScene } from '../app/scene-plan.ts';
import { playerCounts, seatRows } from '../app/seat-text.ts';
import { runSliced } from '../app/slices.ts';
import { STOPPED, followSongTime, setPlaying, startPlay } from '../app/transport.ts';
import type { PlayState } from '../app/transport.ts';
import { pieceGainDb } from '../audio/demo-loudness.ts';
import type { MixName } from '../audio/output-chain.ts';
import type { LoadProgress, WorkletPlayer } from '../audio/player.ts';
import { fetchPlainBytes } from '../audio/plain-bytes.ts';
import type { Vec3 } from '../models/tuples.ts';
import { createScenePose, poseAt } from '../pose/pose-at.ts';
import type { ScenePoseBuffer } from '../pose/pose-at.ts';
import type { PreparedLayout, StageScene } from '../scene/stage-scene.ts';
import { stageMix } from '../score/stage-mix.ts';
import type { ChannelMix } from '../score/stage-mix.ts';
import type { Steps } from '../score/steps.ts';
import type { Score } from '../score/types.ts';
import { createCameraPose } from '../shots/camera-at.ts';
import { BAR_COVER } from '../shots/frame.ts';
import type { FrameCover } from '../shots/frame.ts';
import type { CameraPoseBuffer } from '../shots/types.ts';
import { bestKey, localStorageOf, readBest, readOffset, writeBest, writeOffset } from './best.ts';
import type { BestTable } from './best.ts';
import { gameCamera, seatCenter } from './camera.ts';
import { LANE_COUNTS, LEVELS, buildChart, partChoices } from './chart.ts';
import type { Level, PartChoice } from './chart.ts';
import { GameUi, LEVEL_TEXT, scoreText } from './game-ui.ts';
import type { PartRow, PieceRow, StartView } from './game-ui.ts';
import { Performance, SPOTLIGHT_MIN, gradeOf } from './judge.ts';
import type { PlayEvent } from './judge.ts';
import { NoteField, laneAt } from './note-field.ts';
import { playMissSound } from './sounds.ts';
import { ACCENT } from './textures.ts';

/**
 * The physical key of each of the four lanes, by `KeyboardEvent.code` (design 2.9). With two
 * lanes, the left keys press the left lane.
 */
const KEY_LANES: ReadonlyMap<string, number> = new Map([
  ['KeyD', 0],
  ['KeyF', 1],
  ['KeyJ', 2],
  ['KeyK', 3],
  ['ArrowLeft', 0],
  ['ArrowDown', 1],
  ['ArrowUp', 2],
  ['ArrowRight', 3],
]);

/** The labels of the keys on the pads. */
const KEY_LABELS = ['D', 'F', 'J', 'K'] as const;

/** The song seconds from the seat to the pad, for each level (design 2.9). */
const LOOK_AHEAD_SEC: Readonly<Record<Level, number>> = { easy: 4.4, medium: 3.6, hard: 3 };

/** The wall seconds from the song end to the results, so that the conductor bows first. */
const RESULTS_DELAY_SEC = 2.4;

/** A seat that a miss silenced sounds again after this time, or at its next hit (design 2.9). */
const MISS_SILENCE_SEC = 2;

/** The time of the fade of the stage before a new piece builds, in milliseconds. */
const COVER_MS = 220;

/** The speed of the song. The game plays at the speed of the score. */
const RATE = 1;

/** The section size of the scores of the game (design 3.8). */
const SECTION_SIZE = 'auto';

/** The rate at which the camera follows its goal, in 1/s. */
const CAMERA_FOLLOW = 2.2;

/** The width of the menu panel of a wide window and its margin, in CSS pixels (`game.css`). */
const MENU_COVER = 440;

/** The texts of the part of the whole orchestra (design 2.9). */
const ORCHESTRA_TEXT = {
  name: 'The whole orchestra',
  animals: 'You conduct each section',
} as const;

/** The phases of the game. */
type Phase = 'menu' | 'play' | 'paused' | 'results';

/** The flags of a seat for the light of the stage (`StageScene.solo()`). */
interface SoloFlag {
  readonly soloed: boolean;
}

/** The piece of the game: its score, its scene, and the load of its samples. */
interface GamePiece {
  readonly id: DemoId;
  readonly score: Score;
  readonly scene: ScoreScene;
  readonly mix: readonly ChannelMix[];
  readonly poses: ScenePoseBuffer;
  readonly parts: readonly PartChoice[];
  readonly rows: readonly PartRow[];
  /** The middle of the heads of each seat, or `null` for a seat with no player. */
  readonly seatPoints: readonly (Vec3 | null)[];
  samples: 'loading' | 'ready' | 'failed';
  progress: LoadProgress | null;
}

/** The selection of the URL hash: `#demo=<id>&part=<n>&level=<level>` (design 2.9). */
interface HashChoice {
  readonly demo: DemoId;
  readonly part: number | null;
  readonly level: Level;
}

/**
 * Reads the selection of the URL hash.
 *
 * @param hash The hash, with its `#`.
 * @returns The demo, the part, and the level.
 */
function hashChoice(hash: string): HashChoice {
  const params = new URLSearchParams(hash.slice(1));
  const demo = params.get('demo') ?? '';
  const part = Number.parseInt(params.get('part') ?? '', 10);
  const level = LEVELS.find((name) => name === params.get('level')) ?? 'medium';
  return {
    demo: isDemoId(demo) ? demo : DEFAULT_DEMO,
    part: Number.isFinite(part) ? part : null,
    level,
  };
}

/**
 * Formats a length in seconds as minutes and seconds.
 *
 * @param seconds The length.
 * @returns For example "3:44".
 */
function lengthText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The rows of the piece list, one for each demo. */
const PIECE_ROWS: readonly PieceRow[] = DEMO_IDS.map((id) => ({
  id,
  title: DEMOS[id].title,
  composer: DEMOS[id].composer,
  length: lengthText(DEMOS[id].lengthSec),
}));

/**
 * Moves a value toward a goal by a share.
 *
 * @param value The value.
 * @param goal The goal.
 * @param share The share, from 0 to 1.
 * @returns The new value.
 */
function approach(value: number, goal: number, share: number): number {
  return value + (goal - value) * share;
}

/**
 * Gives the key of a part for the best plays: `all` for the whole orchestra, else the seat.
 *
 * @param part The part.
 * @returns The key.
 */
function partKey(part: PartChoice): string {
  return part.seats.length > 1 ? 'all' : String(part.seats[0] ?? 0);
}

/**
 * The game page (design 2.9): it builds a piece on the stage, loads its samples, runs the menu,
 * the play, the pause, and the results, and draws the stage and the notes in each frame.
 */
export class GameApp {
  readonly #scene: StageScene;
  readonly #field: NoteField;
  readonly #ui: GameUi;
  readonly #stageCanvas: HTMLCanvasElement;
  readonly #touch: boolean;
  /** The number of lanes: four, or two on a touch screen (design 2.9). */
  readonly #lanes: number;
  readonly #storage: Storage | null;
  readonly #mix: MixName = mixOfQuery(window.location.search);
  /**
   * True with the query `autoplay` on the dev server: the page hits each note at its time, so
   * that a probe sees the effects of a perfect play (design 2.9).
   */
  readonly #autoplay =
    import.meta.env.DEV && new URLSearchParams(window.location.search).has('autoplay');
  /**
   * The start point of each play in song seconds: 0, or the query `from` on the dev server, so
   * that a probe reaches the results soon.
   */
  readonly #devFrom = import.meta.env.DEV
    ? Math.max(0, Number(new URLSearchParams(window.location.search).get('from') ?? 0) || 0)
    : 0;
  readonly #audioOutput: Promise<void>;
  #player: WorkletPlayer | null = null;
  #audioStarted = false;
  #piece: GamePiece | null = null;
  #pieceId: DemoId;
  /** The index of the part of the user in the parts of the piece, or `null`. */
  #part: number | null;
  #level: Level;
  #phase: Phase = 'menu';
  #state: PlayState = STOPPED;
  #songTime = 0;
  /** The start point of the last play, in song seconds, for the count-in text. */
  #startSec = 0;
  #performance: Performance | null = null;
  /** The wall time until which a miss silences each seat, by the seat (design 2.9). */
  readonly #silentUntil = new Map<number, number>();
  /** The number of keys and fingers that press each lane. */
  readonly #pressCounts: number[];
  /** The lane of each finger on the touch layer. */
  readonly #pointerLanes = new Map<number, number>();
  /** The keys that press a lane now, so that a held key does not count two times. */
  readonly #heldKeys = new Set<string>();
  #offsetMs: number;
  readonly #best: BestTable;
  /** The wall time of the song end, or `null`. */
  #endedAtSec: number | null = null;
  /** True if the play starts when the samples are ready. */
  #startWhenReady = false;
  /** The number of the last selection of a piece. A later selection replaces a build. */
  #request = 0;
  #lastBuild: Promise<unknown> = Promise.resolve();
  /** The camera of the last frame, which follows its goal. */
  readonly #camera: CameraPoseBuffer = createCameraPose();
  /** The goal of the camera in this frame. */
  readonly #cameraGoal: CameraPoseBuffer = createCameraPose();
  #cameraReady = false;
  /** The wall time of the last frame, in seconds. */
  #lastWall: number | null = null;
  /** The eased share of the spotlight, from 0 to 1. */
  #spotShare = 0;
  /** The flags with no soloed seat. */
  readonly #noSolo: readonly SoloFlag[] = [];
  /** The flags that light the seat of the part, made again for a new part. */
  #partSolo: readonly SoloFlag[] = [];
  /** The middle of the seat of a part of one seat, or `null` for the whole orchestra. */
  #partPoint: Vec3 | null = null;

  /**
   * Starts the game on the stage canvas.
   *
   * @param stageCanvas The canvas of the stage.
   * @param scene The 3D scene on the stage canvas.
   */
  constructor(stageCanvas: HTMLCanvasElement, scene: StageScene) {
    this.#stageCanvas = stageCanvas;
    this.#scene = scene;
    this.#touch = window.matchMedia('(pointer: coarse)').matches;
    this.#lanes = this.#touch ? LANE_COUNTS.touch : LANE_COUNTS.keys;
    this.#pressCounts = Array.from({ length: this.#lanes }, () => 0);
    this.#field = new NoteField(this.#lanes, this.#touch ? null : KEY_LABELS);
    this.#storage = localStorageOf(window);
    this.#best = readBest(this.#storage);
    this.#offsetMs = readOffset(this.#storage);
    this.#audioOutput = warmAudioOutput(navigator);
    const choice = hashChoice(window.location.hash);
    this.#pieceId = choice.demo;
    this.#part = choice.part;
    this.#level = choice.level;
    this.#ui = new GameUi(
      document.body,
      {
        onPiece: (id) => {
          this.#selectPiece(id, null);
        },
        onPart: (part) => {
          this.#setPart(part);
        },
        onLevel: (level) => {
          this.#level = level;
          this.#showMenu();
        },
        onOffset: (offsetMs) => {
          this.#offsetMs = offsetMs;
          writeOffset(this.#storage, offsetMs);
          this.#showMenu();
        },
        onStart: () => {
          this.#clickStart();
        },
        onPause: () => {
          this.#pause();
        },
        onResume: () => {
          this.#resume();
        },
        onRestart: () => {
          this.#restart();
        },
        onMenu: () => {
          this.#toMenu();
        },
        onSpotlight: () => {
          this.#startSpotlight();
        },
      },
      this.#touch,
    );
    this.#listen(this.#ui.touchLayer);
    stageCanvas.addEventListener('webglcontextrestored', () => {
      const steps = this.#scene.restoreSteps();
      const run = this.#lastBuild.then(async () => runSliced(steps, () => true));
      this.#lastBuild = run.catch(() => null);
      run.catch(reportError);
    });
    this.#showMenu();
    this.#selectPiece(this.#pieceId, this.#part);
  }

  /**
   * Connects the keys, the fingers on the touch layer, and the visibility of the tab.
   *
   * @param touchLayer The layer of the touch areas of the lanes.
   */
  #listen(touchLayer: HTMLElement): void {
    window.addEventListener('keydown', (event) => {
      this.#keyDown(event);
    });
    window.addEventListener('keyup', (event) => {
      const lane = this.#laneOfKey(event.code);
      if (lane !== undefined && this.#heldKeys.delete(event.code)) {
        this.#release(lane);
      }
    });
    window.addEventListener('blur', () => {
      this.#releaseAll();
    });
    touchLayer.addEventListener('pointerdown', (event) => {
      const screen = this.#field.screen;
      if (this.#phase !== 'play' || !screen) {
        return;
      }
      const lane = laneAt(screen, event.clientX, event.clientY);
      if (lane === null) {
        return;
      }
      event.preventDefault();
      touchLayer.setPointerCapture(event.pointerId);
      this.#pointerLanes.set(event.pointerId, lane);
      this.#press(lane, event.timeStamp);
    });
    const lift = (event: PointerEvent): void => {
      const lane = this.#pointerLanes.get(event.pointerId);
      if (lane !== undefined) {
        this.#pointerLanes.delete(event.pointerId);
        this.#release(lane);
      }
    };
    touchLayer.addEventListener('pointerup', lift);
    touchLayer.addEventListener('pointercancel', lift);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && this.#phase === 'play') {
        this.#pause();
      }
    });
  }

  /**
   * Gives the lane of a key.
   *
   * @param code The `KeyboardEvent.code` of the key.
   * @returns The lane, or `undefined` for a key of no lane.
   */
  #laneOfKey(code: string): number | undefined {
    const lane = KEY_LANES.get(code);
    return lane === undefined ? undefined : Math.floor((lane * this.#lanes) / LANE_COUNTS.keys);
  }

  /**
   * Does the action of a key (design 2.9).
   *
   * @param event The key event.
   */
  #keyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const phase = this.#phase;
    const lane = this.#laneOfKey(event.code);
    if (phase === 'play') {
      if (lane !== undefined) {
        event.preventDefault();
        if (!event.repeat && !this.#heldKeys.has(event.code)) {
          this.#heldKeys.add(event.code);
          this.#press(lane, event.timeStamp);
        }
      } else if (event.code === 'Space') {
        event.preventDefault();
        this.#startSpotlight();
      } else if (event.code === 'Escape' || event.code === 'KeyP') {
        event.preventDefault();
        this.#pause();
      }
      return;
    }
    if (phase === 'paused' && (event.code === 'Escape' || event.code === 'KeyP')) {
      event.preventDefault();
      this.#resume();
    } else if (phase === 'results' && event.code === 'KeyR') {
      event.preventDefault();
      this.#restart();
    } else if (phase === 'results' && event.code === 'Escape') {
      event.preventDefault();
      this.#toMenu();
    }
  }

  /**
   * Gives the song time of an input event: the heard song time, less the time since the event,
   * plus the offset of the user (design 2.9).
   *
   * @param stampMs The `timeStamp` of the event, in milliseconds.
   * @returns Song seconds.
   */
  #songAt(stampMs: number): number {
    const player = this.#player;
    const now = player ? player.now() : this.#songTime;
    const late = Math.max(0, (performance.now() - stampMs) / 1000);
    return now - late * RATE + this.#offsetMs / 1000;
  }

  /**
   * Presses a lane: a key or a finger.
   *
   * @param lane The lane.
   * @param stampMs The `timeStamp` of the event.
   */
  #press(lane: number, stampMs: number): void {
    this.#pressCounts[lane] = (this.#pressCounts[lane] ?? 0) + 1;
    const run = this.#performance;
    if (!run || this.#phase !== 'play' || !this.#state.transport.playing) {
      return;
    }
    this.#handle(run.tap(lane, this.#songAt(stampMs), RATE));
  }

  /**
   * Releases a lane. The last key or finger on the lane ends its hold.
   *
   * @param lane The lane.
   */
  #release(lane: number): void {
    const count = Math.max(0, (this.#pressCounts[lane] ?? 0) - 1);
    this.#pressCounts[lane] = count;
    const run = this.#performance;
    if (count === 0 && run && this.#phase === 'play') {
      this.#handle(run.release(lane, this.#songAt(performance.now())));
    }
  }

  /** Releases each lane, for a pause or a blur of the window. */
  #releaseAll(): void {
    this.#heldKeys.clear();
    this.#pointerLanes.clear();
    const run = this.#performance;
    for (let lane = 0; lane < this.#lanes; lane++) {
      this.#pressCounts[lane] = 0;
      if (run) {
        this.#handle(run.release(lane, this.#songTime));
      }
    }
  }

  /**
   * Shows the events of the play. A miss silences the seat of its note until the next hit of the
   * seat, for at most {@link MISS_SILENCE_SEC} (design 2.9).
   *
   * @param events The events.
   */
  #handle(events: readonly PlayEvent[]): void {
    const run = this.#performance;
    if (!run) {
      return;
    }
    const nowMs = performance.now();
    for (const event of events) {
      this.#field.show(event, run.chart, nowMs);
      switch (event.kind) {
        case 'miss': {
          this.#ui.showCallout('miss');
          const seat = run.chart.notes[event.note]?.seatIndex;
          if (seat !== undefined) {
            this.#silence(seat, nowMs / 1000 + MISS_SILENCE_SEC);
          }
          const player = this.#player;
          if (player) {
            playMissSound(player.context, volumeGain(DEFAULT_VOLUME, false));
          }
          break;
        }
        case 'hit': {
          this.#ui.showCallout(event.judgment);
          const seat = run.chart.notes[event.note]?.seatIndex;
          if (seat !== undefined) {
            this.#silence(seat, null);
          }
          break;
        }
        case 'combo':
          this.#ui.showBanner(`${event.combo} in a row`);
          break;
        case 'gold':
          this.#ui.showBanner('Gold phrase');
          break;
        case 'spotlight':
          if (event.on) {
            this.#ui.showBanner('Spotlight');
          }
          break;
        case 'roll':
          this.#ui.showRollTaps(event.taps, event.goal);
          break;
        case 'hold-end':
          break;
      }
    }
  }

  /**
   * Silences a seat until a wall time, or makes it sound again.
   *
   * @param seat The seat.
   * @param untilSec The wall time of the end of the silence, or `null` to make it sound now.
   */
  #silence(seat: number, untilSec: number | null): void {
    const silent = this.#silentUntil.has(seat);
    if (untilSec === null) {
      this.#silentUntil.delete(seat);
    } else {
      this.#silentUntil.set(seat, untilSec);
    }
    const now = this.#silentUntil.has(seat);
    if (silent !== now && this.#piece?.samples === 'ready') {
      this.#player?.setSeatAudible(seat, !now);
    }
  }

  /**
   * Makes each seat sound again whose silence ended.
   *
   * @param wall The wall time, in seconds.
   */
  #followSilence(wall: number): void {
    for (const [seat, until] of this.#silentUntil) {
      if (wall >= until) {
        this.#silence(seat, null);
      }
    }
  }

  /** Makes each silenced seat sound again. */
  #clearSilence(): void {
    // A delete during the loop over a map is safe: the loop skips the deleted entry.
    for (const seat of this.#silentUntil.keys()) {
      this.#silence(seat, null);
    }
  }

  /** Starts the spotlight when the meter allows it (design 2.9). */
  #startSpotlight(): void {
    const run = this.#performance;
    if (run && this.#phase === 'play') {
      this.#handle(run.startSpotlight());
    }
  }

  /**
   * Writes the selection into the URL hash, so that a copied link opens it (design 2.9). The hash
   * adds no entry to the history.
   */
  #writeHash(): void {
    const params = new URLSearchParams({ demo: this.#pieceId, level: this.#level });
    if (this.#part !== null) {
      params.set('part', String(this.#part));
    }
    const hash = `#${params.toString()}`;
    if (window.location.hash !== hash) {
      const { pathname, search } = window.location;
      history.replaceState(history.state, '', `${pathname}${search}${hash}`);
    }
  }

  /**
   * Gives the selected part of the current piece.
   *
   * @returns The part, or `null`.
   */
  #currentPart(): PartChoice | null {
    const piece = this.#piece;
    if (!piece || piece.id !== this.#pieceId || this.#part === null) {
      return null;
    }
    return piece.parts[this.#part] ?? null;
  }

  /** Shows the menu with the current selection. */
  #showMenu(): void {
    const piece = this.#piece?.id === this.#pieceId ? this.#piece : null;
    const part = this.#currentPart();
    const best = part
      ? this.#best.get(bestKey(this.#pieceId, partKey(part), this.#level))
      : undefined;
    this.#ui.showMenu({
      pieces: PIECE_ROWS,
      piece: this.#pieceId,
      parts: piece ? piece.rows : null,
      part: this.#part,
      level: this.#level,
      best: best ? `Best: ${scoreText(best.score)} (${best.grade})` : null,
      offsetMs: this.#offsetMs,
    });
    this.#writeHash();
  }

  /**
   * Selects the part of the user, and lights its seat on the stage.
   *
   * @param index The index of the part in the parts of the piece.
   */
  #setPart(index: number): void {
    const piece = this.#piece;
    const part = piece?.parts[index];
    if (!piece || !part) {
      return;
    }
    this.#part = index;
    const single = part.seats.length === 1 ? (part.seats[0] ?? null) : null;
    this.#partSolo =
      single === null ? [] : piece.score.seats.map((_, i) => ({ soloed: i === single }));
    this.#partPoint = single === null ? null : (piece.seatPoints[single] ?? null);
    this.#showMenu();
  }

  /**
   * Fades the stage out or in. A build of a new scene stops the frames, so the stage fades out
   * first.
   *
   * @param covered True to fade out.
   * @returns The end of the fade.
   */
  async #cover(covered: boolean): Promise<void> {
    this.#stageCanvas.classList.toggle('covered', covered);
    await new Promise((resolve) => {
      setTimeout(resolve, covered ? COVER_MS : 0);
    });
  }

  /**
   * Shows a demo on the stage and loads its samples (design 2.9). A later selection replaces it.
   *
   * @param id The demo.
   * @param part The part to select, or `null` for the first part.
   */
  #selectPiece(id: DemoId, part: number | null): void {
    if (this.#piece?.id === id && this.#pieceId === id) {
      return;
    }
    const ticket = ++this.#request;
    this.#pieceId = id;
    this.#part = null;
    this.#startWhenReady = false;
    this.#showMenu();
    const live = (): boolean => ticket === this.#request;
    const run = async (): Promise<void> => {
      if (this.#piece) {
        await this.#cover(true);
      }
      const bytes = await fetchPlainBytes(demoUrl(id, import.meta.env.BASE_URL));
      if (!live()) {
        return;
      }
      const built = await this.#build(planFileSteps(bytes, SECTION_SIZE, id), live);
      if (!built) {
        return;
      }
      this.#showPiece(id, built.score, built.scene, built.prepared, part);
      await this.#cover(false);
    };
    run().catch((error: Error) => {
      reportError(error);
      if (live()) {
        this.#ui.showStart({ label: 'The music did not load. Select it again.', ready: false });
        void this.#cover(false);
      }
    });
  }

  /**
   * Builds the score, the plans, and the 3D scene of a file in slices of the main thread (design
   * 7.2), after the build before it.
   *
   * @param planned The steps of the score and its plans.
   * @param live Tells if the result is still needed.
   * @returns The score, its scene, and its 3D scene, or `null` if a later selection replaced it.
   */
  async #build(
    planned: Steps<PlannedScore>,
    live: () => boolean,
  ): Promise<(PlannedScore & { readonly prepared: PreparedLayout }) | null> {
    const scene = this.#scene;
    const steps = (function* (): Steps<PlannedScore & { readonly prepared: PreparedLayout }> {
      const { score, scene: plans } = yield* planned;
      poseAt(plans.plan, 0, 0, STOPPED.transport, [], createScenePose(plans.plan));
      yield;
      const prepared = yield* scene.prepareSteps(plans.layout, plans.models);
      return { score, scene: plans, prepared };
    })();
    const run = this.#lastBuild.then(async () => {
      const built = await runSliced(steps, live);
      if (!built) {
        scene.cancelBuild();
      }
      return built;
    });
    this.#lastBuild = run.catch(() => null);
    return run;
  }

  /**
   * Shows a built piece, selects its part, places the lanes at its podium, and loads its samples.
   *
   * @param id The demo.
   * @param score The score.
   * @param scene The scene of the score.
   * @param prepared The 3D scene.
   * @param part The part to select, or `null` for the first part.
   */
  #showPiece(
    id: DemoId,
    score: Score,
    scene: ScoreScene,
    prepared: PreparedLayout,
    part: number | null,
  ): void {
    if (this.#state.transport.playing) {
      this.#player?.pause();
    }
    this.#state = STOPPED;
    this.#performance = null;
    this.#silentUntil.clear();
    this.#phase = 'menu';
    this.#ui.showPhase('menu');
    const parts = partChoices(score);
    const counts = playerCounts(scene.plan.players, score.seats.length);
    const texts = seatRows(score.seats, counts, score.soloist);
    const rows: PartRow[] = parts.map((choice, i) => {
      const seat = choice.seats.length === 1 ? choice.seats[0] : undefined;
      const text = seat === undefined ? undefined : texts[seat];
      return {
        part: i,
        name: text?.name ?? ORCHESTRA_TEXT.name,
        animals: text?.animals ?? ORCHESTRA_TEXT.animals,
        color: text?.color ?? ACCENT,
        stars: choice.stars,
      };
    });
    const seatPoints = score.seats.map((_, i) => seatCenter(scene.layout, scene.plan, i));
    this.#piece = {
      id,
      score,
      scene,
      mix: stageMix(score, scene.layout),
      poses: createScenePose(scene.plan),
      parts,
      rows,
      seatPoints,
      samples: 'loading',
      progress: null,
    };
    this.#field.place(scene.layout.podium, seatPoints);
    this.#scene.show(prepared);
    this.#cameraReady = false;
    const first = part !== null && part < parts.length ? part : parts.length > 0 ? 0 : null;
    if (first === null) {
      this.#part = null;
      this.#partSolo = [];
      this.#partPoint = null;
      this.#showMenu();
    } else {
      this.#setPart(first);
    }
    document.title = `${DEMOS[id].title} · Play along · Pawchestra`;
    this.#loadAudio(this.#piece);
  }

  /**
   * Loads the samples of a piece into the player. The play starts when they are ready and the
   * user clicked "Start".
   *
   * @param piece The piece.
   */
  #loadAudio(piece: GamePiece): void {
    const player = this.#player;
    if (!player) {
      return;
    }
    const gainDb = pieceGainDb(piece.id, this.#mix);
    player
      .load({ ...piece.score, mix: piece.mix, gainDb }, (progress) => {
        piece.progress = progress;
      })
      .then(() => {
        piece.samples = 'ready';
        if (piece === this.#piece && this.#startWhenReady) {
          this.#begin();
        }
      })
      .catch((error: Error) => {
        if (error.name !== 'LoadReplacedError') {
          console.error(error);
          piece.samples = 'failed';
        }
      });
  }

  /**
   * Loads the audio module after the first frame of the scene (design 6.3, 7.2), and loads the
   * samples of the current piece.
   */
  async #startAudio(): Promise<void> {
    const { WorkletPlayer } = await import('../audio/player.ts');
    await this.#audioOutput;
    const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
    playWithSilentSwitch(navigator);
    const player = new WorkletPlayer(
      baseUrl,
      (error) => {
        console.error(error);
        if (this.#phase === 'play') {
          this.#pause();
        }
      },
      this.#mix,
    );
    player.setRate(RATE);
    player.setVolume(volumeGain(DEFAULT_VOLUME, false));
    this.#player = player;
    if (this.#piece) {
      this.#loadAudio(this.#piece);
    }
  }

  /** Does the action of "Start": the play starts now, or when the samples are ready. */
  #clickStart(): void {
    const piece = this.#piece;
    if (!piece || !this.#currentPart()) {
      return;
    }
    // The click is a user gesture, so the audio context can start (design 2.4).
    this.#player?.context.resume().catch(() => undefined);
    if (piece.samples === 'failed') {
      piece.samples = 'loading';
      this.#startWhenReady = true;
      this.#loadAudio(piece);
      return;
    }
    if (piece.samples !== 'ready') {
      this.#startWhenReady = !this.#startWhenReady;
      return;
    }
    this.#begin();
  }

  /** Starts a new play of the selection from the song start, with the count-in. */
  #begin(): void {
    const piece = this.#piece;
    const player = this.#player;
    const part = this.#currentPart();
    if (!piece || !player || !part || piece.samples !== 'ready') {
      return;
    }
    this.#startWhenReady = false;
    const chart = buildChart(piece.score, part.seats, this.#level, this.#lanes);
    this.#performance = new Performance(chart);
    this.#field.reset();
    this.#releaseAll();
    this.#clearSilence();
    this.#endedAtSec = null;
    if (this.#state.transport.playing) {
      player.pause();
    }
    const from = Math.min(this.#devFrom, piece.score.durationSec);
    player.seek(from);
    const wall = performance.now() / 1000;
    const stopped = setPlaying(this.#state, false, wall, from);
    const { durationSec } = piece.score;
    const start = startPlay(stopped, from, durationSec, piece.scene.plan.beats, wall, RATE);
    player.play(start.countInSec);
    this.#state = start.state;
    this.#startSec = from;
    const name = piece.rows[this.#part ?? 0]?.name ?? '';
    this.#ui.showPlay(DEMOS[piece.id].title, `${name} · ${LEVEL_TEXT[this.#level]}`);
    this.#phase = 'play';
    this.#ui.showPhase('play');
  }

  /** Pauses the play. */
  #pause(): void {
    const player = this.#player;
    if (this.#phase !== 'play' || !player) {
      return;
    }
    this.#releaseAll();
    const now = player.now();
    player.pause();
    this.#state = setPlaying(this.#state, false, performance.now() / 1000, now);
    this.#phase = 'paused';
    this.#ui.showPhase('paused');
  }

  /** Resumes the play from the pause point, with a count-in. */
  #resume(): void {
    const piece = this.#piece;
    const player = this.#player;
    if (this.#phase !== 'paused' || !piece || !player) {
      return;
    }
    player.context.resume().catch(() => undefined);
    const from = Math.max(0, player.now());
    const wall = performance.now() / 1000;
    const { durationSec } = piece.score;
    const start = startPlay(this.#state, from, durationSec, piece.scene.plan.beats, wall, RATE);
    player.play(start.countInSec);
    this.#state = start.state;
    this.#startSec = from;
    this.#phase = 'play';
    this.#ui.showPhase('play');
  }

  /** Starts the selection again from the song start. */
  #restart(): void {
    if (this.#phase === 'play' || this.#phase === 'paused' || this.#phase === 'results') {
      this.#begin();
    }
  }

  /** Stops the play and shows the menu. */
  #toMenu(): void {
    const player = this.#player;
    this.#releaseAll();
    if (player && this.#state.transport.playing) {
      player.pause();
    }
    player?.seek(0);
    this.#state = STOPPED;
    this.#performance = null;
    this.#clearSilence();
    this.#phase = 'menu';
    this.#ui.showPhase('menu');
    this.#showMenu();
  }

  /** Shows the results, and records a new best play (design 2.9). */
  #finish(): void {
    const run = this.#performance;
    const piece = this.#piece;
    const part = this.#currentPart();
    if (!run || !piece || !part) {
      return;
    }
    const grade = gradeOf(run.accuracy);
    const key = bestKey(piece.id, partKey(part), this.#level);
    const old = this.#best.get(key);
    const newBest = !old || run.score > old.score;
    if (newBest) {
      this.#best.set(key, { score: Math.round(run.score), grade });
      writeBest(this.#storage, this.#best);
    }
    this.#ui.showResults({
      grade,
      score: run.score,
      accuracy: run.accuracy,
      maxCombo: run.maxCombo,
      counts: run.counts,
      notes: run.chart.notes.length,
      newBest,
      piece: DEMOS[piece.id].title,
      seat: piece.rows[this.#part ?? 0]?.name ?? '',
      level: this.#level,
    });
    this.#phase = 'results';
    this.#ui.showPhase('results');
  }

  /**
   * Runs one frame: the song time, the judge, the poses, the camera, the stage with the notes,
   * and the display.
   *
   * @param nowMs The time of the frame, in milliseconds.
   */
  frame(nowMs: number): void {
    const wall = nowMs / 1000;
    const dt = this.#lastWall === null ? 0 : Math.min(0.1, wall - this.#lastWall);
    this.#lastWall = wall;
    const piece = this.#piece;
    const player = this.#player;
    let poser = null;
    if (piece) {
      this.#songTime = player && piece.samples === 'ready' ? player.now() : 0;
      const duration = piece.score.durationSec;
      this.#state = followSongTime(this.#state, this.#songTime, duration, wall);
      this.#followPlay(wall);
      this.#followSilence(wall);
      const { plan } = piece.scene;
      const { poses } = piece;
      const songTime = this.#songTime;
      const transport = this.#state.transport;
      poser = (needed: Uint8Array) => poseAt(plan, songTime, wall, transport, [], poses, needed);
      const lit =
        this.#phase === 'menu' || (this.#performance?.spotlightOn ?? false)
          ? this.#partSolo
          : this.#noSolo;
      this.#scene.solo(lit);
    }

    const spotGoal = this.#performance?.spotlightOn && this.#phase === 'play' ? 1 : 0;
    this.#spotShare = approach(this.#spotShare, spotGoal, 1 - Math.exp(-dt * 3));
    const shot = piece ? this.#followCamera(piece, wall, dt) : null;
    const field = this.#updateField(nowMs, dt);
    this.#scene.render(shot, this.#coverOf(), null, poser, field);
    const camera = this.#scene.viewCamera;
    if (field && camera) {
      this.#field.measure(camera, this.#stageCanvas.clientWidth, this.#stageCanvas.clientHeight);
    }
    this.#updateUi();
    if (piece && !this.#audioStarted) {
      this.#audioStarted = true;
      this.#startAudio().catch((error: Error) => {
        reportError(error);
        piece.samples = 'failed';
      });
    }
  }

  /**
   * Moves the play to the song time of the frame: the judge, and the results after the song end.
   *
   * @param wall The wall time of the frame, in seconds.
   */
  #followPlay(wall: number): void {
    const run = this.#performance;
    if (!run || this.#phase !== 'play') {
      return;
    }
    const transport = this.#state.transport;
    if (transport.playing) {
      if (this.#autoplay) {
        this.#playAuto(run);
      }
      this.#handle(run.update(this.#songTime, RATE));
      return;
    }
    if (transport.endedAtSong) {
      if (this.#endedAtSec === null) {
        this.#handle(run.update(Infinity, RATE));
        this.#endedAtSec = wall;
      } else if (wall - this.#endedAtSec >= RESULTS_DELAY_SEC) {
        this.#finish();
      }
    }
  }

  /**
   * Hits each due note, starts the spotlight when it is ready, and releases each hold at its end:
   * the query `autoplay` of the dev server.
   *
   * @param run The play.
   */
  #playAuto(run: Performance): void {
    const songSec = this.#songTime;
    for (const [i, note] of run.chart.notes.entries()) {
      if (note.timeSec > songSec) {
        break;
      }
      if (run.resultOf(i) !== null) {
        continue;
      }
      if (note.kind === 'roll') {
        // Seven taps each second fill each roll.
        const due = Math.min(songSec, note.endSec) - note.timeSec;
        if (songSec <= note.endSec && run.rollTaps(i) < Math.floor(due * 7) + 1) {
          this.#handle(run.tap(note.lane, songSec, RATE));
        }
      } else if (songSec - note.timeSec < 0.12) {
        this.#handle(run.tap(note.lane, note.timeSec, RATE));
      }
    }
    for (let lane = 0; lane < this.#lanes; lane++) {
      const held = run.chart.notes[run.heldNote(lane)];
      this.#pressCounts[lane] = held ? 1 : 0;
      if (held && songSec >= held.endSec - 0.05) {
        this.#handle(run.release(lane, songSec));
      }
    }
    this.#handle(run.startSpotlight());
  }

  /**
   * Moves the notes to the frame, or hides them in the menu.
   *
   * @param nowMs The time of the frame, in milliseconds.
   * @param dt The time since the last frame, in seconds.
   * @returns The scene of the notes, or `null` when it does not show.
   */
  #updateField(nowMs: number, dt: number): NoteField['scene'] | null {
    const run = this.#performance;
    const piece = this.#piece;
    if (!run || !piece || this.#phase === 'menu') {
      return null;
    }
    this.#field.update({
      songSec: this.#songTime,
      lookAheadSec: LOOK_AHEAD_SEC[run.chart.level] * RATE,
      chart: run.chart,
      performance: run,
      pressed: this.#pressCounts.map((count) => count > 0),
      beats: piece.score.meterBeats,
      nowMs,
      dtSec: this.#state.transport.playing ? dt : dt * 0.3,
    });
    return this.#field.scene;
  }

  /**
   * Gives the parts of the page over the canvas that move the frame of the stage (design 2.9).
   * The menu panel covers the left of a wide window and the lower part of a phone. The play uses
   * the full canvas.
   *
   * @returns The cover.
   */
  #coverOf(): FrameCover {
    const height = this.#stageCanvas.clientHeight;
    if (this.#phase !== 'menu') {
      // On a phone, the frame moves down, so that the pads stand near the thumbs.
      return { right: 0, lift: -BAR_COVER / 2 - (this.#tall() ? height * 0.13 : 0), strip: 0 };
    }
    const free = (height - BAR_COVER) / 2;
    return this.#tall()
      ? { right: 0, lift: free - height * 0.2, strip: 0 }
      : { right: -MENU_COVER, lift: 0, strip: 0 };
  }

  /**
   * Tells if the window is a phone in portrait, or narrow (`game.css`).
   *
   * @returns True for the phone layout.
   */
  #tall(): boolean {
    const width = this.#stageCanvas.clientWidth;
    const height = this.#stageCanvas.clientHeight;
    return width < 700 || width / Math.max(1, height) < 0.9;
  }

  /**
   * Moves the camera toward its goal (design 2.9): the default view in the menu, near to the seat
   * of a part of one seat, and the view behind and above the conductor in the play. The camera
   * sways slowly, and it moves closer during the spotlight.
   *
   * @param piece The piece.
   * @param wall The wall time of the frame, in seconds.
   * @param dt The time since the last frame, in seconds.
   * @returns The camera of the frame.
   */
  #followCamera(piece: GamePiece, wall: number, dt: number): CameraPoseBuffer {
    const tall = this.#tall();
    const menu = this.#phase === 'menu';
    const spot = this.#spotShare;
    const still = this.#scene.reducedMotion;
    const sway = still ? 0 : menu ? 0.16 * Math.sin(wall * 0.09) : 0.035 * Math.sin(wall * 0.13);
    const goal = gameCamera(
      {
        mode: menu ? 'menu' : 'play',
        stageSide: piece.scene.layout.stageSide,
        podium: piece.scene.layout.podium,
        width: this.#stageCanvas.clientWidth,
        height: this.#stageCanvas.clientHeight,
        tall,
        seat: this.#partPoint,
        focus: menu ? (tall ? 0.42 : 0.32) : 0.12 * spot,
        zoom: menu ? (tall ? 0.74 : 0.98) : 1 - 0.1 * spot,
        sway,
        spot: 0.8 * spot,
      },
      this.#cameraGoal,
    );
    const camera = this.#camera;
    const share = this.#cameraReady && !still ? 1 - Math.exp(-dt * CAMERA_FOLLOW) : 1;
    this.#cameraReady = true;
    for (let i = 0; i < 3; i++) {
      camera.position[i] = approach(camera.position[i] ?? 0, goal.position[i] ?? 0, share);
      camera.target[i] = approach(camera.target[i] ?? 0, goal.target[i] ?? 0, share);
    }
    camera.fov = approach(camera.fov, goal.fov, share);
    camera.beam = approach(camera.beam, goal.beam, share);
    camera.light = approach(camera.light, goal.light, share);
    camera.spot = goal.spot;
    camera.shadowFit[3] = 0;
    return camera;
  }

  /** Shows the state of the frame in the DOM. */
  #updateUi(): void {
    const piece = this.#piece;
    if (this.#phase === 'menu') {
      this.#ui.showStart(this.#startView(piece));
      return;
    }
    const run = this.#performance;
    if (!run || !piece) {
      return;
    }
    const since = this.#songTime - this.#startSec;
    const remaining = -since;
    let countIn: string | null = null;
    if (this.#state.transport.playing && remaining > 0) {
      const beats = piece.scene.plan.beats;
      const beat = Math.max(0.2, (beats[1] ?? 0.5) - (beats[0] ?? 0));
      countIn = String(Math.max(1, Math.ceil(remaining / beat)));
    } else if (this.#state.transport.playing && since < 0.6 && this.#startSec === 0) {
      countIn = 'Play';
    }
    const screen = this.#field.screen;
    const xs = screen?.xs ?? [];
    const left = xs[0] ?? 0;
    const right = xs.at(-1) ?? 0;
    this.#ui.update({
      combo: run.combo,
      multiplier: run.multiplier * (run.spotlightOn ? 2 : 1),
      multiplierShare: run.multiplierShare,
      anchor: screen
        ? { x: (left + right) / 2, y: screen.y, width: right - left + screen.laneWidth }
        : null,
      score: run.score,
      accuracy: run.accuracy,
      spotlight: run.spotlight,
      spotlightReady: run.spotlight >= SPOTLIGHT_MIN,
      spotlightOn: run.spotlightOn,
      countIn,
      progress: Math.max(0, Math.min(1, this.#songTime / piece.score.durationSec)),
    });
  }

  /**
   * Gives the label of the start button.
   *
   * @param piece The piece, or `null` while it builds.
   * @returns The label and the state.
   */
  #startView(piece: GamePiece | null): StartView {
    if (!piece || piece.id !== this.#pieceId) {
      return { label: 'Setting the stage…', ready: false };
    }
    if (!this.#currentPart()) {
      return { label: 'No part to play', ready: false };
    }
    if (piece.samples === 'failed') {
      return { label: 'Try again', ready: true };
    }
    if (piece.samples === 'loading') {
      const progress = piece.progress;
      const share = progress && progress.totalBytes > 0 ? progress.bytes / progress.totalBytes : 0;
      const percent = Math.round(share * 100);
      const label = this.#startWhenReady
        ? `Starting when ready… ${percent}%`
        : `Loading sounds ${percent}%`;
      return { label, ready: false };
    }
    return { label: 'Start', ready: true };
  }
}
