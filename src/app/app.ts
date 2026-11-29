import { Vector3 } from 'three';
import { pieceGainDb } from '../audio/demo-loudness.ts';
import type { MixName } from '../audio/output-chain.ts';
import type { LoadProgress, Player } from '../audio/player.ts';
import { fetchPlainBytes } from '../audio/plain-bytes.ts';
import type { PosePlan } from '../pose/plan.ts';
import { createScenePose, poseAt } from '../pose/pose-at.ts';
import type { ScenePoseBuffer } from '../pose/pose-at.ts';
import type { SeatAudibility } from '../pose/types.ts';
import type { FramePoser, PreparedLayout, StageScene } from '../scene/stage-scene.ts';
import type { Steps } from '../score/steps.ts';
import { buildScore } from '../score/score.ts';
import { assignSeatsSteps } from '../score/seats.ts';
import { buildTimelineSteps } from '../score/timeline.ts';
import { stageMix } from '../score/stage-mix.ts';
import type { ChannelMix } from '../score/stage-mix.ts';
import { cameraAt, createCameraPose } from '../shots/camera-at.ts';
import type { CameraPose, ShotPlan } from '../shots/types.ts';
import { CINEMA_ASPECT } from '../shots/view.ts';
import type { Score, SectionSize } from '../score/types.ts';
import { focusKindOf, keepKeysAfterClick } from '../ui/dom.ts';
import type { DiscoverPiece, RevisionKind } from '../library/api.ts';
import type { LibraryHost, LibraryPiece } from '../library/host.ts';
import type { LibraryPanel } from '../library/panel.ts';
import type { NoteLights } from '../ui/note-lights.ts';
import type { SheetMusic, SheetTools } from '../sheet/sheet.ts';
import { PAW_MARKUP, WORDMARK_PATH, WORDMARK_VIEW_BOX, createIcon } from '../ui/icons.ts';
import { CLOSE_DIALOG_LABEL, ModalDialog } from '../ui/modal-dialog.ts';
import { Ui } from '../ui/ui.ts';
import { ACCOUNTS } from './accounts.ts';
import { agentTools } from './agent-controls.ts';
import type { AgentControls, OpenFailure, StageState } from './agent-controls.ts';
import { playWithSilentSwitch, warmAudioOutput } from './audio-session.ts';
import { DEFAULT_SPEED, DEFAULT_VOLUME, uiShown, volumeGain } from './bar-rules.ts';
import { motionEvent, nextMode } from './camera-mode.ts';
import type { CameraEvent, CameraMode } from './camera-mode.ts';
import type { Speed } from './bar-rules.ts';
import { DEFAULT_DEMO, DEMOS, PERF_60, demoUrl, isDemoId } from './demos.ts';
import { endCardView, nextDemo } from './end-card.ts';
import type { StageFile } from './demos.ts';
import { FILE_ERROR_TEXTS, MIDI_FILE_TYPES, fileTitle, readScoreFile } from './file-rules.ts';
import { keyAction, keySeekPoint, keyVolume } from './keys.ts';
import { METER_BARS, meterLevels, meterTrack, seatLevels, seatSpans } from './meter.ts';
import type { MeterTrack, SeatSpans } from './meter.ts';
import { failureMessage, followMessage, textMessage } from './messages.ts';
import type { Failure, Message } from './messages.ts';
import type { TitleLines } from './file-rules.ts';
import { mixOfQuery } from './mix-query.ts';
import { pageTitle } from './page-title.ts';
import { LIBRARY_HASH, SIGN_IN_ERROR_HASH, pieceLink, sharedLine } from './piece-link.ts';
import {
  atSongEnd,
  firstScreenView,
  noPieceStatus,
  playAction,
  playLabel,
} from './play-control.ts';
import type { PieceStatus, SampleState } from './play-control.ts';
import { isClick, pickPlayer } from './pick.ts';
import type { PointerPoint } from './pick.ts';
import { prepareClearance } from '../shots/clearance.ts';
import type { StageClearance } from '../shots/clearance.ts';
import { changedSeats, followAudibility, seatsAudible, toggleSeatFlag } from './seat-flags.ts';
import type { SeatFlag, SeatFlags } from './seat-flags.ts';
import { playerCounts, seatRows } from './seat-text.ts';
import { followSeek, shownSongTime } from './seek.ts';
import { noteLightsHeight, stageCover } from './stage-cover.ts';
import { PHONE_LAYOUT_QUERY } from './phone-layout.ts';
import { planFileSteps, planScoreSteps } from './scene-plan.ts';
import type { PlannedScore, ScoreScene } from './scene-plan.ts';
import { runSliced } from './slices.ts';
import {
  FPS_WINDOW_MS,
  autoLabels,
  followFrame,
  frameDue,
  measuredFrameRate,
  renderTier,
  watchTier,
} from './settings.ts';
import type {
  FrameRateSetting,
  NoteLightsSetting,
  QualitySetting,
  SheetSetting,
  TierWatch,
} from './settings.ts';
import { SystemMedia } from './system-media.ts';
import { clockText, songTimeValue, spokenTime, wholeSeconds } from './time-text.ts';
import { shareLink, shareStatusText } from './share-link.ts';
import { titleCardLevel } from './title-card.ts';
import { STOPPED, followSongTime, seekPlayState, setPlaying, startPlay } from './transport.ts';
import type { PlayState } from './transport.ts';

/** The time between two updates of the frame rate counter of the settings, in seconds. */
const FPS_COUNTER_SEC = 0.5;

/** The current piece: its score, its pose plan, the pose buffer of its frames, and its load. */
interface Piece {
  /** The demo or `perf-60.mid`, or `null` for a file of the user or a piece of a library. */
  readonly file: StageFile | null;
  /**
   * The id of the piece of a library (design 10.3), or `null` for each other piece. "Save to the
   * library" sets it for a file of the user that plays.
   */
  libraryId: string | null;
  /** The owner flag and the head of a piece of a library, or `null` (design 11.6). */
  library: LibraryHead | null;
  /**
   * The score text that an agent gave with the bytes of a file (`play_abc`, design 12.4), or
   * `null`. The sheet music shows it in place of the text of `transcribe()`.
   */
  givenText: string | null;
  title: TitleLines;
  /** The title of the page for the piece (design 2.8, 10.3). */
  pageTitle: string;
  /** The bytes of the file. A change of the section size builds the score again from them. */
  readonly bytes: Uint8Array;
  /** The song time at which the piece starts when its samples are ready, in seconds. */
  startSec: number;
  /** The score. A change of the section size replaces it, its plan, and its poses (design 3.8). */
  score: Score;
  /**
   * The pan and the reverb send of each synth channel, from the layout of the score (design
   * 6.1). A change of the section size replaces it with the score.
   */
  mix: readonly ChannelMix[];
  plan: PosePlan;
  poses: ScenePoseBuffer;
  /** The camera shots of the score (design 5.6). */
  shots: ShotPlan;
  /** The levels of the meter in the demo list (design 2.8). */
  meter: MeterTrack;
  /** The spans of sound of each seat, for the rings of the seat list (design 2.8). */
  glow: SeatSpans;
  /** The load of the samples of the score into the `Player`. */
  samples: SampleState;
  /** The progress of the load, or `null` before the list of the preset files is known. */
  progress: LoadProgress | null;
  /** The wall time at which the load of the samples started, in seconds (design 2.8). */
  loadStartSec: number;
  /** True if the piece starts when its samples are ready (design 2.2, 2.4). */
  playWhenReady: boolean;
  /** True after the first play of the piece. */
  played: boolean;
  /** The mute and solo buttons of each seat. A new file resets them (design 6.6). */
  flags: readonly SeatFlags[];
  /** The layout and the player models of the score, for a click on a player (design 2.3). */
  scene: ScoreScene;
  /** The obstacles of the layout for a click, or `null` until the first click needs them. */
  clearance: StageClearance | null;
  /** True for each seat that sounds, from {@link seatsAudible}. */
  audible: readonly boolean[];
  /** The audibility of each seat for `poseAt()` (design 5.5). */
  audibility: readonly (SeatAudibility | undefined)[];
}

/** The owner flag and the head of a piece of a library, for the sheet music (design 11.6). */
interface LibraryHead {
  /** True if the user owns the piece: the strip shows "Edit the score". */
  readonly owner: boolean;
  /** The kind of the head. */
  readonly kind: RevisionKind;
  /** The score text of the bytes when the page has it, or `null`. */
  readonly text: string | null;
}

/** The audio of the page: the `Player` and its helpers, from the module that loads late. */
interface Audio {
  readonly player: Player;
  /**
   * Tells if a load failed because a later load replaced it (design 6.8).
   *
   * @param error The error of the load.
   * @returns True for a `LoadReplacedError`, which the app ignores.
   */
  readonly replaced: (error: Error) => boolean;
  /**
   * Resumes the suspended audio context in a user gesture. A click that waits for the samples
   * calls it, because Safari can reject a resume outside a user gesture (design 2.4, 6.8).
   */
  readonly resume: () => void;
  /** Gives the state of the audio context: the agent tools test the autoplay rule (12.5). */
  readonly contextState: () => AudioContextState;
}

/** A score with its scene, and the 3D scene of its layout, ready to show. */
interface BuiltScore extends PlannedScore {
  readonly prepared: PreparedLayout;
}

/**
 * Gives the section size of a file. `perf-60.mid` always uses "One per part" (design 9.5).
 *
 * @param file The demo or `perf-60.mid`, or `null` for a file of the user.
 * @param setting The value of the setting "Section size".
 * @returns The section size for `buildScore()`.
 */
function sectionSizeOf(file: StageFile | null, setting: SectionSize): SectionSize {
  return file === PERF_60 ? 'one-per-part' : setting;
}

/**
 * Gives the title and the composer of a demo or of `perf-60.mid` (design 2.8, 8.2).
 *
 * @param file The demo, or `perf-60.mid`.
 * @returns The title and the composer.
 */
function stageFileTitle(file: StageFile): TitleLines {
  return isDemoId(file) ? DEMOS[file] : { title: `${PERF_60}.mid`, composer: '' };
}

/** The bytes of a new piece of the user or of a library, with its texts (`#showBytes()`). */
interface BytesSource {
  /** The id of a piece of a library, or `null` for a file of the user. */
  readonly libraryId: string | null;
  readonly title: TitleLines;
  /** The title of the page, from `pageTitle()`. */
  readonly pageTitle: string;
  /** The name of the file for an error of the build. */
  readonly name: string;
  readonly bytes: Uint8Array;
  /** The score of the bytes when the page built it already, or `null`. */
  readonly score: Score | null;
  /** The section size of that score. */
  readonly scoreSize: SectionSize;
  /** The owner flag and the head of a piece of a library, or `null`. */
  readonly library: LibraryHead | null;
  /** The score text that an agent gave with the bytes of a file, or `null`. */
  readonly givenText: string | null;
  /** The song time at which the piece starts when its samples are ready, in seconds. */
  readonly startSec: number;
}

/** The file of a new piece: its score and bytes, its title, and its demo. */
interface PieceFile {
  /** The demo or `perf-60.mid`, or `null` for a file of the user. */
  readonly file: StageFile | null;
  /** The id of a piece of a library, or `null`. */
  readonly libraryId: string | null;
  readonly title: TitleLines;
  /** The title of the page, from `pageTitle()`. */
  readonly pageTitle: string;
  readonly bytes: Uint8Array;
  readonly score: Score;
}

/**
 * Gives the chunk `sheet` the functions of the first download that it uses (design 11.6).
 *
 * @returns The tools.
 */
function sheetTools(): SheetTools {
  return {
    run: runSliced,
    timelineSteps: buildTimelineSteps,
    seatSteps: assignSeatsSteps,
    closeIcon: () => createIcon('close'),
  };
}

/**
 * Fetches a demo or `perf-60.mid` from the site. The build gzips each demo file (design 8.3).
 *
 * @param file The demo, or `perf-60.mid`.
 * @returns The plain bytes of the file.
 * @throws Error if the file does not load.
 */
async function fetchStageFile(file: StageFile): Promise<Uint8Array> {
  const base = import.meta.env.BASE_URL;
  return fetchPlainBytes(file === PERF_60 ? `${base}perf/perf-60.mid` : demoUrl(file, base));
}

/**
 * Makes the piece of a file with its scene, with no load and no seat flags.
 *
 * @param source The file and its score.
 * @param scene The scene of the score, from `planSceneSteps()`.
 * @param playWhenReady True if the piece starts when its samples are ready.
 * @returns The piece.
 */
function preparePiece(source: PieceFile, scene: ScoreScene, playWhenReady: boolean): Piece {
  const { score } = source;
  const { layout, plan, shots } = scene;
  const piece: Piece = {
    ...source,
    mix: stageMix(score, layout),
    plan,
    shots,
    meter: meterTrack(score.notes, score.durationSec),
    glow: seatSpans(score.notes, score.seats.length),
    poses: createScenePose(plan),
    library: null,
    givenText: null,
    startSec: 0,
    samples: 'loading',
    progress: null,
    loadStartSec: performance.now() / 1000,
    playWhenReady,
    played: false,
    flags: [],
    scene,
    clearance: null,
    audible: score.seats.map(() => true),
    audibility: [],
  };
  return piece;
}

/**
 * The load flow and the transport of the page (design 2.2, 2.4, 6.5): it shows a piece on the
 * stage, loads its samples into the `Player`, plays it with the poses in sync, and connects the
 * UI to the transport.
 */
export class App {
  readonly #canvas: HTMLCanvasElement;
  readonly #scene: StageScene;
  readonly #ui: Ui;
  #piece: Piece | null = null;
  #audio: Audio | null = null;
  /** True after the first start of the audio module. */
  #audioStarted = false;
  /** The start of the audio output service, which the `AudioContext` waits for (design 6.3). */
  readonly #audioOutput: Promise<void>;
  #state: PlayState = STOPPED;
  /** The song time of `Player.now()` in the last frame. */
  #songTime = 0;
  /** The levels of the meter of the demo list in the last frame (design 2.8). */
  readonly #meterLevels = new Float32Array(METER_BARS);
  /** The levels of the rings of the seat list in the last frame, one for each seat (design 2.8). */
  #seatLevels = new Float32Array(0);
  /** The seek point that the listener does not hear yet, or `null` (`app/seek.ts`). */
  #seekSec: number | null = null;
  /** The number of the last selection. A later selection replaces an earlier one. */
  #request = 0;
  /** The number of the last change of the section size. A later change replaces its build. */
  #rebuilds = 0;
  /**
   * The end of the last build of a scene (design 7.2). A build waits for the build before it, so
   * that two builds do not share the renderer. A later selection stops the build before it.
   */
  #lastBuild: Promise<unknown> = Promise.resolve();
  /**
   * The number of builds and restores of a scene that run in slices. Their slices make the frames
   * slow, so the automatic tier does not measure them (design 2.6).
   */
  #building = 0;
  /** The demo whose file did not load, for "Try again", or `null` (design 2.2, 2.8). */
  #failedFile: StageFile | null = null;
  /**
   * True after a click on play before the first piece shows: the piece then starts when its
   * samples are ready (design 2.2).
   */
  #playWhenShown = false;
  /** True after the first play of the session (design 2.8, the first screen). */
  #sessionPlayed = false;
  #speed: Speed = DEFAULT_SPEED;
  #volume = DEFAULT_VOLUME;
  #muted = false;
  /** The mix preset of the session, from the query `mix` (design 6.8). */
  readonly #mix: MixName = mixOfQuery(window.location.search);
  /** The value of the setting "Section size" (design 2.8, 3.8). */
  #sectionSize: SectionSize = 'auto';
  /** The value of the setting "Quality" (design 2.6). */
  #quality: QualitySetting = 'auto';
  /** The value of the setting "Frame rate" (design 2.6). */
  #frameRate: FrameRateSetting = 'auto';
  /** The value of the setting "Note lights" (design 2.8). */
  #noteLightsSetting: NoteLightsSetting = 'off';
  /** The name of each seat of the current piece, for the lanes of the note lights (2.8). */
  #seatNames: readonly string[] = [];
  /** The note lights, or `null` until their module loads at the first use (design 2.8). */
  #noteLights: NoteLights | null = null;
  /** True after the start of the load of the module of the note lights. */
  #noteLightsAsked = false;
  /** The value of the setting "Sheet music" (design 11.6). */
  #sheetSetting: SheetSetting = 'off';
  /** The sheet music, or `null` until the chunk `sheet` loads at the first use (design 11.6). */
  #sheet: SheetMusic | null = null;
  /** True after the start of the load of the chunk `sheet`. */
  #sheetAsked = false;
  /** True after the chunk `sheet` did not load: "Try again" loads it again. */
  #sheetFailed = false;
  /** The bytes of the piece that the sheet music shows, or `null` for none. */
  #sheetBytes: Uint8Array | null = null;
  /** The head of the piece of a library that the sheet music shows, or `null` for none. */
  #sheetHead: LibraryHead | null = null;
  /** The library panel, or `null` until the chunk `library` loads at the first use (10.10). */
  #library: LibraryPanel | null = null;
  /** The load of the chunk `library`, or `null` before the first use and after a failure. */
  #libraryLoad: Promise<LibraryPanel> | null = null;
  /** True after the chunk `library` did not load: "Try again" loads it again. */
  #libraryFailed = false;
  /** The time of the last drawn frame, in milliseconds, or `null` before the first. */
  #lastDrawMs: number | null = null;
  /** The times of the drawn frames of the last {@link FPS_WINDOW_MS}, in milliseconds. */
  #drawTimes: number[] = [];
  /** The wall time of the last update of the frame rate counter, in seconds. */
  #fpsShownAt = 0;
  /** The automatic tier, from the tier of the device at start (design 2.6). */
  #tierWatch: TierWatch;
  /** The wall time of the last pointer motion or tap, in seconds. */
  #activeAt = 0;
  /** The message at the bottom center, or `null` (design 2.8). */
  #message: Message | null = null;
  /** Cinematic or Free (design 2.5). The page starts in Free mode. */
  #cameraMode: CameraMode = 'free';
  /**
   * True if the next play changes the camera to Cinematic mode: after "Watch as a film", or with
   * `film=1` in the URL hash (design 2.2). A change of the mode by the user clears it.
   */
  #filmAtPlay = false;
  /**
   * The last file of the user in the session, for its row in the demo list (design 2.8), or
   * `null`. It stays in memory only, so the page stores no file (2.7).
   */
  #ownFile: File | null = null;
  /**
   * The public piece of another user that the address of the page opened (design 10.3), or
   * `null`. The list "Discover" shows it as a row (`LibraryHost.linkedPiece`).
   */
  #linked: DiscoverPiece | null = null;
  /**
   * The state of the countdown of the end card (design 2.8): `idle` before the song end,
   * `running` at the end, `stopped` after a tap or a key, and `done` after it started the next
   * demo.
   */
  #countdown: 'idle' | 'running' | 'stopped' | 'done' = 'idle';
  /** True after the first drag or pinch of the view in the session: the drag hint goes (2.8). */
  #dragged = false;
  /** The camera of the shot of the last frame, which `cameraAt()` writes. */
  readonly #shotCamera = createCameraPose();
  /** The phone layout of design 2.8, which moves the frame above the sheet. */
  readonly #phone = window.matchMedia(PHONE_LAYOUT_QUERY);
  /** The Media Session and the screen Wake Lock (design 2.4). */
  readonly #media: SystemMedia;

  /**
   * Creates the UI over the canvas and connects its controls.
   *
   * @param canvas The canvas of the stage.
   * @param scene The 3D scene on the canvas.
   */
  constructor(canvas: HTMLCanvasElement, scene: StageScene) {
    this.#canvas = canvas;
    this.#scene = scene;
    this.#audioOutput = warmAudioOutput(navigator);
    this.#tierWatch = watchTier(scene.tier);
    this.#ui = new Ui(
      document.body,
      {
        onPlay: () => {
          this.#clickPlay();
        },
        onFirstPlay: () => {
          // The large button follows the rules of the play button of the bar (design 2.2).
          this.#clickPlay();
        },
        onWatchFilm: () => {
          this.#watchFilm();
        },
        onSeek: (songSec) => {
          this.#seek(songSec);
        },
        onSpeed: (speed) => {
          this.#speed = speed;
          this.#audio?.player.setRate(speed);
        },
        onVolume: (volume) => {
          this.#setVolume(volume);
        },
        onMute: () => {
          this.#toggleMute();
        },
        onCamera: () => {
          this.#changeCamera('toggle');
        },
        onResetView: () => {
          scene.resetView();
          this.#changeCamera('reset');
        },
        onFullScreen: () => {
          toggleFullScreen();
        },
        onDrawer: () => {
          this.#ui.drawer.setOpen(!this.#ui.drawer.open);
        },
        onSelectDemo: (id) => {
          this.#ui.closeSheetAfterSelection();
          this.#selectDemo(id);
        },
        onNextDemo: () => {
          this.#playNextDemo();
        },
        onSelectFile: () => {
          this.#ui.closeSheetAfterSelection();
          this.#selectOwnFile();
        },
        onServerView: (view) => {
          this.#loadLibrary()
            .then((panel) => {
              panel.showView(view);
            })
            .catch(() => undefined);
        },
        onMakeMusic: (button) => {
          this.#loadLibrary()
            .then((panel) => {
              panel.makeMusic(button);
            })
            .catch(() => undefined);
        },
        onSaveFile: (button) => {
          this.#saveOwnFile(button);
        },
        onFile: (file) => {
          this.#audio?.resume();
          this.#openFile(file).catch(reportError);
        },
        onSeatFlag: (seatIndex, flag) => {
          this.#toggleSeat(seatIndex, flag);
        },
        onNoteLights: () => {
          this.#toggleNoteLights();
        },
        onNoteLightsSetting: (noteLights) => {
          this.#setNoteLights(noteLights);
        },
        onSheet: () => {
          this.#setSheet(this.#sheetSetting === 'on' ? 'off' : 'on');
        },
        onSheetSetting: (sheet) => {
          this.#setSheet(sheet);
        },
        onSectionSize: (size) => {
          this.#setSectionSize(size);
        },
        onQuality: (quality) => {
          this.#quality = quality;
          this.#applySettings();
        },
        onFrameRate: (frameRate) => {
          this.#frameRate = frameRate;
          this.#applySettings();
        },
        onRetry: () => {
          this.#message = null;
          if (this.#sheetFailed) {
            this.#setSheet('on');
          } else if (this.#libraryFailed) {
            this.#loadLibrary().catch(() => undefined);
          } else if (this.#failedFile !== null) {
            this.#selectDemo(this.#failedFile);
          } else if (this.#piece?.samples === 'failed') {
            this.#retry(this.#piece);
          }
        },
        onCloseMessage: () => {
          this.#message = null;
        },
      },
      DEFAULT_VOLUME,
      document.fullscreenEnabled,
      window,
    );
    const active = (): void => {
      this.#activeAt = performance.now() / 1000;
    };
    window.addEventListener('pointermove', active);
    window.addEventListener('pointerdown', () => {
      active();
      this.#stopCountdown();
    });
    window.addEventListener('keydown', (event) => {
      this.#stopCountdown();
      this.#pressKey(event);
    });
    keepKeysAfterClick(document);
    // Safari on iOS zooms the page on a pinch in spite of `touch-action` of the root. Its own
    // gesture events stop that, so a pinch zooms only the stage (design 2.5).
    const keepPageScale = (event: Event): void => {
      event.preventDefault();
    };
    for (const name of ['gesturestart', 'gesturechange']) {
      document.addEventListener(name, keepPageScale, { passive: false });
    }
    this.#listenForMotion(canvas);
    const artwork = new URL(`${import.meta.env.BASE_URL}share.jpg`, window.location.href).href;
    this.#media = new SystemMedia(navigator, document, artwork, {
      onPlay: () => {
        if (!this.#state.transport.playing) {
          this.#clickPlay();
        }
      },
      onPause: () => {
        if (this.#state.transport.playing) {
          this.#pause();
        }
      },
      onSeek: (songSec) => {
        this.#seek(songSec);
      },
    });
    // The renderer made its listener first, so it makes its own state again before the steps.
    canvas.addEventListener('webglcontextrestored', () => {
      this.#restoreScene();
    });
    this.#applySettings();
  }

  /**
   * Makes the maps of the 3D scene again after a restored WebGL context
   * (`StageScene.restoreSteps()`), in slices of the main thread after the build before it (design
   * 7.2). The steps wait for the GPU, and WebGL gives the end of a wait only in a later task, so
   * one task cannot run them.
   */
  #restoreScene(): void {
    const steps = this.#scene.restoreSteps();
    const run = this.#lastBuild.then(async () => this.#runSliced(steps, () => true));
    this.#lastBuild = run.catch(() => null);
    run.catch(reportError);
  }

  /**
   * Does the action of a key of the page (design 2.4). Space plays and pauses, the left and the
   * right arrows seek 5 s, Home goes to the start, the up and the down arrows change the volume, C
   * toggles the cinematic camera, M the mute button, and F the full screen. Escape closes the
   * drawer, and the drawer button gets the focus that the drawer held. A key action shows the bar,
   * as a pointer motion does, and Tab shows the hidden UI of Cinematic mode (design 2.3). While a
   * dialog is open, such as the credits, no key of the page acts, and Escape closes only the
   * dialog (design 2.8, 10.2).
   *
   * @param event The key event.
   */
  #pressKey(event: KeyboardEvent): void {
    const modified = event.ctrlKey || event.altKey || event.metaKey;
    if (event.key === 'Tab') {
      this.#activeAt = performance.now() / 1000;
    }
    const dialog = ModalDialog.anyOpen;
    if (event.key === 'Escape' && !modified && this.#ui.drawer.open && !dialog) {
      this.#ui.closeDrawer();
      return;
    }
    const press = { key: event.key, repeat: event.repeat, modified };
    const action = keyAction(press, dialog ? 'dialog' : focusKindOf(document.activeElement));
    if (!action) {
      return;
    }
    event.preventDefault();
    this.#activeAt = performance.now() / 1000;
    if (action === 'play') {
      this.#clickPlay();
    } else if (action === 'camera') {
      this.#changeCamera('toggle');
    } else if (action === 'note-lights') {
      this.#toggleNoteLights();
    } else if (action === 'sheet') {
      this.#setSheet(this.#sheetSetting === 'on' ? 'off' : 'on');
    } else if (action === 'mute') {
      this.#toggleMute();
    } else if (action === 'volume-up' || action === 'volume-down') {
      this.#setVolume(keyVolume(action, this.#volume));
    } else if (action === 'full-screen') {
      // The bar has no full screen button when the browser has no full screen for the page.
      if (document.fullscreenEnabled) {
        toggleFullScreen();
      }
    } else {
      this.#seek(keySeekPoint(action, shownSongTime(this.#seekSec, this.#songTime)));
    }
  }

  /** Shows the settings, and gives the renderer the tier of the quality setting (design 2.6). */
  #applySettings(): void {
    const auto = autoLabels(this.#piece?.score.orchestral ?? null, this.#tierWatch.tier);
    this.#ui.settings.show(
      this.#noteLightsSetting,
      this.#sheetSetting,
      this.#sectionSize,
      this.#quality,
      this.#frameRate,
      auto,
    );
    this.#scene.setTier(renderTier(this.#quality, this.#tierWatch));
  }

  /** Toggles the note lights: the toggle of the bar, or the key N (design 2.4, 2.8). */
  #toggleNoteLights(): void {
    this.#setNoteLights(this.#noteLightsSetting === 'on' ? 'off' : 'on');
  }

  /**
   * Shows or hides the note lights (design 2.8). The first use loads their module, so that the
   * first download does not hold it (7.2).
   *
   * @param setting The value of the setting "Note lights".
   */
  #setNoteLights(setting: NoteLightsSetting): void {
    this.#noteLightsSetting = setting;
    // The sheet music takes the place of the note lights (design 11.6).
    if (setting === 'on' && this.#sheetSetting === 'on') {
      this.#setSheet('off');
    }
    this.#applySettings();
    this.#noteLights?.setShown(setting === 'on');
    if (setting === 'off' || this.#noteLightsAsked) {
      return;
    }

    this.#noteLightsAsked = true;
    import('../ui/note-lights.ts')
      .then(({ NoteLights: Lights }) => {
        const lights = new Lights(window);
        this.#ui.placeNoteLights(lights.element);
        lights.setShown(this.#noteLightsSetting === 'on');
        this.#noteLights = lights;
      })
      .catch((error: Error) => {
        // A later click on "On" loads the module again.
        this.#noteLightsAsked = false;
        this.#noteLightsSetting = 'off';
        this.#applySettings();
        reportError(error);
      });
  }

  /**
   * Shows or hides the sheet music (design 11.6): the toggle of the bar, the key S, the setting,
   * and the button "Close the score". The strip takes the place of the note lights, so a change
   * to one turns the other off. The first use loads the chunk `sheet`, so that the first
   * download does not hold it, and a failed load shows the message with "Try again".
   *
   * @param setting The value of the setting "Sheet music".
   */
  #setSheet(setting: SheetSetting): void {
    this.#sheetSetting = setting;
    this.#sheetFailed = false;
    if (setting === 'on' && this.#noteLightsSetting === 'on') {
      this.#setNoteLights('off');
    }
    this.#applySettings();
    this.#sheet?.setShown(setting === 'on');
    if (setting === 'off' || this.#sheetAsked) {
      return;
    }

    this.#sheetAsked = true;
    import('../sheet/sheet.ts')
      .then(({ SheetMusic: Sheet }) => {
        const sheet = new Sheet(
          window,
          () => {
            this.#setSheet('off');
          },
          () => {
            this.#editScore();
          },
          sheetTools(),
        );
        this.#ui.placeSheet(sheet.element);
        sheet.setShown(this.#sheetSetting === 'on');
        this.#sheet = sheet;
      })
      .catch((error: Error) => {
        // "Try again" loads the chunk again.
        this.#sheetAsked = false;
        this.#sheetSetting = 'off';
        this.#sheetFailed = true;
        this.#applySettings();
        this.#message = failureMessage('sheet', performance.now() / 1000);
        reportError(error);
      });
  }

  /**
   * Loads the chunk `library` at its first use (design 10.10): the first show of "Library" or of
   * "Discover", the hash `#library`, "Make music with AI", or "Save to the library". The panel
   * then reads the session. A failed load shows the message with "Try again".
   *
   * @returns The panel.
   */
  #loadLibrary(): Promise<LibraryPanel> {
    // A build with no server has no library, so the minifier drops the code below (design 10.1).
    if (!ACCOUNTS) {
      return Promise.reject(new Error('This build has no library.'));
    }
    if (this.#libraryLoad) {
      return this.#libraryLoad;
    }

    this.#libraryFailed = false;
    const load = import('../library/panel.ts').then(({ LibraryPanel: Panel }) => {
      const panel = new Panel(this.#libraryHost());
      this.#ui.placeLibrary(panel.element, panel.discover.element);
      this.#library = panel;
      return panel;
    });
    load.catch((error: Error) => {
      this.#libraryLoad = null;
      this.#libraryFailed = true;
      this.#message = failureMessage('library', performance.now() / 1000);
      reportError(error);
    });
    this.#libraryLoad = load;
    return load;
  }

  /**
   * Gives the library panel the parts of the app that it uses (design 10.2). The functions of the
   * first download come with it, so that the chunk imports none of their modules (10.10).
   *
   * @returns The host of the panel.
   */
  #libraryHost(): LibraryHost {
    const currentId = (): string | null => this.#piece?.libraryId ?? null;
    const linkedPiece = (): DiscoverPiece | null => this.#linked;
    return {
      tools: {
        icon: (name, className) => createIcon(name, className),
        dialog: (className, heading, ...content) =>
          new ModalDialog(className, heading, CLOSE_DIALOG_LABEL, ...content),
        clockText,
        spokenTime,
        shareLink,
        shareStatusText,
        fileTypes: MIDI_FILE_TYPES,
        fileErrorText: (error) => FILE_ERROR_TEXTS[error],
        marks: { paw: PAW_MARKUP, wordmark: WORDMARK_PATH, wordmarkViewBox: WORDMARK_VIEW_BOX },
      },
      meter: this.#ui.demoList.meter,
      get currentId() {
        return currentId();
      },
      get linkedPiece() {
        return linkedPiece();
      },
      checkFile: async (file) => {
        const size = this.#sectionSize;
        const result = await readScoreFile(file, size);
        return result.ok
          ? { file: { bytes: result.bytes, score: result.score, size } }
          : { text: FILE_ERROR_TEXTS[result.error] };
      },
      openPiece: (piece, play) => {
        this.#audio?.resume();
        return this.openPiece(piece, play);
      },
      playCurrent: () => {
        this.#audio?.resume();
        const piece = this.#piece;
        if (piece && !this.#state.transport.playing && !piece.playWhenReady) {
          this.#clickPlay();
        }
      },
      renamePiece: (id, title, composer) => {
        const piece = this.#piece;
        if (piece?.libraryId !== id) {
          return;
        }
        // Only the owner renames a piece, and the title of the owner shows no "Shared by" part.
        const lines = { title, composer };
        piece.title = lines;
        piece.pageTitle = pageTitle(lines, true);
        this.#showTitle(lines, piece.pageTitle);
        this.#ui.endCard.setPiece(title, lines.composer, null);
      },
      unlinkPiece: (id) => {
        const piece = this.#piece;
        if (piece?.libraryId === id) {
          piece.libraryId = null;
          this.#library?.showCurrent(null);
          this.#writeLink();
        }
      },
      showMessage: (text) => {
        this.#showMessage(text);
      },
      captureStage: () => {
        this.frame();
        return { canvas: this.#canvas, frame: this.#scene.frame };
      },
      closeSheet: () => {
        this.#ui.closeSheetAfterSelection();
      },
      showLibrary: () => {
        this.#ui.showLibrary();
      },
      showSavedFile: () => {
        this.#ui.demoList.hideSaveFile();
        this.#ui.showLibrary();
      },
      showSaveError: (text) => {
        this.#ui.demoList.showSaveError(text);
      },
      closeDrawer: () => {
        this.#ui.closeDrawer();
      },
      transcribe: async (bytes) => {
        const { transcribeBytes } = await import('../sheet/sheet.ts');
        return transcribeBytes(bytes, this.#seatNames, sheetTools());
      },
      replaceBytes: (bytes, text, startSec, play) => {
        this.#audio?.resume();
        return this.#replaceBytes(bytes, text, startSec, play);
      },
      setHead: (id, kind, text) => {
        const piece = this.#piece;
        if (piece?.libraryId === id) {
          piece.library = { owner: true, kind, text };
        }
      },
      togglePlay: () => {
        this.#audio?.resume();
        this.#clickPlay();
      },
      checkBytes: (bytes) => {
        const built = buildScore(bytes, 'auto');
        return built.ok ? null : built.error;
      },
      loadEditor: () => import('../library/editor/editor.ts'),
    };
  }

  /**
   * Opens the score editor for the piece of a library on the stage: the button "Edit the score"
   * of the sheet music (design 11.6, 11.7). The chunk `library` loads first.
   */
  #editScore(): void {
    const id = this.#piece?.libraryId ?? null;
    if (!ACCOUNTS || id === null) {
      return;
    }
    this.#loadLibrary()
      .then((panel) => {
        panel.editPiece(id);
      })
      .catch(() => undefined);
  }

  /**
   * Replaces the bytes of the piece of a library on the stage, and keeps its link, its title, and
   * its owner (design 11.7).
   *
   * @param bytes The MIDI bytes.
   * @param text The score text of the bytes, or `null`.
   * @param startSec The song time of the start, in seconds.
   * @param play True if the piece plays from the start when its samples are ready.
   * @returns True if the bytes show.
   */
  async #replaceBytes(
    bytes: Uint8Array,
    text: string | null,
    startSec: number,
    play: boolean,
  ): Promise<boolean> {
    const current = this.#piece;
    if (!ACCOUNTS || !current?.library) {
      return false;
    }
    const piece = await this.#showBytes(
      {
        libraryId: current.libraryId,
        title: current.title,
        pageTitle: current.pageTitle,
        name: current.title.title,
        bytes,
        score: null,
        scoreSize: this.#sectionSize,
        library: { ...current.library, text },
        givenText: null,
        startSec,
      },
      play,
    );
    return piece !== null;
  }

  /**
   * Uploads the last file of the user: "Save to the library" of its row (design 10.2). While the
   * file plays, the panel takes its bytes and its score, so that the stage does not build it again.
   *
   * @param button The button, which gets the focus after a dialog.
   */
  #saveOwnFile(button: HTMLButtonElement): void {
    const file = this.#ownFile;
    if (!file) {
      return;
    }
    const piece = this.#piece;
    const playing = piece?.file === null && piece.libraryId === null ? piece : null;
    const checked = playing
      ? { bytes: playing.bytes, score: playing.score, size: this.#sectionSize }
      : null;
    this.#loadLibrary()
      .then((panel) => {
        panel.saveFile(file, checked, button);
      })
      .catch(() => undefined);
  }

  /**
   * Opens the drawer at "Library" for the hash `#library`, and also shows the message of a failed
   * sign-in for `#sign-in-error` (design 10.2, 10.7). The hash then goes from the address. Each
   * other hash does nothing.
   *
   * @param hash The hash of the address.
   * @returns True for one of the two hashes.
   */
  showHashPanel(hash: string): boolean {
    if (hash !== LIBRARY_HASH && hash !== SIGN_IN_ERROR_HASH) {
      return false;
    }
    const { pathname, search } = window.location;
    history.replaceState(history.state, '', `${pathname}${search}`);
    this.#ui.openLibrary();
    if (hash === SIGN_IN_ERROR_HASH) {
      this.#loadLibrary()
        .then((panel) => {
          panel.showSignInError();
        })
        .catch(() => undefined);
    }
    return true;
  }

  /**
   * Gives the sheet music the frame of a song time (design 11.6). A shown strip prepares the score
   * of a new piece first, from the bytes that play.
   *
   * @param piece The current piece.
   * @param songSec The song time that the bar shows, in seconds.
   */
  #drawSheet(piece: Piece, songSec: number): void {
    const sheet = this.#sheet;
    if (!sheet || this.#sheetSetting !== 'on') {
      return;
    }
    const head = piece.library;
    if (this.#sheetBytes !== piece.bytes || this.#sheetHead !== head) {
      this.#sheetBytes = piece.bytes;
      this.#sheetHead = head;
      const id = piece.libraryId;
      let text: Promise<string | null> | null = null;
      if (head?.text) {
        text = Promise.resolve(head.text);
      } else if (piece.givenText !== null) {
        text = Promise.resolve(piece.givenText);
      } else if (ACCOUNTS && id !== null && head?.kind === 'score') {
        text = import('../library/piece-client.ts').then(async (client) =>
          client.loadScoreText(id),
        );
      }
      const source = { text, editable: id !== null && head?.owner === true };
      sheet.setPiece(piece.bytes, this.#seatNames, source).catch(reportError);
    }
    sheet.draw({ songSec, flags: piece.flags });
  }

  /**
   * Builds the score of the current piece again with a new section size (design 3.8). The
   * players, the layout, and the poses change. The sound, the seats, the song time, the play
   * state, and the mute and solo flags stay, because the section size changes only the player
   * counts. The `Player` thus keeps its score, and the music does not stop.
   *
   * @param size The new section size.
   */
  #setSectionSize(size: SectionSize): void {
    if (size === this.#sectionSize) {
      return;
    }
    this.#sectionSize = size;
    this.#applySettings();
    const piece = this.#piece;
    if (!piece || piece.file === PERF_60) {
      return;
    }
    // The stage fades out during the build of the new scene (PF1).
    const ticket = ++this.#rebuilds;
    this.#ui
      .coverStage()
      .then(async () => {
        // A new piece or a later change of the setting replaces this build.
        await this.#rebuildScene(piece, size, () => ticket === this.#rebuilds);
        this.#ui.uncoverStage();
      })
      .catch(reportError);
  }

  /**
   * Builds the score, the plans, and the scene of the current piece again with a section size
   * (design 3.8).
   *
   * @param piece The current piece.
   * @param size The section size.
   * @param live Tells if the build is still needed: a later selection or change replaces it.
   */
  async #rebuildScene(piece: Piece, size: SectionSize, live: () => boolean): Promise<void> {
    const built = await this.#build(planFileSteps(piece.bytes, size, piece.title.title), () => {
      return live() && piece === this.#piece;
    });
    if (!built) {
      return;
    }
    const { score, scene, prepared } = built;
    const { layout, plan, shots } = scene;
    piece.score = score;
    piece.scene = scene;
    piece.clearance = null;
    piece.mix = stageMix(score, layout);
    piece.plan = plan;
    piece.shots = shots;
    piece.meter = meterTrack(score.notes, score.durationSec);
    piece.glow = seatSpans(score.notes, score.seats.length);
    piece.poses = createScenePose(plan);
    this.#scene.show(prepared);
    // The player counts of the seat rows change with the section size (design 2.8).
    this.#showSeats(piece);
    this.#ui.seatList.update(piece.flags, piece.audible);
    // The build stops the frames, so the automatic tier starts a new window (design 2.6).
    this.#tierWatch = watchTier(this.#tierWatch.tier);
    this.#changeCamera('new-piece');
  }

  /**
   * Follows the pointers on the stage: a drag of more than 4 px, a pinch, or a wheel changes the
   * camera to Free mode (design 2.5). A click on the stage does nothing.
   *
   * @param canvas The canvas of the stage.
   */
  #listenForMotion(canvas: HTMLCanvasElement): void {
    /** The press of each pointer that is down on the stage. */
    const presses = new Map<number, PointerPoint>();
    canvas.addEventListener('pointerdown', (event) => {
      presses.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    });
    canvas.addEventListener('pointermove', (event) => {
      const press = presses.get(event.pointerId);
      if (!press) {
        return;
      }
      const motion = motionEvent(press, { x: event.offsetX, y: event.offsetY }, presses.size);
      if (motion) {
        this.#dragged = true;
        this.#changeCamera(motion);
      }
    });
    canvas.addEventListener('pointerup', (event) => {
      const press = presses.get(event.pointerId);
      const up = { x: event.offsetX, y: event.offsetY };
      if (press && presses.size === 1 && isClick(press, up)) {
        this.#clickStage(up);
      }
      presses.delete(event.pointerId);
    });
    canvas.addEventListener('pointercancel', (event) => {
      presses.delete(event.pointerId);
    });
    canvas.addEventListener(
      'wheel',
      () => {
        this.#changeCamera('wheel');
      },
      { passive: true },
    );
  }

  /**
   * Does the action of a click on the stage in Free mode (design 2.3). A click on a player toggles
   * the solo of its seat and shows the seat for 2 s. A click on the floor or the empty space clears
   * each solo. A click on the conductor does nothing. In Cinematic mode a tap only shows the hidden
   * UI, so a click there does nothing.
   *
   * @param point The point of the click on the canvas, in CSS pixels.
   */
  #clickStage(point: PointerPoint): void {
    const piece = this.#piece;
    if (!piece || this.#cameraMode !== 'free') {
      return;
    }
    const camera = this.#scene.viewCamera;
    if (!camera) {
      return;
    }
    const width = Math.max(1, this.#canvas.clientWidth);
    const height = Math.max(1, this.#canvas.clientHeight);
    const origin = camera.getWorldPosition(new Vector3());
    const far = new Vector3((point.x / width) * 2 - 1, 1 - (point.y / height) * 2, 0.5);
    const direction = far.unproject(camera).sub(origin).normalize();
    piece.clearance ??= prepareClearance(piece.scene.layout, piece.scene.models);
    const ray = { origin: origin.toArray(), direction: direction.toArray() };
    const player = pickPlayer(piece.clearance, ray);
    if (player === undefined) {
      return;
    }
    if (player === null) {
      if (piece.flags.some((seat) => seat.soloed)) {
        this.#setSeatFlags(piece.flags.map((seat) => ({ ...seat, soloed: false })));
      }
      return;
    }
    const seatIndex = piece.plan.players[player]?.seatIndex;
    if (seatIndex === undefined) {
      return;
    }
    this.#toggleSeat(seatIndex, 'soloed');
    const { seats, soloist } = piece.score;
    const counts = playerCounts(piece.plan.players, seats.length);
    const row = seatRows(seats, counts, soloist)[seatIndex];
    if (row) {
      this.#ui.showPickLabel(`${row.name}, ${row.animals}`, point);
    }
  }

  /**
   * Changes the camera mode after an event (design 2.5). Each change to Cinematic mode closes the
   * drawer, so that the film starts with no panel (design 2.3). A change back to Free mode does
   * not open it again, so that a drag does not make a panel jump into view. The toggle blends
   * the camera into the new mode, as a crane move. Each other event changes the camera at once.
   *
   * @param event The event.
   */
  #changeCamera(event: CameraEvent): void {
    if (event !== 'new-piece') {
      this.#filmAtPlay = false;
    }
    const mode = nextMode(this.#cameraMode, event);
    if (mode === 'cinematic' && this.#cameraMode === 'free') {
      this.#ui.closeDrawerForFilm();
    }
    if (event === 'toggle') {
      this.#scene.blendNextModeChange();
    }
    const changed = mode !== this.#cameraMode;
    this.#cameraMode = mode;
    if (changed) {
      this.#writeLink();
    }
  }

  /**
   * Writes the address of the current piece (design 2.2, 10.3): the hash of a demo, or the path
   * `/m/<id>` of a piece of a library, with `film=1` in Cinematic mode, so that a copied link
   * opens the same piece in the same mode. A file of the user has no hash, because a link cannot
   * open it. The address adds no entry to the history.
   */
  #writeLink(): void {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    const { pathname, search, hash } = window.location;
    const shown = piece.libraryId === null ? { file: piece.file } : { piece: piece.libraryId };
    const film = this.#cameraMode === 'cinematic';
    const link = pieceLink(shown, film, pathname, search, import.meta.env.BASE_URL);
    if (`${pathname}${search}${hash}` !== link) {
      history.replaceState(history.state, '', link);
    }
  }

  /** Cinematic or Free (design 2.5). */
  get cameraMode(): CameraMode {
    return this.#cameraMode;
  }

  /** The song time of `Player.now()` in the last frame: 0 until the samples are ready. */
  get songTime(): number {
    return this.#songTime;
  }

  /** The pose plan of the current piece, or `null` before the first piece. */
  get plan(): PosePlan | null {
    return this.#piece?.plan ?? null;
  }

  /** The poses of the last frame, or `null` before the first piece. */
  get poses(): ScenePoseBuffer | null {
    return this.#piece?.poses ?? null;
  }

  /**
   * Shows a file on the stage in the rest pose, and loads its samples. The scene of the old piece
   * frees its GPU resources, and the page keeps its renderer. The old piece stops (design 2.2).
   * A selection of the current piece only plays it. A file that does not load keeps the current
   * piece, and the message of 2.8 offers "Try again" (`#failFile()`).
   *
   * @param file The demo, or `perf-60.mid`.
   * @param playWhenReady True if the piece starts when its samples are ready: a selection of the
   *   user. The first screen waits for a click.
   * @returns True if the file shows. False if it did not load, or a later selection replaced it.
   */
  async select(file: StageFile, playWhenReady: boolean): Promise<boolean> {
    const current = this.#piece;
    if (current?.file === file) {
      // A selection of the current demo also replaces a selection that still loads, so that the
      // earlier file does not show after it.
      this.#request++;
      // A selection of the current demo replaces a failed selection and its message.
      if (this.#failedFile !== null) {
        this.#failedFile = null;
        this.#message = null;
      }
      if (playWhenReady && !this.#state.transport.playing && !current.playWhenReady) {
        this.#clickPlay();
      }
      return true;
    }
    const ticket = ++this.#request;
    if (!current) {
      // Before the first piece, the title names the file at once, also on a slow network.
      const lines = stageFileTitle(file);
      this.#showTitle(lines, pageTitle(lines, true));
    }
    const bytes = await fetchStageFile(file).catch((error: Error) => {
      if (ticket === this.#request) {
        this.#failFile(file, error);
      }
      return null;
    });
    if (!bytes || ticket !== this.#request) {
      return false;
    }
    if (current) {
      // The build of the new scene stops the frames, so the stage fades out first (PF1).
      await this.#ui.coverStage();
      if (ticket !== this.#request) {
        this.#ui.uncoverStage();
        return false;
      }
    }
    const sectionSize = sectionSizeOf(file, this.#sectionSize);
    // The new piece replaces a build of the section size of the current piece.
    this.#rebuilds++;
    const built = await this.#build(planFileSteps(bytes, sectionSize, file), () => {
      return ticket === this.#request;
    });
    if (!built) {
      // A later selection replaced the build. The stage shows the current piece again.
      if (current) {
        this.#ui.uncoverStage();
      }
      return false;
    }
    const { score, scene, prepared } = built;
    const title = stageFileTitle(file);
    const piece = preparePiece(
      { file, libraryId: null, title, pageTitle: pageTitle(title, true), bytes, score },
      scene,
      playWhenReady || this.#playWhenShown,
    );
    this.#showPiece(piece, prepared);
    if (current) {
      this.#ui.uncoverStage();
    }
    this.#followSectionSize(piece, sectionSize);
    return true;
  }

  /**
   * Builds the score, the plans, and the 3D scene of a file in slices of the main thread (design
   * 7.2), after the build before it.
   *
   * @param planned The steps of the score and its plans.
   * @param live Tells if the result is still needed.
   * @returns The score, its scene, and its 3D scene, or `null` if a later selection replaced it.
   */
  async #build(planned: Steps<PlannedScore>, live: () => boolean): Promise<BuiltScore | null> {
    const before = this.#lastBuild;
    const scene = this.#scene;
    const steps = (function* (): Steps<BuiltScore> {
      const { score, scene: plans } = yield* planned;
      // The first call of the pose code is slower, so it runs in a step before the first frame.
      poseAt(plans.plan, 0, 0, STOPPED.transport, [], createScenePose(plans.plan));
      yield;
      const prepared = yield* scene.prepareSteps(plans.layout, plans.models);
      return { score, scene: plans, prepared };
    })();
    const run = before.then(async () => {
      const built = await this.#runSliced(steps, live);
      // A stopped build frees its scene before the next build starts.
      if (!built) {
        scene.cancelBuild();
      }
      return built;
    });
    this.#lastBuild = run.catch(() => null);
    return run;
  }

  /**
   * Runs the steps of a build in slices of the main thread (`runSliced()`), and counts the build
   * while it runs.
   *
   * @param steps The steps.
   * @param live Tells if the result is still needed.
   * @returns The result, or `null` if the run stopped.
   */
  async #runSliced<T>(steps: Steps<T>, live: () => boolean): Promise<T | null> {
    this.#building++;
    try {
      return await runSliced(steps, live);
    } finally {
      this.#building--;
    }
  }

  /**
   * Selects a demo for the user: a row of the demo list, or "Try again" after its file did not
   * load. The piece starts when its samples are ready (design 2.2). The URL hash names the demo
   * only after its file loads, so that a reload does not open a demo that did not show.
   *
   * @param file The demo, or `perf-60.mid`.
   */
  #selectDemo(file: StageFile): void {
    // A selection is a clear wish to listen (design 2.2).
    this.#audio?.resume();
    this.select(file, true)
      .then((shown) => {
        // The hash opens the demo again after a reload.
        if (shown) {
          this.#writeLink();
        }
      })
      .catch(reportError);
  }

  /** Stops the countdown of the end card at a tap or a key, so that the next demo waits (2.8). */
  #stopCountdown(): void {
    if (this.#countdown === 'running') {
      this.#countdown = 'stopped';
    }
  }

  /**
   * Starts the demo after the current demo (design 2.8): "Next" of the end card, or the end of its
   * countdown. A file of the user has no next demo.
   */
  #playNextDemo(): void {
    const file = this.#piece?.file;
    if (file === undefined || file === null || !isDemoId(file)) {
      return;
    }
    this.#countdown = 'done';
    this.#selectDemo(nextDemo(file));
  }

  /**
   * Shows the end card of a frame and runs its countdown (design 2.8).
   *
   * @param piece The current piece.
   * @param ended True while the piece stands at its end after a play.
   * @param wallTime The wall time of the frame, in seconds.
   */
  #followEnd(piece: Piece, ended: boolean, wallTime: number): void {
    const endedAt = this.#state.transport.changedAtWall ?? wallTime;
    const view = endCardView({
      ended,
      sinceEndSec: wallTime - endedAt,
      still: this.#scene.reducedMotion,
    });
    if (!ended) {
      this.#countdown = 'idle';
    } else if (this.#countdown === 'idle') {
      this.#countdown = 'running';
    }
    const hasNext = piece.file !== null && isDemoId(piece.file);
    const counting = hasNext && this.#countdown === 'running';
    this.#ui.endCard.show(view, counting);
    if (counting && view.countShare >= 1) {
      this.#playNextDemo();
    }
  }

  /**
   * Selects the last file of the user again: a click on its row in the demo list (design 2.8). A
   * click on the row of the file that shows only plays it, as a click on the current demo does.
   */
  #selectOwnFile(): void {
    const file = this.#ownFile;
    if (!file) {
      return;
    }
    this.#audio?.resume();
    const piece = this.#piece;
    // A piece of a library also has no file, but it is no file of the user.
    if (piece?.file === null && piece.libraryId === null) {
      if (!this.#state.transport.playing && !piece.playWhenReady) {
        this.#clickPlay();
      }
      return;
    }
    this.#openFile(file).catch(reportError);
  }

  /**
   * Records a demo file that did not load, and shows the message with "Try again" (design 2.8).
   * The current piece stays. Before the first piece, the title names the demo (`select()`), and
   * the play buttons load the file again.
   *
   * @param file The demo, or `perf-60.mid`.
   * @param error The error of the fetch.
   */
  #failFile(file: StageFile, error: Error): void {
    console.error(error);
    this.#failedFile = file;
    this.#message = failureMessage('file', performance.now() / 1000);
  }

  /**
   * Shows a file that the user selected or dropped, and plays it when its samples are ready
   * (design 2.1, 2.2). A file that the rules of 3.3 refuse keeps the current piece, and the page
   * shows the message of 2.8. It also keeps a demo that still loads. A selection while the page
   * reads the file replaces the file.
   *
   * @param file The file.
   * @param playWhenReady True if the piece starts when its samples are ready. An agent can give
   *   false (design 12.4).
   * @param givenText The score text of the bytes from an agent, for the sheet music, or `null`.
   * @returns `null` when the file shows, else the reason of the file rules, or `replaced`.
   */
  async #openFile(
    file: File,
    playWhenReady = true,
    givenText: string | null = null,
  ): Promise<OpenFailure | null> {
    const before = this.#request;
    const sectionSize = this.#sectionSize;
    const result = await readScoreFile(file, sectionSize);
    if (before !== this.#request) {
      return 'replaced';
    }
    if (!result.ok) {
      this.#showMessage(FILE_ERROR_TEXTS[result.error]);
      return result.error;
    }
    const title = fileTitle(result.score.sequenceName, file.name);
    const source = {
      libraryId: null,
      title,
      pageTitle: pageTitle(title, false),
      name: file.name,
      bytes: result.bytes,
      score: result.score,
      scoreSize: sectionSize,
      library: null,
      givenText,
      startSec: 0,
    };
    const piece = await this.#showBytes(source, playWhenReady, (score) => {
      this.#ownFile = file;
      this.#ui.demoList.showFile(title.title, title.composer, wholeSeconds(score.durationSec));
    });
    // A link cannot open a file of the user, so the hash of the earlier demo goes (design 2.2).
    if (piece) {
      this.#writeLink();
    }
    return piece ? null : 'replaced';
  }

  /**
   * Shows a piece of a library, and plays it when its samples are ready (design 10.2, 10.3). The
   * title shows the composer and the public name of the owner, and the address bar the link of
   * the piece. A piece whose bytes play already, such as a file of the user that "Save to the
   * library" uploaded, only takes the new title and link.
   *
   * @param source The piece and its bytes.
   * @param playWhenReady True if the piece starts when its samples are ready.
   * @returns True if the piece shows. False if a later selection replaced it.
   */
  async openPiece(source: LibraryPiece, playWhenReady: boolean): Promise<boolean> {
    if (!ACCOUNTS) {
      return false;
    }
    const title = { title: source.title, composer: sharedLine(source.composer, source.sharedBy) };
    const page = pageTitle({ title: source.title, composer: source.composer }, true);
    const current = this.#piece;
    const library = { owner: source.owner, kind: source.kind, text: source.text };
    if (current && current.bytes === source.bytes) {
      current.libraryId = source.id;
      current.library = library;
      current.title = title;
      current.pageTitle = page;
      this.#showTitle(title, page);
      this.#ui.endCard.setPiece(title.title, title.composer, null);
      this.#showListRow(current);
      this.#writeLink();
      return true;
    }

    const piece = await this.#showBytes(
      {
        libraryId: source.id,
        title,
        pageTitle: page,
        name: source.title,
        bytes: source.bytes,
        score: source.score?.score ?? null,
        scoreSize: source.score?.size ?? this.#sectionSize,
        library,
        givenText: null,
        startSec: 0,
      },
      playWhenReady,
    );
    if (piece) {
      this.#writeLink();
    }
    return piece !== null;
  }

  /**
   * Opens the link `/m/<id>` of a piece of a library (design 10.3): `library/piece-client.ts`
   * loads the piece and its bytes before the first frame. A link with no piece for this user shows
   * the default demo with the message of 10.2, and the address goes back to the start page. A
   * selection during the load replaces the link.
   *
   * @param id The id of the path.
   */
  async openLink(id: string): Promise<void> {
    if (!ACCOUNTS) {
      return;
    }
    const ticket = this.#request;
    const { loadLinkedPiece } = await import('../library/piece-client.ts');
    const linked = await loadLinkedPiece(id);
    if (ticket !== this.#request) {
      return;
    }
    if ('detail' in linked) {
      const { detail, bytes } = linked;
      const { title, composer, sharedBy, owner, kind } = detail;
      const piece = { id, title, composer, sharedBy, bytes, score: null, owner, kind, text: null };
      const shown = await this.openPiece(piece, false);
      const score = this.#piece?.score;
      if (!shown || !score) {
        return;
      }
      // The tab "Music" shows the list that holds the piece of the link: the library of its owner,
      // or "Discover" with the piece as a row (design 10.2). The list loads after the next frame,
      // so that the chunk `library` does not slow the first frame of the piece.
      if (!owner) {
        const durationSec = wholeSeconds(score.durationSec);
        this.#linked = { id, title, composer, sharedBy, durationSec, listedAt: '' };
      }
      requestAnimationFrame(() => {
        this.#ui.showMusicView(owner ? 'library' : 'discover');
      });
      return;
    }

    const shown = await this.select(DEFAULT_DEMO, false);
    if (!shown) {
      return;
    }
    // A new piece clears the message, so it shows after the default demo.
    this.#showMessage(linked.text);
    if (linked.missing) {
      this.#writeLink();
    }
  }

  /**
   * Builds and shows a piece from its bytes: a file of the user or a piece of a library. The stage
   * fades out during the build, and a later selection replaces it.
   *
   * @param source The bytes, the score when the page built it already, and the texts.
   * @param playWhenReady True if the piece starts when its samples are ready.
   * @param beforeShow Runs with the new score before the piece shows, or `undefined`.
   * @returns The piece, or `null` if a later selection replaced it.
   */
  async #showBytes(
    source: BytesSource,
    playWhenReady: boolean,
    beforeShow?: (score: Score) => void,
  ): Promise<Piece | null> {
    const ticket = ++this.#request;
    // An accepted file closes the sheet of a phone, so that the new piece shows. A refused file
    // keeps it, so that the user can select another file (design 2.8).
    this.#ui.closeSheetAfterSelection();
    const covered = this.#piece !== null;
    if (covered) {
      // The build of the new scene stops the frames, so the stage fades out first (PF1).
      await this.#ui.coverStage();
      if (ticket !== this.#request) {
        this.#ui.uncoverStage();
        return null;
      }
    }
    const { bytes, score: given } = source;
    // The section size can change while the page reads the file.
    const size = this.#sectionSize;
    // The new piece replaces a build of the section size of the current piece.
    this.#rebuilds++;
    const built = await this.#build(
      given && source.scoreSize === size
        ? planScoreSteps(given)
        : planFileSteps(bytes, size, source.name),
      () => ticket === this.#request,
    );
    if (!built) {
      // A later selection replaced the build. The stage shows the current piece again.
      if (covered) {
        this.#ui.uncoverStage();
      }
      return null;
    }
    const { score, scene, prepared } = built;
    const { libraryId, title, pageTitle: page } = source;
    const piece = preparePiece(
      { file: null, libraryId, title, pageTitle: page, bytes, score },
      scene,
      playWhenReady || this.#playWhenShown,
    );
    piece.library = source.library;
    piece.givenText = source.givenText;
    piece.startSec = source.startSec;
    beforeShow?.(score);
    this.#showPiece(piece, prepared);
    if (covered) {
      this.#ui.uncoverStage();
    }
    this.#followSectionSize(piece, size);
    return piece;
  }

  /**
   * Builds the scene of a new piece again when the setting "Section size" changed during its
   * build (design 3.8). The build used the size of its start.
   *
   * @param piece The new piece.
   * @param built The section size of its build.
   */
  #followSectionSize(piece: Piece, built: SectionSize): void {
    if (piece.file === PERF_60 || built === this.#sectionSize) {
      return;
    }
    const size = this.#sectionSize;
    this.#sectionSize = built;
    this.#setSectionSize(size);
  }

  /**
   * Replaces the current piece with a new one: it stops the old piece, shows the new scene and
   * title, and loads the samples of the new score (design 2.2).
   *
   * @param piece The new piece.
   * @param prepared The 3D scene of its layout.
   */
  #showPiece(piece: Piece, prepared: PreparedLayout): void {
    if (this.#state.transport.playing) {
      this.#audio?.player.pause();
    }
    this.#state = STOPPED;
    this.#seekSec = null;
    // A message of the old piece does not hold for the new one.
    this.#message = null;
    this.#failedFile = null;
    this.#playWhenShown = false;
    this.#piece = piece;
    this.#scene.show(prepared);
    // The mode stays. Cinematic mode takes the shots of the new score (design 2.5).
    this.#changeCamera('new-piece');
    const demo = piece.file !== null && isDemoId(piece.file) ? piece.file : null;
    this.#showTitle(piece.title, piece.pageTitle);
    const next = demo === null ? null : DEMOS[nextDemo(demo)].title;
    this.#ui.endCard.setPiece(piece.title.title, piece.title.composer, next);
    this.#showListRow(piece);
    this.#ui.credits.show(demo);
    this.#showSeats(piece);
    // The button "Auto" of the section size names the size of the new piece (design 2.8).
    this.#applySettings();
    this.#loadAudio(piece);
    // The screenshot script (tools/screenshots.ts) waits for this attribute. A file of the user
    // has the value `file`.
    this.#canvas.dataset['demo'] = piece.file ?? 'file';
  }

  /**
   * Marks the row of a piece in the demo list: a demo, or the row of the file of the user. A piece
   * of a library has its row in the library panel (design 10.2).
   *
   * @param piece The current piece.
   */
  #showListRow(piece: Piece): void {
    const { file } = piece;
    if (file !== null) {
      this.#ui.demoList.show(isDemoId(file) ? file : null);
    } else {
      this.#ui.demoList.show(piece.libraryId === null ? 'file' : null);
    }
    // The row of a piece of the library takes the meter after the demo list gave it up.
    this.#library?.showCurrent(piece.libraryId);
  }

  /**
   * Shows the title of a piece at the top left and in the title of the page (design 2.8).
   *
   * @param lines The title lines.
   * @param page The title of the page, from `pageTitle()`.
   */
  #showTitle(lines: TitleLines, page: string): void {
    this.#ui.title.show(lines.title, lines.composer);
    this.#ui.titleCard.setPiece(lines.title, lines.composer);
    this.#media.showPiece(lines);
    document.title = page;
  }

  /**
   * Shows the seat rows of a piece, with the players of its scene (design 2.8).
   *
   * @param piece The piece.
   */
  #showSeats(piece: Piece): void {
    const { seats, soloist } = piece.score;
    const counts = playerCounts(piece.plan.players, seats.length);
    const rows = seatRows(seats, counts, soloist);
    this.#seatNames = rows.map((row) => row.name);
    this.#ui.seatList.show(rows);
  }

  /**
   * Toggles the mute or the solo button of a seat (design 6.6). The seats that change get the new
   * value in the `Player` and in the poses. While the samples load, the `Player` gets the silent
   * seats when they are ready (`#sendSilentSeats()`).
   *
   * @param seatIndex The seat.
   * @param flag The button.
   */
  #toggleSeat(seatIndex: number, flag: SeatFlag): void {
    const piece = this.#piece;
    if (piece) {
      this.#setSeatFlags(toggleSeatFlag(piece.flags, seatIndex, flag));
    }
  }

  /**
   * Gives the seats of the current piece new mute and solo flags (design 6.6): a click on a
   * toggle, or a click on the stage away from the animals, which clears each solo flag. The seats
   * that change get the new value in the `Player` and in the poses.
   *
   * @param flags The new flags of each seat. A missing entry has no flag.
   */
  #setSeatFlags(flags: readonly SeatFlags[]): void {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    piece.flags = flags;
    const audible = seatsAudible(piece.flags, piece.score.seats.length);
    const changed = changedSeats(piece.audible, audible);
    piece.audibility = followAudibility(piece.audibility, audible, performance.now() / 1000);
    piece.audible = audible;
    this.#ui.seatList.update(piece.flags, audible);
    const player = this.#audio?.player;
    if (player && piece.samples === 'ready') {
      for (const i of changed) {
        player.setSeatAudible(i, audible[i] ?? true);
      }
    }
  }

  /**
   * Sends the silent seats of a piece to the `Player` after its samples load. A load resets the
   * seat flags of the `Player`, and a flag before the load has no effect on the new score
   * (design 6.6, 6.8).
   *
   * @param piece The piece with its samples ready.
   */
  #sendSilentSeats(piece: Piece): void {
    const player = this.#audio?.player;
    for (const [i, audible] of piece.audible.entries()) {
      if (!audible) {
        player?.setSeatAudible(i, false);
      }
    }
  }

  /**
   * Shows a message with no button to the user, for example the refusal of a file (design 2.8,
   * 3.3). It replaces the message that shows.
   *
   * @param text The message text of design 2.8.
   */
  #showMessage(text: string): void {
    this.#message = textMessage(text, performance.now() / 1000);
  }

  /**
   * Tells if a frame of the browser draws under the setting "Frame rate" (design 2.6), and keeps
   * the times of the drawn frames for the counter of the settings.
   *
   * @param nowMs The time of the frame of the browser, in milliseconds.
   * @returns True if the frame draws.
   */
  frameDue(nowMs: number): boolean {
    const due = frameDue(nowMs, this.#lastDrawMs, this.#frameRate);
    if (due === null) {
      return false;
    }
    this.#lastDrawMs = due;
    const times = this.#drawTimes;
    times.push(nowMs);
    while ((times[0] ?? nowMs) <= nowMs - FPS_WINDOW_MS) {
      times.shift();
    }
    return true;
  }

  /**
   * Poses the players from the song time of the `Player`, updates the UI, and renders the scene
   * (design 5.1). Until the samples of the piece are ready, the song time is 0 and the players
   * keep the rest pose. In Cinematic mode, the camera of the shot of the song time shows (5.6).
   * The scene poses only the players in the view of the camera or whose shadow falls into it (9.7).
   */
  frame(): void {
    const wallTime = performance.now() / 1000;
    const piece = this.#piece;
    let shot: CameraPose | null = null;
    let poser: FramePoser | null = null;
    if (piece) {
      // After a failure, the clock of the `Player` stays at the song time of the failure (6.8).
      const audio = this.#audio;
      this.#songTime = audio && piece.samples !== 'loading' ? audio.player.now() : 0;
      this.#seekSec = followSeek(this.#seekSec, this.#songTime);
      // The processor pauses at the song end (design 6.5).
      this.#state = followSongTime(this.#state, this.#songTime, piece.score.durationSec, wallTime);
      const transport = this.#state.transport;
      const { plan, audibility, poses } = piece;
      const songTime = this.#songTime;
      poser = (needed) => poseAt(plan, songTime, wallTime, transport, audibility, poses, needed);
      // The key light moves to the soloed seats (design 2.4, 4.5).
      this.#scene.solo(piece.flags);
      if (this.#cameraMode === 'cinematic') {
        // The shots fill the letterbox of the aspect 21:9 in each viewport. With reduced motion,
        // each shot holds its first camera, and each cut is hard (2.5).
        const view = { aspect: CINEMA_ASPECT, still: this.#scene.reducedMotion };
        shot = cameraAt(piece.shots, this.#songTime, transport, view, this.#shotCamera);
      }
    }
    this.#followTier(wallTime);
    this.#updateUi(wallTime);
    const drawer = this.#ui.drawer;
    // The roll of the note lights has one lane for each seat (design 2.8).
    const rollHeight =
      piece && this.#noteLightsSetting === 'on'
        ? noteLightsHeight(piece.score.seats.length, this.#scene.height)
        : 0;
    this.#ui.showNoteLightsHeight(rollHeight);
    const sheetHeight = this.#sheetSetting === 'on' ? (this.#sheet?.height ?? 0) : 0;
    this.#ui.showSheetHeight(sheetHeight);
    const cover = stageCover({
      phone: this.#phone.matches,
      drawerOpen: drawer.open,
      height: this.#scene.height,
      strip: rollHeight + sheetHeight,
    });
    // The sheet of a phone covers the first screen, so the stage does not need to clear it.
    const ring = this.#phone.matches && drawer.open ? null : this.#ui.firstScreen.ringBox;
    this.#scene.render(shot, cover, ring, poser);
    const scene = this.#scene;
    this.#ui.showLetterbox(scene.letterboxBar, scene.letterboxBottom, scene.letterboxSide);
    this.#showFrame();
    if (piece && !this.#audioStarted) {
      this.#audioStarted = true;
      this.#startAudio().catch((error: Error) => {
        this.#fail(piece, error, 'load');
      });
    }
  }

  /**
   * Writes the frame of the camera on the canvas into the attribute `data-frame` of the canvas:
   * its middle and its scale. The end-to-end tests read it on the built site (design 9.3).
   */
  #showFrame(): void {
    const frame = this.#scene.frame;
    if (!frame) {
      return;
    }
    const text = `${Math.round(frame.x)} ${Math.round(frame.y)} ${frame.scale.toFixed(3)}`;
    if (this.#canvas.dataset['frame'] !== text) {
      this.#canvas.dataset['frame'] = text;
    }
  }

  /**
   * Measures the frame for the automatic tier, and drops the tier of the renderer when the frames
   * are slow (design 2.6). It measures only while the music plays, the tab is visible, no
   * build of a scene runs, and the quality setting is "Auto".
   *
   * @param wallTime The wall time of the frame, in seconds.
   */
  #followTier(wallTime: number): void {
    const measuring =
      this.#quality === 'auto' &&
      this.#state.transport.playing &&
      document.visibilityState === 'visible' &&
      this.#building === 0;
    const before = this.#tierWatch.tier;
    this.#tierWatch = followFrame(this.#tierWatch, wallTime, measuring);
    if (this.#tierWatch.tier !== before) {
      this.#applySettings();
    }
  }

  /**
   * Shows the state of the frame in the UI.
   *
   * @param wallTime The wall time of the frame, in seconds.
   */
  #updateUi(wallTime: number): void {
    const piece = this.#piece;
    const ui = this.#ui;
    // Only the fields of the status: a spread of the piece copied each field of the piece.
    const status: PieceStatus = piece
      ? {
          samples: piece.samples,
          playing: this.#state.transport.playing,
          playWhenReady: piece.playWhenReady,
          played: piece.played,
        }
      : noPieceStatus(this.#failedFile !== null, this.#playWhenShown);
    const loadSec = piece ? wallTime - piece.loadStartSec : 0;
    ui.firstScreen.update(
      firstScreenView(
        status,
        piece?.progress ?? null,
        piece !== null,
        this.#sessionPlayed,
        loadSec,
      ),
    );
    const songSec = shownSongTime(this.#seekSec, this.#songTime);
    const ended = piece !== null && atSongEnd(status, songSec, piece.score.durationSec);
    // In Cinematic mode during play, all controls and panels hide together (design 2.3). Only
    // that rule reads the panels, so Free mode skips their query of the focus in each frame.
    const cinematic = this.#cameraMode === 'cinematic';
    const shown = uiShown({
      cinematic,
      playing: status.playing,
      idleSec: wallTime - this.#activeAt,
      focused: ui.bar.focused,
      hovered: ui.bar.hovered,
      drawerOpen: ui.drawer.open,
      panelFocused: cinematic && ui.panelFocused,
      panelHovered: cinematic && ui.panelHovered,
      held: this.#message !== null || ModalDialog.anyOpen,
    });
    ui.showPanels(shown.panels);
    // The hint shows with the bar during the first piece in Free mode, until the first drag.
    ui.showDragHint(
      !cinematic &&
        !this.#dragged &&
        !ended &&
        piece !== null &&
        piece.played &&
        shown.bar &&
        this.#message === null &&
        !(this.#phone.matches && ui.drawer.open),
    );
    ui.titleCard.show(
      titleCardLevel({
        cinematic,
        played: this.#state.transport.changedAtWall !== null,
        songSec: this.#songTime,
        still: this.#scene.reducedMotion,
      }),
    );
    if (piece) {
      this.#followEnd(piece, ended, wallTime);
    }
    ui.bar.update({
      playLabel: ended ? 'Play again' : playLabel(status),
      pieceShown: piece !== null,
      songSec,
      lengthSec: piece ? wholeSeconds(piece.score.durationSec) : 0,
      seekable: status.samples === 'ready',
      muted: this.#muted || this.#volume === 0,
      volume: this.#volume,
      cinematicCamera: this.#cameraMode === 'cinematic',
      noteLights: this.#noteLightsSetting === 'on',
      sheet: this.#sheetSetting === 'on',
      fullScreen: document.fullscreenElement !== null,
      drawerOpen: ui.drawer.open,
      shown: shown.bar,
    });
    // The counter of the settings changes two times each second, so that it stays readable.
    if (ui.drawer.open && wallTime - this.#fpsShownAt >= FPS_COUNTER_SEC) {
      this.#fpsShownAt = wallTime;
      ui.settings.showFrameRate(measuredFrameRate(this.#drawTimes));
    }
    if (piece) {
      const durationSec = piece.score.durationSec;
      this.#media.follow(
        { playing: status.playing, songSec, durationSec, rate: this.#speed },
        wallTime,
      );
      const started = status.playing || songSec > 0;
      ui.demoList.showLevels(meterLevels(piece.meter, songSec, this.#meterLevels), started);
      this.#noteLights?.draw({
        score: piece.score,
        names: this.#seatNames,
        songSec,
        audible: piece.audible,
        lit: started,
      });
      this.#drawSheet(piece, songSec);
      if (this.#seatLevels.length !== piece.score.seats.length) {
        this.#seatLevels = new Float32Array(piece.score.seats.length);
      }
      // A play reads the song time 0 for a frame before its count-in, and the song time stops at
      // the last note-off. Thus the dots show only between the start and the end of the piece, so
      // that the first notes do not flash and the last notes do not stay.
      ui.seatList.showLevels(
        seatLevels(piece.glow, songSec, piece.audible, this.#seatLevels),
        songSec > 0 && songSec < piece.score.durationSec,
      );
    }
    this.#message = followMessage(this.#message, wallTime, ui.message.held);
    ui.message.update(this.#message);
    // The smoke test and the screenshot script wait for this attribute (`SAMPLES_READY`).
    if (document.body.dataset['samples'] !== status.samples) {
      document.body.dataset['samples'] = status.samples;
    }
    // The smoke test reads the song time here on the built site, which has no dev hook (9.3).
    const songTime = songTimeValue(this.#songTime);
    if (this.#canvas.dataset['songTime'] !== songTime) {
      this.#canvas.dataset['songTime'] = songTime;
    }
  }

  /**
   * Does the action of a click on play (design 2.4). Before the first piece, a click loads the
   * demo file again after it did not load. Else it waits for the first piece, and a second click
   * cancels the wait (design 2.2).
   */
  #clickPlay(): void {
    const piece = this.#piece;
    if (!piece) {
      if (this.#failedFile !== null) {
        this.#selectDemo(this.#failedFile);
      } else {
        this.#playWhenShown = !this.#playWhenShown;
      }
      return;
    }
    const action = playAction({ ...piece, playing: this.#state.transport.playing });
    switch (action) {
      case 'play':
        this.#play(piece);
        break;
      case 'pause':
        this.#pause();
        break;
      case 'wait':
        piece.playWhenReady = true;
        this.#audio?.resume();
        break;
      case 'cancel':
        piece.playWhenReady = false;
        break;
      case 'retry':
        this.#retry(piece);
        break;
    }
  }

  /**
   * Starts the piece in Cinematic mode: "Watch as a film" of the first screen (design 2.2, 2.8).
   * The camera changes at the play, so that a piece that waits for its samples keeps the first
   * screen in Free mode until then. A piece that already waits keeps its wait.
   */
  #watchFilm(): void {
    this.#filmAtPlay = true;
    const piece = this.#piece;
    if (!piece) {
      if (!this.#playWhenShown) {
        this.#clickPlay();
      }
      return;
    }
    const action = playAction({ ...piece, playing: this.#state.transport.playing });
    if (action === 'play' || action === 'wait' || action === 'retry') {
      this.#clickPlay();
    }
  }

  /**
   * Sets the start mode of the next play from the URL hash (design 2.2): `film=1` starts the piece
   * in Cinematic mode at its first play.
   *
   * @param film True for `film=1`.
   */
  setFilmAtPlay(film: boolean): void {
    this.#filmAtPlay = film;
  }

  /**
   * Gives the agent tools of WebMCP the parts of the app that they use (design 12.6). Each method
   * calls the function that a control of the UI calls, so the UI shows each change of an agent.
   *
   * @returns The controls.
   */
  agentControls(): AgentControls {
    return {
      tools: agentTools(),
      firstScreen: this.#ui.firstScreen.element,
      state: () => this.#agentState(),
      seats: () => {
        const piece = this.#piece;
        if (!piece) {
          return null;
        }
        const { seats, soloist } = piece.score;
        const counts = playerCounts(piece.plan.players, seats.length);
        return {
          rows: seatRows(seats, counts, soloist),
          flags: piece.flags,
          audible: piece.audible,
        };
      },
      editing: () => this.#library?.editing ?? false,
      resumeAudio: () => {
        this.#audio?.resume();
        return this.#audio?.contextState() ?? null;
      },
      selectDemo: async (id, play) => {
        const shown = await this.select(id, play);
        if (shown) {
          this.#writeLink();
        }
        return shown ? null : this.#failedFile === id ? 'load' : 'replaced';
      },
      openBytes: (bytes, fileName, play, text) =>
        this.#openFile(new File([bytes.slice()], fileName), play, text),
      openPiece: (piece, play) => this.openPiece(piece, play),
      setPlayback: (change) => {
        const piece = this.#piece;
        if (!piece) {
          return 'no-piece';
        }
        if (change.positionSec !== undefined && piece.samples !== 'ready') {
          return 'not-ready';
        }
        if (change.speed !== undefined) {
          this.#speed = change.speed;
          this.#audio?.player.setRate(change.speed);
          this.#ui.bar.showSpeed(change.speed);
        }
        if (change.volume !== undefined) {
          this.#setVolume(change.volume);
        }
        if (change.muted !== undefined && change.muted !== this.#muted) {
          this.#toggleMute();
        }
        if (change.positionSec !== undefined) {
          this.#seek(change.positionSec);
        }
        const going = this.#state.transport.playing || piece.playWhenReady;
        if (change.playing !== undefined && change.playing !== going) {
          this.#clickPlay();
        }
        return null;
      },
      setView: ({ camera, strip }) => {
        if (camera !== undefined && camera !== this.#cameraMode) {
          this.#changeCamera('toggle');
        }
        if (strip !== undefined) {
          this.#setNoteLights(strip === 'note-lights' ? 'on' : 'off');
          this.#setSheet(strip === 'sheet' ? 'on' : 'off');
        }
      },
      setSeatFlags: (flags) => {
        this.#setSeatFlags(flags);
      },
    };
  }

  /**
   * Gives the state of the stage for the agent tools, with plain values (design 12.3).
   *
   * @returns The state.
   */
  #agentState(): StageState {
    const piece = this.#piece;
    return {
      piece: piece && {
        file: piece.file,
        libraryId: piece.libraryId,
        title: piece.title,
        durationSec: piece.score.durationSec,
        bytes: piece.bytes,
        samples: piece.samples,
        played: piece.played,
        playWhenReady: piece.playWhenReady,
      },
      playing: this.#state.transport.playing,
      songSec: shownSongTime(this.#seekSec, this.#songTime),
      speed: this.#speed,
      volume: this.#volume,
      muted: this.#muted,
      camera: this.#cameraMode,
      noteLights: this.#noteLightsSetting === 'on',
      sheet: this.#sheetSetting === 'on',
    };
  }

  /**
   * Plays the piece, and records the change in the transport of the pose. A play starts the
   * count-in from the start point (design 5.4, 6.5): the seek point that the listener does not
   * hear yet, else the song time of the `Player`.
   *
   * @param piece The current piece, with its samples ready.
   */
  #play(piece: Piece): void {
    const audio = this.#audio;
    if (!audio || piece.samples !== 'ready') {
      return;
    }
    const from = shownSongTime(this.#seekSec, audio.player.now());
    const wallTime = performance.now() / 1000;
    const { durationSec } = piece.score;
    const start = startPlay(
      this.#state,
      from,
      durationSec,
      piece.plan.beats,
      wallTime,
      this.#speed,
    );
    audio.player.play(start.countInSec);
    this.#state = start.state;
    if (this.#filmAtPlay && this.#cameraMode === 'free') {
      this.#changeCamera('toggle');
    }
    this.#filmAtPlay = false;
    piece.played = true;
    piece.playWhenReady = false;
    this.#sessionPlayed = true;
  }

  /** Pauses the piece. A pause in the count-in goes back to the start point and the rest pose. */
  #pause(): void {
    const audio = this.#audio;
    if (!audio) {
      return;
    }
    const now = audio.player.now();
    audio.player.pause();
    this.#state = setPlaying(this.#state, false, performance.now() / 1000, now);
  }

  /**
   * Seeks the piece (design 6.5). A seek during play ends the count-in.
   *
   * @param songSec The seek point, in song seconds.
   */
  #seek(songSec: number): void {
    const piece = this.#piece;
    const audio = this.#audio;
    if (!piece || !audio || piece.samples !== 'ready') {
      return;
    }
    const point = Math.min(Math.max(0, songSec), piece.score.durationSec);
    audio.player.seek(point);
    this.#seekSec = point;
    this.#state = seekPlayState(this.#state, point);
  }

  /**
   * Moves the volume slider (design 2.8): the slider and the up and the down arrow keys. A move of
   * the volume turns the mute button off.
   *
   * @param volume The new position of the volume slider, from 0 to 100.
   */
  #setVolume(volume: number): void {
    this.#volume = volume;
    this.#muted = false;
    this.#applyVolume();
  }

  /** Turns the mute button on or off (design 2.8): the mute button and the key M. */
  #toggleMute(): void {
    this.#muted = !this.#muted;
    this.#applyVolume();
  }

  /** Sends the gain of the volume slider and the mute button to the `Player`. */
  #applyVolume(): void {
    this.#audio?.player.setVolume(volumeGain(this.#volume, this.#muted));
  }

  /**
   * Pauses the transport after a failure, and offers a retry on the play buttons and in the message
   * of the failure (design 2.8). The console gets the error.
   *
   * @param failed The piece whose audio failed.
   * @param error The error.
   * @param failure `load` for the audio module or the samples, `play` for a later failure.
   */
  #fail(failed: Piece, error: Error, failure: Failure): void {
    console.error(error);
    failed.samples = 'failed';
    failed.playWhenReady = false;
    if (failed === this.#piece) {
      const wallTime = performance.now() / 1000;
      this.#state = setPlaying(this.#state, false, wallTime, this.#songTime);
      this.#seekSec = null;
      this.#message = failureMessage(failure, wallTime);
      // "Try again" of this message retries only the audio. An earlier failed demo file stays.
      this.#failedFile = null;
    }
  }

  /**
   * Loads the samples of a piece into the `Player`. The piece starts when its samples are ready
   * and its `playWhenReady` is true (design 2.2).
   *
   * @param loading The piece.
   */
  #loadAudio(loading: Piece): void {
    const audio = this.#audio;
    if (!audio) {
      return;
    }
    const gainDb = pieceGainDb(loading.file, this.#mix);
    const score = { ...loading.score, mix: loading.mix, gainDb };
    loading.loadStartSec = performance.now() / 1000;
    audio.player
      .load(score, (progress) => {
        loading.progress = progress;
      })
      .then(() => {
        loading.samples = 'ready';
        this.#sendSilentSeats(loading);
        if (loading === this.#piece && loading.playWhenReady) {
          // A draft of the score editor starts at the first bar of its page (design 11.7).
          if (loading.startSec > 0) {
            this.#seek(loading.startSec);
          }
          this.#play(loading);
        }
      })
      .catch((error: Error) => {
        // The app ignores a load that a later selection replaced (design 6.8).
        if (!audio.replaced(error)) {
          this.#fail(loading, error, 'load');
        }
      });
  }

  /**
   * Starts the audio module again, or loads the samples again, after a failure. A click on play
   * asks for it, so the piece starts when its samples are ready.
   *
   * @param failed The piece whose audio failed.
   */
  #retry(failed: Piece): void {
    // The play button and the message both offer the retry. The message of the failure closes.
    this.#message = null;
    failed.samples = 'loading';
    failed.progress = null;
    failed.playWhenReady = true;
    if (this.#audio) {
      this.#audio.resume();
      this.#loadAudio(failed);
    } else {
      this.#startAudio().catch((error: Error) => {
        this.#fail(failed, error, 'load');
      });
    }
  }

  /**
   * Loads the audio module after the first frame of the scene (design 6.3, 7.2), creates the
   * `Player` with the speed and the volume of the bar, and loads the samples of the current
   * piece before the first click.
   */
  async #startAudio(): Promise<void> {
    const { LoadReplacedError, WorkletPlayer } = await import('../audio/player.ts');
    // With the audio service started, the `AudioContext` does not block the main thread.
    await this.#audioOutput;
    const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
    // On iOS, the music plays with the silent switch on (design 2.4).
    playWithSilentSwitch(navigator);
    // A failure during play pauses the transport, so that the animals do not play with no sound.
    // The next load starts a new engine (design 6.8).
    const player = new WorkletPlayer(
      baseUrl,
      (error) => {
        if (this.#piece) {
          this.#fail(this.#piece, error, 'play');
        }
      },
      this.#mix,
    );
    player.setRate(this.#speed);
    player.setVolume(volumeGain(this.#volume, this.#muted));
    this.#audio = {
      player,
      replaced: (error) => error instanceof LoadReplacedError,
      resume: () => {
        // A rejected resume needs no report here: the play after the load resumes again, and
        // `play()` gives a rejection to the error function (design 6.8).
        player.context.resume().catch(() => undefined);
      },
      contextState: () => player.context.state,
    };
    if (this.#piece) {
      this.#loadAudio(this.#piece);
    }
  }
}

/** Enters or leaves the full screen of the page. */
function toggleFullScreen(): void {
  const change = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  change.catch(reportError);
}
