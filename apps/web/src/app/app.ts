import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import { poseAt } from '@pawchestra/core/pose/pose-at.ts';
import type { ScenePoseBuffer } from '@pawchestra/core/pose/pose-at.ts';
import type { FramePoser, PreparedLayout, StageScene } from '@pawchestra/render/stage-scene.ts';
import { DEFAULT_SCENE } from '@pawchestra/render/venue.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import { cameraAt, createCameraPose } from '@pawchestra/core/shots/camera-at.ts';
import type { CameraPose, CameraPoseBuffer, ShotPlan } from '@pawchestra/core/shots/types.ts';
import type { FrameCover, ScreenBox } from '@pawchestra/core/shots/frame.ts';
import { CINEMA_ASPECT } from '@pawchestra/core/shots/view.ts';
import type { Score, SectionCounts, SectionId, SectionSize } from '@pawchestra/core/score/types.ts';
import { automaticCues, directedPlan } from '@pawchestra/core/shots/directed.ts';
import type { DirectorCue } from '@pawchestra/core/shots/directed.ts';
import { withBowShot } from '@pawchestra/core/shots/bow-shot.ts';
import { END_BOW_SEC } from '@pawchestra/core/pose/end-bow.ts';
import { songTimeAt } from '@pawchestra/audio/clock.ts';
import { effectTime } from '@pawchestra/render/stage-scene.ts';
import { STAGE_STYLES } from '@pawchestra/render/stage-style.ts';
import { letterbox } from '@pawchestra/render/letterbox.ts';
import { focusKindOf, keepKeysAfterClick } from '../ui/dom.ts';
import type { LibraryPiece } from '../library/host.ts';
import { ModalDialog } from '../ui/modal-dialog.ts';
import { copyFrame } from '../ui/postcard.ts';
import { Ui } from '../ui/ui.ts';
import { Director } from '../ui/director.ts';
import type { DirectorPiece, DirectorRow } from '../ui/director.ts';
import { RenderPanel } from '../ui/render-panel.ts';
import { OrchestraPanel } from '../ui/orchestra-panel.ts';
import type { CaptureEditor } from '../ui/capture-editor.ts';
import type { FirstScreenView } from '../ui/first-screen.ts';
import { BackdropControl } from './backdrop-control.ts';
import { loadOrchestra, saveOrchestra } from './orchestra-store.ts';
import type { OrchestraSettings } from './orchestra-store.ts';
import { canRenderVideo } from './render-formats.ts';
import type { RenderFormat, RenderOptions } from './render-formats.ts';
import { drawTitleCard, pageFonts } from './render-titles.ts';
import type { RenderTitleFonts, RenderTitleLines } from './render-titles.ts';
import type { VideoRender } from './render-video.ts';
import type { CaptureSize } from './capture-image.ts';
import { ACCOUNTS } from './accounts.ts';
import { agentTools } from './agent-controls.ts';
import type { AgentControls, OpenFailure, StageState } from './agent-controls.ts';
import { DEFAULT_VOLUME, uiShown } from './bar-rules.ts';
import { nextMode } from './camera-mode.ts';
import type { CameraEvent, CameraMode } from './camera-mode.ts';
import type { Speed } from './bar-rules.ts';
import { sharedLine } from '@pawchestra/core/contract/api.ts';
import { PERF_60, demoInfo } from '@pawchestra/core/contract/demos.ts';
import { isDemoId } from './demos.ts';
import { endCardView, nextDemo } from './end-card.ts';
import type { StageFile } from '@pawchestra/core/contract/demos.ts';
import { FILE_ERROR_TEXTS, readScoreFile } from './file-rules.ts';
import { fileTitle } from '@pawchestra/core/contract/file-title.ts';
import { keyAction, keySeekPoint, keyVolume } from './keys.ts';
import { METER_BARS, meterLevels, seatLevels } from './meter.ts';
import { failureMessage, followMessage, textMessage } from './messages.ts';
import type { Message } from './messages.ts';
import type { TitleLines } from '@pawchestra/core/contract/file-title.ts';
import { mixOfQuery } from './mix-query.ts';
import { pageTitle } from '@pawchestra/core/contract/page-title.ts';
import {
  fetchStageFile,
  pieceSeatRows,
  preparePiece,
  sceneParts,
  sectionSizeOf,
  stageFileTitle,
} from './piece.ts';
import type { BytesSource, Piece } from './piece.ts';
import { Playback } from './playback.ts';
import { Strips } from './strips.ts';
import { LibraryBridge } from './library-bridge.ts';
import { listenToStage, stageRay } from './stage-pointer.ts';
import { SceneBuilds } from './scene-builds.ts';
import { FramePace } from './frame-pace.ts';
import { pieceLink } from './piece-link.ts';
import {
  atSongEnd,
  firstScreenView,
  noPieceStatus,
  playAction,
  playLabel,
} from './play-control.ts';
import type { PieceStatus } from './play-control.ts';
import { pickPlayer } from './pick.ts';
import { playerCounts } from './seat-text.ts';
import type { PointerPoint } from './pick.ts';
import { prepareClearance } from '@pawchestra/core/shots/clearance.ts';
import { changedSeats, followAudibility, seatsAudible, toggleSeatFlag } from './seat-flags.ts';
import type { SeatFlag, SeatFlags } from './seat-flags.ts';
import { noteLightsHeight, stageCover } from './stage-cover.ts';
import { PHONE_LAYOUT_QUERY } from './phone-layout.ts';
import { planFileSteps, planScoreSteps } from './scene-plan.ts';
import { pageDocumentTitle, pageOfPath, pagePath } from './pages.ts';
import type { AppPage } from './pages.ts';
import { autoLabels, notesSetting } from './settings.ts';
import type { FrameRateSetting, QualitySetting, WireframeSetting } from './settings.ts';
import { SystemMedia } from './system-media.ts';
import { songTimeValue, wholeSeconds } from './time-text.ts';
import { titleCardLevel } from './title-card.ts';

/** In milliseconds (design 2.8). Without a frame, the stage fades in place of the postcard. */
const FRAME_COPY_WAIT_MS = 100;

/** The first screen of a site with no demo: the play button opens a MIDI file. */
const EMPTY_FIRST_SCREEN: FirstScreenView = {
  shown: true,
  loading: false,
  waiting: false,
  pending: false,
  intro: false,
  playLabel: 'Play',
  loadShare: 0,
  loadText: '',
  note: 'Open a MIDI file to start, or drop one on the page',
};

/** The song seconds after the song end that a render keeps, for the release and the hall. */
const RENDER_TAIL_SEC = 2.5;

/**
 * The seconds after the bow of the conductor that a render with the ending keeps (design 5.4):
 * the bear faces the orchestra again, and the film holds this time before its end.
 */
const RENDER_BOW_HOLD_SEC = 1;

/** The time without a move of the playback after which a render shows a warning, in seconds. */
const RENDER_IDLE_WARN_SEC = 3;

/** The time without a move of the playback after which a render stops with an error, in seconds. */
const RENDER_IDLE_FAIL_SEC = 20;

/** The time without encoder output after which the last step of a render shows a warning. */
const RENDER_QUIET_WARN_MS = 5000;

/** The time that the frame of the stage takes to glide after the drawer closes, in milliseconds. */
const DRAWER_GLIDE_MS = 450;

/** The longest time that a still waits for the parts of its tier, in milliseconds. */
const STILL_WAIT_MS = 6000;

/** The wait after the last change of the panel "Orchestra" before the build, in milliseconds. */
const ORCHESTRA_BUILD_DELAY_MS = 600;

/** The key of the setting "No pig" in the local storage (design 2.8). */
const NO_PIG_KEY = 'orchestra-no-pig';

/** A still of the stage that the capture editor waits for (design 2.5, capture). */
interface StillRequest {
  /** In pixels. */
  readonly size: CaptureSize;
  /** The time of the request, in milliseconds. */
  readonly sinceMs: number;
  readonly resolve: (still: HTMLCanvasElement) => void;
}

/** A render that runs: its video, and the state that the frame loop keeps for it. */
interface RunningRender {
  readonly video: VideoRender;
  readonly durationSec: number;
  readonly format: RenderFormat;
  /** The song seconds after the song end that the video keeps. */
  readonly tailSec: number;
  /** The lines of the title card of the video, or `null` for no titles. */
  readonly titles: RenderTitleLines | null;
  /**
   * The shots of the film with the bow shot at the end (`withBowShot()`, design 5.6), or `null`
   * for a render with no ending.
   */
  readonly bowShots: ShotPlan | null;
  readonly fonts: RenderTitleFonts;
  /** The wall time at which the piece ended, or `null` before its end. */
  endedAt: number | null;
  /** The song time before the render went back to the start of the piece, in seconds. */
  readonly staleSec: number;
  /** True when the playback is at the start of the piece, so the recording can start. */
  armed: boolean;
  /** The largest song time that the render got, in seconds. */
  lastSongSec: number;
  /** The wall time of the last move of the song time, in seconds. */
  movedAt: number;
  /** The timer that watches the render while the page gets no frames. */
  readonly timer: number;
  /** The camera mode and the speed before the render. */
  readonly before: { mode: CameraMode; speed: Speed };
}

/** Gives a time in seconds as minutes and seconds, for example "3:07". */
function clockOf(sec: number): string {
  const whole = Math.floor(sec);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Reads the setting "No pig" from the local storage. A browser with no storage gives false. */
function readNoPig(): boolean {
  try {
    return window.localStorage.getItem(NO_PIG_KEY) === '1';
  } catch {
    return false;
  }
}

/** Writes the setting "No pig". A browser with no storage keeps it only for the session. */
function writeNoPig(on: boolean): void {
  try {
    if (on) {
      window.localStorage.setItem(NO_PIG_KEY, '1');
    } else {
      window.localStorage.removeItem(NO_PIG_KEY);
    }
  } catch {
    // The setting stays for the session.
  }
}

/** True when two sets of player counts of the panel "Orchestra" are equal. */
function sameCounts(a: SectionCounts | undefined, b: SectionCounts): boolean {
  return JSON.stringify(a ?? {}) === JSON.stringify(b);
}

/** Connects the stage, playback, strips, library, and UI (design 2.2, 2.4, 6.5). */
export class App {
  readonly #canvas: HTMLCanvasElement;
  readonly #scene: StageScene;
  readonly #ui: Ui;
  #piece: Piece | null = null;
  readonly #playback: Playback;
  /**
   * The song time of `Player.now()` in the last frame. `frame()` reads it here, because the
   * freeze plugin of `tools/rig/src/close-views/site.ts` changes that line of this file.
   */
  #songTime = 0;
  readonly #meterLevels = new Float32Array(METER_BARS);
  #seatLevels = new Float32Array(0);
  #request = 0;
  #rebuilds = 0;
  readonly #builds: SceneBuilds;
  #frameCopy: {
    readonly copy: Promise<HTMLCanvasElement | null>;
    readonly give: (frame: HTMLCanvasElement | null) => void;
  } | null = null;
  #failedFile: StageFile | null = null;
  #playWhenShown = false;
  #sessionPlayed = false;
  #venue: SceneId = DEFAULT_SCENE;
  #sectionSize: SectionSize = 'auto';
  #quality: QualitySetting = 'auto';
  #frameRate: FrameRateSetting = 'auto';
  #wireframe: WireframeSetting = 'off';
  #seatNames: readonly string[] = [];
  readonly #strips: Strips;
  readonly #library: LibraryBridge;
  readonly #pace: FramePace;
  /** In wall seconds. */
  #activeAt = 0;
  #message: Message | null = null;
  #cameraMode: CameraMode = 'free';
  #filmAtPlay = false;
  /** Stays in memory only, so the page stores no file (design 2.7, 2.8). */
  #ownFile: File | null = null;
  #countdown: 'idle' | 'running' | 'stopped' | 'done' = 'idle';
  #dragged = false;
  #page: AppPage = 'stage';
  #stageTitle = document.title;
  readonly #shotCamera = createCameraPose();
  readonly #phone = window.matchMedia(PHONE_LAYOUT_QUERY);
  readonly #media: SystemMedia;
  /** True when the site has no demo and no file shows yet: the first screen asks for a file. */
  #empty = false;
  /** The value of the setting "No pig" (design 2.8), which the local storage keeps. */
  #noPig = readNoPig();
  /** The camera director: the cues of the camera path of the piece. */
  readonly #director: Director;
  readonly #renderPanel: RenderPanel;
  /** The stage dressing behind the stage and its panel (design 4.5, backdrop). */
  readonly #backdrop: BackdropControl;
  /** The rows and the player counts of the panel "Orchestra" (design 2.8, 3.8, 4.5). */
  #orchestra: OrchestraSettings = loadOrchestra();
  readonly #orchestraPanel: OrchestraPanel;
  #orchestraTimer: ReturnType<typeof setTimeout> | undefined;
  /** The buttons at the top of the stage that open the director, the panels, and the render. */
  readonly #studio: HTMLElement;
  #render: RunningRender | null = null;
  /** The render that writes its file, after the recording, or `null`. */
  #writing: VideoRender | null = null;
  /** True while a render starts: the encoders load. */
  #renderStarting = false;
  /** The editor of the still image of a capture (design 2.5, capture), after its first load. */
  #captureEditor: CaptureEditor | null = null;
  /** The still that the next frame renders for the capture editor, or `null`. */
  #stillRequest: StillRequest | null = null;
  /** True while the capture editor holds the stage at the tier of a still (design 2.6). */
  #capturing = false;
  /** The camera of the shot of a still, which `cameraAt()` writes. */
  readonly #stillCamera = createCameraPose();

  constructor(canvas: HTMLCanvasElement, scene: StageScene) {
    this.#canvas = canvas;
    this.#scene = scene;
    this.#builds = new SceneBuilds(scene);
    const current = (): Piece | null => this.#piece;
    const songTime = (): number => this.#songTime;
    const selection = (): number => this.#request;
    const sectionSize = (): SectionSize => this.#sectionSize;
    const seatNames = (): readonly string[] => this.#seatNames;
    const playing = (): boolean => this.#playback.playing;
    this.#playback = new Playback(
      {
        get current() {
          return current();
        },
        get songTime() {
          return songTime();
        },
        onPlay: () => {
          if (this.#filmAtPlay && this.#cameraMode === 'free') {
            this.#changeCamera('toggle');
          }
          this.#filmAtPlay = false;
          this.#sessionPlayed = true;
        },
        onFail: (failure, wallTime) => {
          this.#message = failureMessage(failure, wallTime);
          // "Try again" of this message retries only the audio. An earlier failed demo file stays.
          this.#failedFile = null;
        },
      },
      mixOfQuery(window.location.search),
    );
    this.#pace = new FramePace(scene.tier);
    this.#ui = new Ui(
      document.body,
      {
        onPlay: () => {
          this.#clickPlay();
        },
        onWatchFilm: () => {
          this.#watchFilm();
        },
        onSeek: (songSec) => {
          this.#playback.seek(songSec);
        },
        onSpeed: (speed) => {
          this.#playback.setSpeed(speed);
        },
        onVolume: (volume) => {
          this.#playback.setVolume(volume);
        },
        onMute: () => {
          this.#playback.toggleMute();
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
        onPage: (page) => {
          this.showPage(page, true);
        },
        onSignIn: (opener) => {
          this.#library.signIn(opener);
        },
        onSaveFile: (button) => {
          if (this.#ownFile) {
            this.#library.saveFile(this.#ownFile, button);
          }
        },
        onFile: (file) => {
          this.#playback.resume();
          this.#openFile(file).catch(reportError);
        },
        onSeatFlag: (seatIndex, flag) => {
          this.#toggleSeat(seatIndex, flag);
        },
        onScene: (venue) => {
          this.setScene(venue);
        },
        onNotes: (notes) => {
          // Each strip turns the other one off (design 2.8, 11.6).
          if (notes === 'sheet') {
            this.#strips.setSheet('on');
          } else {
            this.#strips.setSheet('off');
            this.#strips.setNoteLights(notes === 'note-lights' ? 'on' : 'off');
          }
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
        onWireframe: (wireframe) => {
          this.#wireframe = wireframe;
          this.#applySettings();
        },
        onNoPig: (on) => {
          this.#setNoPig(on);
        },
        onRetry: () => {
          this.#message = null;
          if (this.#strips.sheetFailed) {
            this.#strips.setSheet('on');
          } else if (this.#library.failed) {
            this.#library.retry();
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
    this.#strips = new Strips(this.#ui, {
      onChange: () => {
        this.#applySettings();
      },
      onSheetFail: () => {
        this.#message = failureMessage('sheet', performance.now() / 1000);
      },
      editScore: () => {
        this.#library.editScore();
      },
    });
    this.#library = new LibraryBridge(this.#ui, {
      get current() {
        return current();
      },
      get selection() {
        return selection();
      },
      get sectionSize() {
        return sectionSize();
      },
      get seatNames() {
        return seatNames();
      },
      get playing() {
        return playing();
      },
      resume: () => {
        this.#playback.resume();
      },
      clickPlay: () => {
        this.#clickPlay();
      },
      select: (file, play) => this.select(file, play),
      openPiece: (piece, play) => this.openPiece(piece, play),
      replaceBytes: (bytes, text, startSec, play) =>
        this.#replaceBytes(bytes, text, startSec, play),
      showTitle: (lines, page) => {
        this.#showTitle(lines, page);
      },
      writeLink: () => {
        this.#writeLink();
      },
      showPage: (page) => {
        this.showPage(page, true);
      },
      showMessage: (message) => {
        this.#message = message;
      },
      captureStage: () => {
        this.frame();
        return { canvas: this.#canvas, frame: this.#scene.frame };
      },
    });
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
    listenToStage(canvas, {
      onMotion: (event) => {
        if (event !== 'wheel') {
          this.#dragged = true;
        }
        this.#changeCamera(event);
      },
      onClick: (point) => {
        this.#clickStage(point);
      },
    });
    const artwork = new URL(`${import.meta.env.BASE_URL}share.jpg`, window.location.href).href;
    this.#media = new SystemMedia(navigator, document, artwork, {
      onPlay: () => {
        if (!this.#playback.playing) {
          this.#clickPlay();
        }
      },
      onPause: () => {
        if (this.#playback.playing) {
          this.#playback.pause();
        }
      },
      onSeek: (songSec) => {
        this.#playback.seek(songSec);
      },
    });
    this.#director = new Director({
      onChange: () => {
        if (this.#piece) {
          this.#updateDirected(this.#piece);
        }
      },
      onSeek: (songSec) => {
        this.#playback.seek(songSec);
      },
      onPreview: () => {
        if (this.#cameraMode !== 'cinematic') {
          this.#changeCamera('toggle');
        }
        if (!this.#playback.playing) {
          this.#clickPlay();
        }
      },
      onScreenChange: (cues) => {
        this.#backdrop.setScreenCues(cues);
      },
      automaticCues: () => (this.#piece ? automaticCues(this.#piece.shots) : []),
    });
    this.#backdrop = new BackdropControl(
      (images) => {
        this.#director.setScreenImages(images);
      },
      scene.stageText,
      (style) => {
        scene.setLightStyle(STAGE_STYLES[style].light);
        scene.setStageLook(STAGE_STYLES[style].stage);
      },
      (dressing) => {
        scene.setPropDressing(dressing);
      },
      (light) => {
        // A new light setup moves the key light, so the stage bakes again (design 4.5).
        if (scene.setLightSettings(light)) {
          this.#builds.relight();
        }
      },
      (wind) => {
        scene.setWind(wind);
      },
    );
    scene.setBackdrop(this.#backdrop.group);
    this.#orchestraPanel = new OrchestraPanel({
      onChange: (settings) => {
        this.#setOrchestra(settings);
      },
      players: () => {
        const counts = new Map<SectionId, number>();
        for (const seat of this.#piece?.score.seats ?? []) {
          counts.set(seat.section, (counts.get(seat.section) ?? 0) + seat.playerCount);
        }
        return counts;
      },
    });
    this.#orchestraPanel.setSettings(this.#orchestra);
    this.#renderPanel = new RenderPanel({
      onStart: (format, options) => {
        this.#startRender(format, options).catch((error: Error) => {
          this.#renderStarting = false;
          this.#renderPanel.show('error', 0, `The render did not start: ${error.message}`);
        });
      },
      onTitles: (lines) => {
        this.#ui.titleCard.setPiece(lines.title, lines.subtitle);
        this.#scene.setSheetTitles(lines);
      },
      onCancel: () => {
        // In the last step, the stop ends the wait for the encoders.
        if (this.#writing) {
          this.#writing.cancel();
        } else {
          this.#endRender('stop').catch(reportError);
        }
      },
    });
    this.#studio = this.#createStudio();
    document.body.append(
      this.#studio,
      this.#director.element,
      this.#backdrop.panel.element,
      this.#orchestraPanel.element,
      this.#renderPanel.element,
    );
    // The renderer made its listener first, so it makes its own state again before the steps.
    canvas.addEventListener('webglcontextrestored', () => {
      this.#builds.restore();
    });
    this.#applySettings();
  }

  /**
   * Creates the studio buttons at the top of the stage: "Camera director", "Stage design",
   * "Orchestra", "Capture", and "Render MP4" (docs/fork-features.md).
   */
  #createStudio(): HTMLElement {
    const studio = document.createElement('div');
    studio.className = 'studio';
    const studioButton = (text: string, accent = false): HTMLButtonElement => {
      const button = document.createElement('button');
      button.className = accent ? 'studio-button is-accent' : 'studio-button';
      button.textContent = text;
      return button;
    };
    const directorButton = studioButton('Camera director');
    directorButton.addEventListener('click', () => {
      this.#director.setOpen(!this.#director.open);
      directorButton.setAttribute('aria-pressed', String(this.#director.open));
    });
    const stageButton = studioButton('Stage design');
    const orchestraButton = studioButton('Orchestra');
    // The two panels share one place, so one closes when the other opens.
    const showPanels = (): void => {
      stageButton.setAttribute('aria-pressed', String(this.#backdrop.panel.open));
      orchestraButton.setAttribute('aria-pressed', String(this.#orchestraPanel.open));
    };
    stageButton.addEventListener('click', () => {
      const panel = this.#backdrop.panel;
      panel.setOpen(!panel.open);
      this.#orchestraPanel.setOpen(false);
      showPanels();
    });
    orchestraButton.addEventListener('click', () => {
      const panel = this.#orchestraPanel;
      panel.setOpen(!panel.open);
      this.#backdrop.panel.setOpen(false);
      showPanels();
    });
    for (const panel of [this.#backdrop.panel.element, this.#orchestraPanel.element]) {
      panel.addEventListener('click', (event) => {
        if (event.target instanceof HTMLElement && event.target.closest('.director-close')) {
          showPanels();
        }
      });
    }
    const captureButton = studioButton('Capture');
    captureButton.addEventListener('click', () => {
      this.#openCapture(captureButton).catch(reportError);
    });
    const renderButton = studioButton('Render MP4', true);
    renderButton.addEventListener('click', () => {
      this.#renderPanel.setOpen(!this.#renderPanel.open);
      if (!canRenderVideo()) {
        this.#renderPanel.show(
          'error',
          0,
          'This browser has no WebCodecs, so it cannot render a video. Use a current Chrome, Edge, Firefox, or Safari.',
        );
      }
    });
    studio.append(directorButton, stageButton, orchestraButton, captureButton, renderButton);
    studio.hidden = true;
    return studio;
  }

  /** Handles page keyboard shortcuts (design 2.3, 2.4, 2.8). */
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
      this.#strips.toggleNoteLights();
    } else if (action === 'sheet') {
      this.#strips.toggleSheet();
    } else if (action === 'mute') {
      this.#playback.toggleMute();
    } else if (action === 'volume-up' || action === 'volume-down') {
      this.#playback.setVolume(keyVolume(action, this.#playback.volume));
    } else if (action === 'full-screen') {
      // The bar has no full screen button when the browser has no full screen for the page.
      if (document.fullscreenEnabled) {
        toggleFullScreen();
      }
    } else {
      this.#playback.seek(keySeekPoint(action, this.#playback.shownSec));
    }
  }

  #applySettings(): void {
    const auto = autoLabels(this.#piece?.score.orchestral ?? null, this.#pace.autoTier);
    this.#ui.settings.show({
      notes: notesSetting(this.#strips.noteLights, this.#strips.sheet),
      scene: this.#venue,
      sectionSize: this.#sectionSize,
      quality: this.#quality,
      frameRate: this.#frameRate,
      wireframe: this.#wireframe,
      noPig: this.#noPig,
      auto,
    });
    this.#scene.setTier(
      this.#capturing ? this.#pace.stillTier(this.#quality) : this.#pace.renderTier(this.#quality),
    );
    this.#scene.setWireframe(this.#wireframe === 'on');
  }

  /** Replaces the bytes of a library piece on the stage (design 11.7). `startSec` is in seconds. */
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

  preloadLibrary(): void {
    this.#library.preload();
  }

  showHashPanel(hash: string): boolean {
    return this.#library.showHashPanel(hash);
  }

  /**
   * Selects the venue and rebuilds only the 3D scene, so the music stays intact (design 2.8, 4.5).
   */
  setScene(venue: SceneId): void {
    if (venue === this.#venue) {
      return;
    }
    this.#venue = venue;
    this.#applySettings();
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    this.#writeLink();
    const ticket = ++this.#rebuilds;
    this.#copyNextFrame()
      .then((frame) => this.#ui.coverStage({ frame, view: this.#scene.frame, venue }))
      .then(async () => {
        const prepared = await this.#builds.buildVenue(
          piece.scene.layout,
          piece.scene.models,
          venue,
          piece.score,
          () => ticket === this.#rebuilds && piece === this.#piece,
        );
        if (prepared) {
          this.#scene.show(prepared);
          this.#canvas.dataset['scene'] = venue;
          // The place of the stage dressing depends on the venue (design 4.5).
          this.#backdrop.setStage(this.#scene.stageSide, this.#scene.venue, this.#scene.clearance);
          this.#pace.restartTier();
        }
        this.#ui.uncoverStage();
      })
      .catch(reportError);
  }

  #copyNextFrame(): Promise<HTMLCanvasElement | null> {
    if (this.#frameCopy) {
      return this.#frameCopy.copy;
    }
    let resolve: (frame: HTMLCanvasElement | null) => void = () => undefined;
    const copy = new Promise<HTMLCanvasElement | null>((done) => {
      resolve = done;
    });
    const wait = {
      copy,
      give: (frame: HTMLCanvasElement | null): void => {
        if (this.#frameCopy === wait) {
          this.#frameCopy = null;
          resolve(frame);
        }
      },
    };
    this.#frameCopy = wait;
    setTimeout(() => {
      wait.give(null);
    }, FRAME_COPY_WAIT_MS);
    return copy;
  }

  /**
   * Rebuilds only the players, layout, and poses for a new section size (design 3.8). The `Player`
   * keeps its score, so the music does not stop.
   */
  #setSectionSize(size: SectionSize): void {
    if (size === this.#sectionSize) {
      return;
    }
    this.#sectionSize = size;
    this.#applySettings();
    this.#rebuildCurrent(size);
  }

  /**
   * Changes the setting "No pig" (design 2.8), keeps it in the local storage, and builds the scene
   * of the current piece again. The horn players change species. The sound does not change.
   */
  #setNoPig(on: boolean): void {
    if (on === this.#noPig) {
      return;
    }
    this.#noPig = on;
    writeNoPig(on);
    this.#applySettings();
    this.#rebuildCurrent(this.#sectionSize);
  }

  /**
   * Changes the settings of the panel "Orchestra" (design 2.8), keeps them in the local storage,
   * and builds the scene of the current piece again. The player counts, the layout, and the poses
   * change. The sound does not change.
   */
  #setOrchestra(settings: OrchestraSettings): void {
    this.#orchestra = settings;
    saveOrchestra(settings);
    // A few quick clicks in the panel give one build.
    clearTimeout(this.#orchestraTimer);
    this.#orchestraTimer = setTimeout(() => {
      this.#rebuildCurrent(this.#sectionSize);
    }, ORCHESTRA_BUILD_DELAY_MS);
  }

  /** Builds the scene of the current piece again after a change of a setting, behind the cover. */
  #rebuildCurrent(size: SectionSize): void {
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

  async #rebuildScene(piece: Piece, size: SectionSize, live: () => boolean): Promise<void> {
    const venue = this.#venue;
    const built = await this.#builds.build(
      planFileSteps(piece.bytes, size, piece.title.title, this.#noPig, this.#orchestra),
      () => {
        return live() && piece === this.#piece;
      },
      venue,
    );
    if (!built) {
      return;
    }
    const { score, scene, prepared } = built;
    Object.assign(piece, sceneParts(score, scene));
    this.#updateDirected(piece);
    this.#scene.show(prepared);
    this.#canvas.dataset['scene'] = venue;
    // A new section size can change the stage side.
    this.#backdrop.setStage(this.#scene.stageSide, this.#scene.venue, this.#scene.clearance);
    // The player counts of the seat rows change with the section size (design 2.8).
    this.#showSeats(piece);
    this.#orchestraPanel.refresh();
    this.#ui.seatList.update(piece.flags, piece.audible);
    // The build stops the frames, so the automatic tier starts a new window (design 2.6).
    this.#pace.restartTier();
    this.#changeCamera('new-piece');
  }

  /** Handles a click on the stage in Free mode, with `point` in CSS pixels (design 2.3). */
  #clickStage(point: PointerPoint): void {
    const piece = this.#piece;
    if (!piece || this.#cameraMode !== 'free') {
      return;
    }
    const camera = this.#scene.viewCamera;
    if (!camera) {
      return;
    }
    const ray = stageRay(camera, this.#canvas, point);
    piece.clearance ??= prepareClearance(piece.scene.layout, piece.scene.models);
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
    const row = pieceSeatRows(piece, this.#noPig)[seatIndex];
    if (row) {
      this.#ui.showPickLabel(`${row.name}, ${row.animals}`, point);
    }
  }

  /**
   * Changes the camera mode (design 2.3, 2.5). A change back to Free does not reopen the drawer.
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

  /** Updates the address bar with no new history entry (design 2.2, 10.3). */
  #writeLink(): void {
    // A page of the top nav has its own address (design 2.3).
    const link = this.#page === 'stage' ? this.#link() : null;
    const { pathname, search, hash } = window.location;
    if (link !== null && `${pathname}${search}${hash}` !== link) {
      history.replaceState(history.state, '', link);
    }
  }

  #link(): string | null {
    const piece = this.#piece;
    if (!piece) {
      return null;
    }
    const { pathname, search } = window.location;
    const shown = piece.libraryId === null ? { file: piece.file } : { piece: piece.libraryId };
    const film = this.#cameraMode === 'cinematic';
    return pieceLink(shown, film, pathname, search, import.meta.env.BASE_URL, this.#venue);
  }

  get page(): AppPage {
    return this.#page;
  }

  /** Shows a top-nav page over the stage, or returns to the stage (design 2.3). */
  showPage(page: AppPage, push: boolean): void {
    const from = this.#page;
    if (!ACCOUNTS || page === from) {
      return;
    }
    this.#page = page;
    const base = import.meta.env.BASE_URL;
    const { search } = window.location;
    if (page === 'stage') {
      this.#ui.showPage('stage', false);
      document.title = this.#stageTitle;
      if (push) {
        history.pushState(null, '', `${base}${search}`);
        this.#writeLink();
      }
      return;
    }
    if (push) {
      history.pushState(null, '', `${pagePath(page, base)}${search}`);
    }
    this.#ui.showPage(page, push);
    document.title = pageDocumentTitle(page);
    this.#library.withPanel((panel) => {
      panel.showView(page === 'discover' ? 'discover' : 'library');
    });
  }

  /** Returns true when `path` is handled without opening a new piece (design 2.3). */
  followPath(path: string): boolean {
    const page = pageOfPath(path, import.meta.env.BASE_URL, ACCOUNTS);
    this.showPage(page, false);
    if (page !== 'stage') {
      return true;
    }
    const { pathname, search, hash } = window.location;
    return this.#link() === `${pathname}${search}${hash}`;
  }

  /** Shows the first screen with no demo: the play button opens a MIDI file. */
  showEmpty(): void {
    this.#empty = true;
    const lines = { title: 'Orchestra', composer: 'Open a MIDI file, or drop one on the page' };
    this.#showTitle(lines, pageTitle(lines, false));
  }

  get cameraMode(): CameraMode {
    return this.#cameraMode;
  }

  get songTime(): number {
    return this.#songTime;
  }

  get plan(): PosePlan | null {
    return this.#piece?.plan ?? null;
  }

  get poses(): ScenePoseBuffer | null {
    return this.#piece?.poses ?? null;
  }

  /** Shows a demo or `perf-60.mid` on the stage and loads its samples (design 2.2). */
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
      if (playWhenReady && !this.#playback.playing && !current.playWhenReady) {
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
    const venue = this.#venue;
    // The new piece replaces a build of the section size of the current piece.
    this.#rebuilds++;
    const built = await this.#builds.build(
      planFileSteps(bytes, sectionSize, file, this.#noPig, this.#orchestra),
      () => {
        return ticket === this.#request;
      },
      venue,
    );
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
    this.#showPiece(piece, prepared, venue);
    if (current) {
      this.#ui.uncoverStage();
    }
    this.#followSectionSize(piece, sectionSize);
    this.#followScene(venue);
    return true;
  }

  /**
   * The URL hash names the demo only after its file loads, so that a reload does not open a demo
   * that did not show (design 2.2).
   */
  #selectDemo(file: StageFile): void {
    // A selection is a clear wish to listen (design 2.2).
    this.#playback.resume();
    this.select(file, true)
      .then((shown) => {
        // The hash opens the demo again after a reload.
        if (shown) {
          this.#writeLink();
        }
      })
      .catch(reportError);
  }

  #stopCountdown(): void {
    if (this.#countdown === 'running') {
      this.#countdown = 'stopped';
    }
  }

  #playNextDemo(): void {
    const file = this.#piece?.file;
    if (file === undefined || file === null || !isDemoId(file)) {
      return;
    }
    this.#countdown = 'done';
    this.#selectDemo(nextDemo(file));
  }

  #followEnd(piece: Piece, ended: boolean, wallTime: number): void {
    const endedAt = this.#playback.state.transport.changedAtWall ?? wallTime;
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

  #selectOwnFile(): void {
    const file = this.#ownFile;
    if (!file) {
      return;
    }
    this.#playback.resume();
    const piece = this.#piece;
    // A piece of a library also has no file, but it is no file of the user.
    if (piece?.file === null && piece.libraryId === null) {
      if (!this.#playback.playing && !piece.playWhenReady) {
        this.#clickPlay();
      }
      return;
    }
    this.#openFile(file).catch(reportError);
  }

  #failFile(file: StageFile, error: Error): void {
    console.error(error);
    this.#failedFile = file;
    this.#message = failureMessage('file', performance.now() / 1000);
  }

  /** Shows a selected or dropped file (design 2.1, 2.2, 3.3, 12.4). */
  async #openFile(
    file: File,
    playWhenReady = true,
    givenText: string | null = null,
  ): Promise<OpenFailure | null> {
    const before = this.#request;
    const sectionSize = this.#sectionSize;
    const { counts } = this.#orchestra;
    const result = await readScoreFile(file, sectionSize, counts);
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
      scoreCounts: counts,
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
   * Shows a piece of a library (design 10.2, 10.3). A piece whose bytes play already only takes
   * the new title and link.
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

  async openLink(id: string): Promise<void> {
    await this.#library.openLink(id);
  }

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
    // The section size and venue can change while the page reads the file.
    const size = this.#sectionSize;
    const venue = this.#venue;
    // The new piece replaces a build of the section size of the current piece.
    this.#rebuilds++;
    const built = await this.#builds.build(
      given && source.scoreSize === size && sameCounts(source.scoreCounts, this.#orchestra.counts)
        ? planScoreSteps(given, this.#noPig, this.#orchestra.rows)
        : planFileSteps(bytes, size, source.name, this.#noPig, this.#orchestra),
      () => ticket === this.#request,
      venue,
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
    this.#showPiece(piece, prepared, venue);
    if (covered) {
      this.#ui.uncoverStage();
    }
    this.#followSectionSize(piece, size);
    this.#followScene(venue);
    return piece;
  }

  #followScene(built: SceneId): void {
    if (built === this.#venue) {
      return;
    }
    const target = this.#venue;
    this.#venue = built;
    this.setScene(target);
  }

  #followSectionSize(piece: Piece, built: SectionSize): void {
    if (piece.file === PERF_60 || built === this.#sectionSize) {
      return;
    }
    const size = this.#sectionSize;
    this.#sectionSize = built;
    this.#setSectionSize(size);
  }

  #showPiece(piece: Piece, prepared: PreparedLayout, venue: SceneId): void {
    this.#playback.stop();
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
    const next = demo === null ? null : demoInfo(nextDemo(demo)).title;
    this.#ui.endCard.setPiece(piece.title.title, piece.title.composer, next);
    this.#showListRow(piece);
    this.#ui.credits.show(demo);
    this.#showSeats(piece);
    this.#orchestraPanel.refresh();
    this.#director.setPiece(this.#directorPiece(piece));
    this.#updateDirected(piece);
    this.#backdrop.setStage(this.#scene.stageSide, this.#scene.venue, this.#scene.clearance);
    this.#backdrop.setScreenCues(this.#director.screenCues);
    // The button "Auto" of the section size names the size of the new piece (design 2.8).
    this.#applySettings();
    this.#playback.load(piece);
    // The screenshot script (tools/measure/src/screenshots.ts) waits for this attribute. A file of
    // the user has the value `file`.
    this.#canvas.dataset['demo'] = piece.file ?? 'file';
    this.#canvas.dataset['scene'] = venue;
  }

  #showListRow(piece: Piece): void {
    const { file } = piece;
    if (file !== null) {
      this.#ui.demoList.show(isDemoId(file) ? file : null);
    } else {
      this.#ui.demoList.show(piece.libraryId === null ? 'file' : null);
    }
    // The row of a piece of the library takes the meter after the demo list gave it up.
    this.#library.showCurrent(piece.libraryId);
  }

  #showTitle(lines: TitleLines, page: string): void {
    this.#ui.title.show(lines.title, lines.composer);
    this.#ui.titleCard.setPiece(lines.title, lines.composer);
    this.#renderPanel.setTitles({ title: lines.title, subtitle: lines.composer });
    this.#scene.setSheetTitles({ title: lines.title, subtitle: lines.composer });
    this.#media.showPiece(lines);
    this.#stageTitle = page;
    if (this.#page === 'stage') {
      document.title = page;
    }
  }

  #showSeats(piece: Piece): void {
    const rows = pieceSeatRows(piece, this.#noPig);
    this.#seatNames = rows.map((row) => row.name);
    this.#ui.seatList.show(rows);
  }

  /** Gives the piece of the camera director: the rows of the seats and the notes of the score. */
  #directorPiece(piece: Piece): DirectorPiece {
    const { seats, notes, durationSec } = piece.score;
    const counts = playerCounts(piece.plan.players, seats.length);
    const rows = pieceSeatRows(piece, this.#noPig).map((row, seatIndex): DirectorRow => ({
      seatIndex,
      name: row.name,
      color: row.ring ?? row.color ?? '#b5aa99',
      onStage: (counts[seatIndex] ?? 0) > 0 && seats[seatIndex]?.section !== 'sound-only',
    }));
    return { key: `${piece.title.title}:${Math.round(durationSec)}`, durationSec, rows, notes };
  }

  /** Makes the shots of the camera path of the director again, after a change of the cues. */
  #updateDirected(piece: Piece): void {
    const cues: readonly DirectorCue[] = this.#director.enabled ? this.#director.cues : [];
    piece.directed =
      cues.length === 0
        ? null
        : directedPlan(piece.shots, piece.score, piece.scene.layout, piece.scene.models, cues);
  }

  /**
   * Gives the aspect of the frame of the film: the aspect of the video of a full-frame render, or
   * else `CINEMA_ASPECT` (design 2.5, render).
   */
  #renderFrameAspect(): number {
    const format = this.#render?.format;
    return format && !format.bars ? format.width / format.height : CINEMA_ASPECT;
  }

  /**
   * Starts a render of the film to an MP4 file: the piece plays from the start in Cinematic mode
   * at the speed 1, and the canvas renders at the size of the format.
   */
  async #startRender(format: RenderFormat, options: RenderOptions): Promise<void> {
    const piece = this.#piece;
    const audio = this.#playback.audio;
    if (this.#render || this.#renderStarting || this.#writing) {
      return;
    }
    if (!piece || !audio || piece.samples !== 'ready') {
      this.#renderPanel.show('idle', 0, 'Wait until the instruments are loaded, then try again.');
      return;
    }
    this.#renderStarting = true;
    this.#renderPanel.show('busy', 0, 'Starting the encoders…');
    if (this.#playback.playing) {
      this.#playback.pause();
    }
    const record = audio.record();
    await record.context.resume();
    const { VideoRender } = await import('./render-video.ts');
    const durationSec = piece.score.durationSec;
    const tailSec = options.bow ? END_BOW_SEC + RENDER_BOW_HOLD_SEC : RENDER_TAIL_SEC;
    const video = new VideoRender(
      this.#canvas,
      {
        context: record.context,
        tap: record.tap,
        songTimeAt: (contextTime) => songTimeAt(record.anchors(), contextTime, durationSec),
      },
      format,
      durationSec + tailSec,
    );
    await video.start((status) => {
      this.#renderPanel.show('busy', 0, status);
    });
    if (piece !== this.#piece) {
      video.cancel();
      this.#renderStarting = false;
      this.#renderPanel.show('idle', 0, 'The piece changed. Try again.');
      return;
    }
    const before = { mode: this.#cameraMode, speed: this.#playback.speed };
    this.#playback.setSpeed(1);
    if (this.#cameraMode !== 'cinematic') {
      this.#ui.closeDrawerForFilm();
      this.#cameraMode = 'cinematic';
    }
    this.#ui.closeDrawer();
    this.#director.setOpen(false);
    this.#countdown = 'stopped';
    this.#canvas.style.objectFit = 'contain';
    this.#canvas.style.background = '#000';
    // A full-frame render fills its video: the frame takes the aspect of the video, with no bars.
    this.#scene.setFrameAspect(format.bars ? CINEMA_ASPECT : format.width / format.height);
    this.#scene.resize(format.width, format.height, 1);
    const staleSec = this.#songTime;
    this.#playback.seek(0);
    const timer = window.setInterval(() => {
      this.#watchRender();
    }, 500);
    this.#render = {
      video,
      durationSec,
      format,
      tailSec,
      titles: options.titles ? this.#renderPanel.titles : null,
      bowShots: options.bow
        ? withBowShot(
            piece.directed ?? piece.shots,
            piece.score,
            piece.scene.layout,
            piece.scene.models,
          )
        : null,
      fonts: pageFonts(),
      endedAt: null,
      staleSec,
      armed: false,
      lastSongSec: -Infinity,
      movedAt: performance.now() / 1000,
      timer,
      before,
    };
    this.#renderStarting = false;
    this.#playback.play(piece);
  }

  /**
   * Watches a render between the frames of the page. A hidden tab gets no frames, so the frame
   * loop cannot show the state of the render: this watch shows it.
   */
  #watchRender(): void {
    const render = this.#render;
    if (!render) {
      return;
    }
    if (render.video.error) {
      this.#endRender('fail', `The render failed: ${render.video.error.message}`).catch(
        reportError,
      );
    } else if (document.hidden) {
      // The time in a hidden tab is not a stop of the playback.
      render.movedAt = performance.now() / 1000;
      this.#renderPanel.show(
        'warn',
        render.video.progress,
        'This tab is hidden, so the video gets no new frames. Show this tab again to continue.',
      );
    }
  }

  /**
   * Gives the frame of a render to its video, shows its progress, and ends it at the end time.
   * Each state of the render shows in the panel: the render records, it waits for the playback, or
   * it failed. `wallTime` is in seconds.
   */
  #followRender(wallTime: number): void {
    const render = this.#render;
    if (!render) {
      return;
    }
    const { video, durationSec, format } = render;
    const total = durationSec + render.tailSec;
    // The first frames after the seek can have the song time from before the render. A frame
    // from that time is not a part of the film, and a time at the end of the piece is not the end
    // of the render. The recording thus starts when the song time is back at the start.
    if (!render.armed && (this.#songTime < 1 || this.#songTime < render.staleSec - 1)) {
      render.armed = true;
    }
    if (!render.armed) {
      this.#showRenderWait(
        render,
        wallTime,
        'Starting the playback…',
        'The playback does not start',
      );
      return;
    }
    let songSec = 0;
    try {
      // A resize of the window during the render must not change the size of the video.
      if (this.#canvas.width !== format.width || this.#canvas.height !== format.height) {
        this.#scene.resize(format.width, format.height, 1);
      }
      const playing = this.#playback.playing;
      if (
        render.endedAt === null &&
        this.#songTime >= durationSec - 0.02 &&
        (!playing || this.#songTime >= durationSec)
      ) {
        render.endedAt = wallTime;
      }
      songSec = render.endedAt === null ? this.#songTime : durationSec + wallTime - render.endedAt;
      if (playing || render.endedAt !== null) {
        video.frame(songSec, this.#renderTitles(render, songSec));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#endRender('fail', `The render failed: ${message}`).catch(reportError);
      return;
    }
    if (songSec > render.lastSongSec) {
      render.lastSongSec = songSec;
      render.movedAt = wallTime;
    }
    const clock = clockOf(Math.max(0, Math.min(songSec, total)));
    if (video.error) {
      this.#endRender('fail', `The render failed: ${video.error.message}`).catch(reportError);
    } else if (video.done) {
      this.#endRender('save').catch(reportError);
    } else if (songSec >= total) {
      this.#renderPanel.show('busy', video.progress, 'Step 1 of 2: recording the last audio…');
    } else {
      const behind =
        video.behindSec > 2
          ? ` The encoder is ${Math.round(video.behindSec)} s behind, so step 2 takes longer.`
          : '';
      this.#showRenderWait(
        render,
        wallTime,
        `Step 1 of 2: recording ${clock} of ${clockOf(total)} · ${video.codecs}. Keep this tab visible.${behind}`,
        `The playback does not move at ${clock}`,
      );
    }
  }

  /**
   * Gives the drawing of the title card of a frame of a render (design 2.5, render; 2.8): the
   * card of the page at the same song times, in the frame of the film. `undefined` for no card.
   */
  #renderTitles(
    render: RunningRender,
    songSec: number,
  ): ((context: CanvasRenderingContext2D) => void) | undefined {
    const { titles, format, fonts } = render;
    if (!titles) {
      return undefined;
    }
    const level = titleCardLevel({
      cinematic: true,
      played: true,
      songSec,
      still: this.#scene.reducedMotion,
    });
    if (level <= 0) {
      return undefined;
    }
    const aspect = format.bars ? CINEMA_ASPECT : format.width / format.height;
    const box = letterbox(format.width, format.height, aspect);
    return (context) => {
      drawTitleCard(context, box, titles, level, fonts);
    };
  }

  /**
   * Shows the status line of a render that needs the playback to move. When the playback does
   * not move, the panel shows a warning with the time, and then the render stops with an error.
   * `problem` starts the warning and the error.
   */
  #showRenderWait(render: RunningRender, wallTime: number, status: string, problem: string): void {
    const idleSec = wallTime - render.movedAt;
    if (idleSec > RENDER_IDLE_FAIL_SEC) {
      this.#endRender(
        'fail',
        `The render failed: ${problem.charAt(0).toLowerCase()}${problem.slice(1)} for ${RENDER_IDLE_FAIL_SEC} seconds.`,
      ).catch(reportError);
    } else if (idleSec > RENDER_IDLE_WARN_SEC) {
      this.#renderPanel.show(
        'warn',
        render.video.progress,
        `${problem} (${Math.floor(idleSec)} s). The render stops with an error at ${RENDER_IDLE_FAIL_SEC} s.`,
      );
    } else {
      this.#renderPanel.show('busy', render.video.progress, status);
    }
  }

  /**
   * Ends a render: the page returns to its camera mode, speed, and canvas size. With `save`, the
   * last step starts: the encoders end their work, and the file builds. The panel shows the
   * progress of this step, a warning when the encoders give no output, and an error when it fails.
   * `stop` drops the file, and `fail` drops it and shows `message`.
   */
  async #endRender(
    outcome: 'save' | 'stop' | 'fail',
    message = 'The render stopped.',
  ): Promise<void> {
    const render = this.#render;
    if (!render) {
      return;
    }
    this.#render = null;
    window.clearInterval(render.timer);
    if (this.#playback.playing) {
      this.#playback.pause();
    }
    this.#playback.setSpeed(render.before.speed);
    this.#cameraMode = render.before.mode;
    this.#canvas.style.objectFit = '';
    this.#canvas.style.background = '';
    this.#scene.setFrameAspect(CINEMA_ASPECT);
    this.#scene.resize(
      this.#canvas.clientWidth,
      this.#canvas.clientHeight,
      window.devicePixelRatio,
    );
    this.#applySettings();
    const { video } = render;
    if (outcome !== 'save') {
      video.cancel();
      this.#renderPanel.show(outcome === 'fail' ? 'error' : 'idle', 0, message);
      return;
    }
    this.#writing = video;
    const startMs = performance.now();
    const showWriting = (): void => {
      const sec = Math.floor((performance.now() - startMs) / 1000);
      if (video.stage === 'building') {
        this.#renderPanel.show('busy', 1, `Step 2 of 2: building the MP4 file… ${sec} s`);
        return;
      }
      const frames = `${video.framesOut.toLocaleString('en-US')} of ${video.framesIn.toLocaleString('en-US')} frames`;
      if (video.quietMs > RENDER_QUIET_WARN_MS) {
        this.#renderPanel.show(
          'warn',
          video.written,
          `The encoder gave no output for ${Math.floor(video.quietMs / 1000)} s (${frames}). The render stops with an error at ${video.quietLimitMs / 1000} s.`,
        );
      } else {
        this.#renderPanel.show(
          'busy',
          video.written,
          `Step 2 of 2: writing the MP4 file, ${frames} (${Math.floor(video.written * 100)} %), ${sec} s`,
        );
      }
    };
    showWriting();
    const timer = window.setInterval(showWriting, 250);
    try {
      const file = await video.finish();
      const name = `${(this.#piece?.title.title ?? 'orchestra').replace(/[^\w.-]+/gu, '_')}.mp4`;
      this.#renderPanel.show('done', 1, `${name} is ready. The download started.`);
      this.#renderPanel.showFile(file, name);
    } catch (error) {
      if (video.cancelled) {
        this.#renderPanel.show('idle', 0, 'The render stopped.');
      } else {
        video.cancel();
        const cause = error instanceof Error ? error.message : String(error);
        this.#renderPanel.show('error', 0, `The render failed: ${cause}`);
      }
    } finally {
      window.clearInterval(timer);
      this.#writing = null;
    }
  }

  /**
   * Opens the capture editor (design 2.5, capture): the music pauses, and the editor gets a still
   * of the stage at the size of the image. The drawer closes first, and the still waits until the
   * frame of the stage glides to its free place. A render blocks the capture, because it owns the
   * size of the canvas. `opener` gets the focus when the editor closes.
   */
  async #openCapture(opener: HTMLElement): Promise<void> {
    if (this.#render || this.#renderStarting || this.#writing || this.#captureEditor?.open) {
      return;
    }
    if (this.#playback.playing) {
      this.#playback.pause();
    }
    const glide = this.#ui.drawer.open;
    this.#ui.closeDrawer();
    const [{ CaptureEditor }] = await Promise.all([
      import('../ui/capture-editor.ts'),
      new Promise((resolve) => {
        window.setTimeout(resolve, glide ? DRAWER_GLIDE_MS : 0);
      }),
    ]);
    if (!this.#captureEditor) {
      this.#captureEditor = new CaptureEditor({
        onStill: async (size) =>
          new Promise<HTMLCanvasElement>((resolve) => {
            this.#stillRequest = { size, resolve, sinceMs: performance.now() };
          }),
      });
      document.body.append(this.#captureEditor.element);
    }
    this.#capturing = true;
    this.#applySettings();
    const lines = this.#renderPanel.titles;
    this.#captureEditor.show(opener, lines, pageFonts());
  }

  /**
   * Renders the still that the capture editor waits for, before the frame of the page (design 2.5,
   * capture). The canvas takes the size of the image for one render, and the frame of Cinematic
   * mode takes its aspect, as a full-frame render does, so the shot fills the image with no bars.
   * The copy comes in the task of the render, so the canvas still holds its image. Then the canvas
   * takes the size of the page again, and the frame of the page renders over it.
   */
  #renderStill(
    shotOf: ((frameAspect: number, target: CameraPoseBuffer) => CameraPose) | null,
    cover: FrameCover,
    ring: ScreenBox | null,
    poser: FramePoser | null,
  ): void {
    const request = this.#stillRequest;
    if (!request) {
      if (this.#capturing && !this.#captureEditor?.open) {
        this.#capturing = false;
        this.#applySettings();
      }
      return;
    }
    // The scene builds the parts of the tier of the still in the frames of the page.
    if (!this.#scene.tierReady && performance.now() - request.sinceMs < STILL_WAIT_MS) {
      return;
    }
    this.#stillRequest = null;
    const { width, height } = request.size;
    const aspect = width / height;
    this.#scene.setFrameAspect(aspect);
    this.#scene.resize(width, height, 1);
    this.#scene.render(shotOf ? shotOf(aspect, this.#stillCamera) : null, cover, ring, poser);
    const still = document.createElement('canvas');
    still.width = width;
    still.height = height;
    still.getContext('2d')?.drawImage(this.#canvas, 0, 0, width, height);
    this.#scene.setFrameAspect(CINEMA_ASPECT);
    this.#scene.resize(
      this.#canvas.clientWidth,
      this.#canvas.clientHeight,
      window.devicePixelRatio,
    );
    request.resolve(still);
  }

  #toggleSeat(seatIndex: number, flag: SeatFlag): void {
    const piece = this.#piece;
    if (piece) {
      this.#setSeatFlags(toggleSeatFlag(piece.flags, seatIndex, flag));
    }
  }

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
    this.#playback.sendSeats(piece, changed);
  }

  #showMessage(text: string): void {
    this.#message = textMessage(text, performance.now() / 1000);
  }

  frameDue(nowMs: number): boolean {
    return this.#pace.due(nowMs, this.#frameRate);
  }

  /** Poses the visible players, updates the UI, and renders one frame (design 5.1, 5.6, 9.7). */
  frame(): void {
    const wallTime = performance.now() / 1000;
    const piece = this.#piece;
    let shot: CameraPose | null = null;
    let shotOf: ((frameAspect: number, target: CameraPoseBuffer) => CameraPose) | null = null;
    let poser: FramePoser | null = null;
    if (piece) {
      // After a failure, the clock of the `Player` stays at the song time of the failure (6.8).
      const audio = this.#playback.audio;
      this.#songTime = audio && piece.samples !== 'loading' ? audio.player.now() : 0;
      // The processor pauses at the song end (design 6.5).
      this.#playback.follow(piece.score.durationSec, wallTime);
      const transport = this.#playback.state.transport;
      const { plan, audibility, poses } = piece;
      const songTime = this.#songTime;
      poser = (needed) => poseAt(plan, songTime, wallTime, transport, audibility, poses, needed);
      // The key light moves to the soloed seats (design 2.4, 4.5).
      this.#scene.solo(piece.flags);
      if (this.#cameraMode === 'cinematic') {
        // The shots fill the letterbox of the aspect 21:9 in each viewport. With reduced motion,
        // each shot holds its first camera, and each cut is hard (2.5). A full-frame render gives
        // the aspect of its video, so a vertical video puts each subject in its middle.
        const view = {
          aspect: CINEMA_ASPECT,
          still: this.#scene.reducedMotion,
          room: this.#scene.cameraRoom,
          frameAspect: this.#renderFrameAspect(),
        };
        // A render with the ending films the bow (design 5.6, bow shot): after the stop at the
        // song end, the time of the camera goes on with the wall time.
        const bowShots = this.#render?.bowShots ?? null;
        const shots = bowShots ?? piece.directed ?? piece.shots;
        const ended =
          bowShots !== null &&
          !transport.playing &&
          transport.endedAtSong &&
          transport.changedAtWall !== null;
        const cameraTime = ended
          ? piece.score.durationSec + Math.max(0, wallTime - (transport.changedAtWall ?? wallTime))
          : this.#songTime;
        shotOf = (frameAspect, target) =>
          cameraAt(shots, cameraTime, transport, { ...view, frameAspect }, target);
        shot = shotOf(view.frameAspect, this.#shotCamera);
      }
    }
    if (this.#page !== 'stage') {
      // A page covers the stage, so the frame draws nothing and measures no tier (design 2.3).
      this.#updateUi(wallTime);
      if (piece) {
        this.#playback.startOnce(piece);
      }
      return;
    }
    // A render owns the size of the canvas, so the frames of a render measure no tier.
    if (!this.#render) {
      this.#followTier(wallTime);
    }
    this.#updateUi(wallTime);
    const drawer = this.#ui.drawer;
    // The roll of the note lights has one lane for each seat (design 2.8).
    const rollHeight =
      piece && this.#strips.noteLights === 'on'
        ? noteLightsHeight(piece.score.seats.length, this.#scene.height)
        : 0;
    this.#ui.showNoteLightsHeight(rollHeight);
    const sheetHeight = this.#strips.sheetHeight;
    this.#ui.showSheetHeight(sheetHeight);
    const cover = stageCover({
      phone: this.#phone.matches,
      drawerOpen: drawer.open,
      height: this.#scene.height,
      strip: rollHeight + sheetHeight,
    });
    // The sheet of a phone covers the first screen, so the stage does not need to clear it.
    const ring = this.#phone.matches && drawer.open ? null : this.#ui.firstScreen.ringBox;
    this.#backdrop.frame(this.#songTime, effectTime(performance.now(), this.#scene.reducedMotion));
    this.#renderStill(shotOf, cover, ring, poser);
    this.#scene.render(shot, cover, ring, poser);
    // The WebGL canvas keeps no copy of the frame after this task (design 2.8).
    this.#frameCopy?.give(copyFrame(this.#canvas));
    this.#director.update(this.#songTime);
    this.#followRender(wallTime);
    const scene = this.#scene;
    this.#ui.showLetterbox(scene.letterboxBar, scene.letterboxBottom, scene.letterboxSide);
    this.#showFrame();
    if (piece) {
      this.#playback.startOnce(piece);
    }
  }

  /** Writes `data-frame` on the canvas for the end-to-end tests on the built site (design 9.3). */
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

  #followTier(wallTime: number): void {
    const measuring =
      this.#quality === 'auto' &&
      this.#playback.playing &&
      document.visibilityState === 'visible' &&
      !this.#builds.running;
    if (this.#pace.followTier(wallTime, measuring)) {
      this.#applySettings();
    }
  }

  #updateUi(wallTime: number): void {
    const piece = this.#piece;
    const ui = this.#ui;
    // Only the fields of the status: a spread of the piece copied each field of the piece.
    const status: PieceStatus = piece
      ? {
          samples: piece.samples,
          playing: this.#playback.playing,
          playWhenReady: piece.playWhenReady,
          played: piece.played,
        }
      : noPieceStatus(this.#failedFile !== null, this.#playWhenShown);
    const loadSec = piece ? wallTime - piece.loadStartSec : 0;
    ui.firstScreen.update(
      !piece && this.#empty
        ? EMPTY_FIRST_SCREEN
        : firstScreenView(
            status,
            piece?.progress ?? null,
            piece !== null,
            this.#sessionPlayed,
            loadSec,
          ),
    );
    const songSec = this.#playback.shownSec;
    const ended = piece !== null && atSongEnd(status, songSec, piece.score.durationSec);
    // In Cinematic mode during play, all controls and panels hide together (design 2.3). Only
    // that rule reads the panels, so Free mode skips their query of the focus in each frame.
    const cinematic = this.#cameraMode === 'cinematic';
    const shown = uiShown({
      cinematic,
      playing: status.playing,
      idleSec: wallTime - this.#activeAt,
      // Over a page, the bar always shows, because it is the only control of the music there.
      focused: ui.bar.focused || this.#page !== 'stage',
      hovered: ui.bar.hovered,
      drawerOpen: ui.drawer.open,
      panelFocused: cinematic && ui.panelFocused,
      panelHovered: cinematic && ui.panelHovered,
      held: this.#message !== null || ModalDialog.anyOpen,
    });
    ui.showPanels(shown.panels);
    this.#studio.hidden =
      !piece ||
      this.#page !== 'stage' ||
      !(
        shown.bar ||
        !status.playing ||
        this.#studio.matches(':hover') ||
        this.#director.open ||
        this.#backdrop.panel.open ||
        this.#orchestraPanel.open ||
        this.#renderPanel.open ||
        this.#render
      );
    const stageFree =
      !cinematic &&
      piece !== null &&
      shown.bar &&
      this.#message === null &&
      !(this.#phone.matches && ui.drawer.open);
    // "Reset view" shows with the bar in Free mode while the view is not the default view (2.5).
    const resetShown = stageFree && this.#scene.viewMoved;
    ui.showResetView(resetShown);
    // The hint shows with the bar during the first piece in Free mode, until the first drag.
    ui.showDragHint(stageFree && !resetShown && !this.#dragged && !ended && piece.played);
    ui.titleCard.show(
      titleCardLevel({
        cinematic,
        played: this.#playback.state.transport.changedAtWall !== null,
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
      muted: this.#playback.muted || this.#playback.volume === 0,
      volume: this.#playback.volume,
      cinematicCamera: this.#cameraMode === 'cinematic',
      fullScreen: document.fullscreenElement !== null,
      drawerOpen: ui.drawer.open,
      shown: shown.bar,
    });
    // The counter of the settings changes two times each second, so that it stays readable.
    if (ui.drawer.open && this.#pace.counterDue(wallTime)) {
      ui.settings.showFrameRate(this.#pace.frameRate);
    }
    if (piece) {
      const durationSec = piece.score.durationSec;
      this.#media.follow(
        { playing: status.playing, songSec, durationSec, rate: this.#playback.speed },
        wallTime,
      );
      const started = status.playing || songSec > 0;
      ui.demoList.showLevels(meterLevels(piece.meter, songSec, this.#meterLevels), started);
      this.#strips.draw({ piece, names: this.#seatNames, songSec, lit: started });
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

  #clickPlay(): void {
    const piece = this.#piece;
    if (!piece) {
      if (this.#empty) {
        this.#ui.filePicker.open();
      } else if (this.#failedFile !== null) {
        this.#selectDemo(this.#failedFile);
      } else {
        this.#playWhenShown = !this.#playWhenShown;
      }
      return;
    }
    const action = playAction({ ...piece, playing: this.#playback.playing });
    switch (action) {
      case 'play':
        this.#playback.play(piece);
        break;
      case 'pause':
        this.#playback.pause();
        break;
      case 'wait':
        piece.playWhenReady = true;
        this.#playback.resume();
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
   * The camera changes at play so that a piece waiting for samples keeps the first screen in Free
   * mode until then (design 2.2, 2.8).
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
    const action = playAction({ ...piece, playing: this.#playback.playing });
    if (action === 'play' || action === 'wait' || action === 'retry') {
      this.#clickPlay();
    }
  }

  setFilmAtPlay(film: boolean): void {
    this.#filmAtPlay = film;
  }

  /** Gives the agent tools the facade of the app (design 12.6). */
  agentControls(): AgentControls {
    const editing = (): boolean => this.#library.editing;
    return {
      tools: agentTools(),
      firstScreen: this.#ui.firstScreen.element,
      state: () => this.#agentState(),
      seats: () => {
        const piece = this.#piece;
        if (!piece) {
          return null;
        }
        return {
          rows: pieceSeatRows(piece, this.#noPig),
          flags: piece.flags,
          audible: piece.audible,
        };
      },
      get editing() {
        return editing();
      },
      resumeAudio: () => {
        this.#playback.resume();
        return this.#playback.contextState;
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
          this.#playback.setSpeed(change.speed);
          this.#ui.bar.showSpeed(change.speed);
        }
        if (change.volume !== undefined) {
          this.#playback.setVolume(change.volume);
        }
        if (change.muted !== undefined && change.muted !== this.#playback.muted) {
          this.#playback.toggleMute();
        }
        if (change.positionSec !== undefined) {
          this.#playback.seek(change.positionSec);
        }
        const going = this.#playback.playing || piece.playWhenReady;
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
          this.#strips.setNoteLights(strip === 'note-lights' ? 'on' : 'off');
          this.#strips.setSheet(strip === 'sheet' ? 'on' : 'off');
        }
      },
      setSeatFlags: (flags) => {
        this.#setSeatFlags(flags);
      },
    };
  }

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
      playing: this.#playback.playing,
      songSec: this.#playback.shownSec,
      speed: this.#playback.speed,
      volume: this.#playback.volume,
      muted: this.#playback.muted,
      camera: this.#cameraMode,
      noteLights: this.#strips.noteLights === 'on',
      sheet: this.#strips.sheet === 'on',
    };
  }

  #retry(failed: Piece): void {
    this.#message = null;
    this.#playback.retry(failed);
  }
}

function toggleFullScreen(): void {
  const change = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  change.catch(reportError);
}
