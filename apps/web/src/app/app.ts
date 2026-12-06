import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import type { ScenePoseBuffer } from '@pawchestra/core/pose/pose-at.ts';
import type { FramePoser, PreparedLayout, StageScene } from '@pawchestra/render/stage-scene.ts';
import { DEFAULT_SCENE } from '@pawchestra/render/venue.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import { stageMix } from '@pawchestra/core/score/stage-mix.ts';
import { cameraAt, createCameraPose } from '@pawchestra/core/shots/camera-at.ts';
import type { CameraPose } from '@pawchestra/core/shots/types.ts';
import { CINEMA_ASPECT } from '@pawchestra/core/shots/view.ts';
import type { Score, SectionSize } from '@pawchestra/core/score/types.ts';
import { focusKindOf, keepKeysAfterClick } from '../ui/dom.ts';
import type { LibraryPiece } from '../library/host.ts';
import { ModalDialog } from '../ui/modal-dialog.ts';
import { copyFrame } from '../ui/postcard.ts';
import { Ui } from '../ui/ui.ts';
import { ACCOUNTS } from './accounts.ts';
import { agentTools } from './agent-controls.ts';
import type { AgentControls, OpenFailure, StageState } from './agent-controls.ts';
import { DEFAULT_VOLUME, uiShown } from './bar-rules.ts';
import { nextMode } from './camera-mode.ts';
import type { CameraEvent, CameraMode } from './camera-mode.ts';
import { DEMOS, PERF_60 } from '@pawchestra/core/contract/demos.ts';
import { isDemoId } from './demos.ts';
import { endCardView, nextDemo } from './end-card.ts';
import type { StageFile } from '@pawchestra/core/contract/demos.ts';
import { FILE_ERROR_TEXTS, readScoreFile } from './file-rules.ts';
import { fileTitle } from '@pawchestra/core/contract/file-title.ts';
import { keyAction, keySeekPoint, keyVolume } from './keys.ts';
import { METER_BARS, meterLevels, meterTrack, seatLevels, seatSpans } from './meter.ts';
import { failureMessage, followMessage, textMessage } from './messages.ts';
import type { Message } from './messages.ts';
import type { TitleLines } from '@pawchestra/core/contract/file-title.ts';
import { mixOfQuery } from './mix-query.ts';
import { pageTitle } from '@pawchestra/core/contract/page-title.ts';
import {
  fetchStageFile,
  pieceSeatRows,
  preparePiece,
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
import { pieceLink, sharedLine } from './piece-link.ts';
import {
  atSongEnd,
  firstScreenView,
  noPieceStatus,
  playAction,
  playLabel,
} from './play-control.ts';
import type { PieceStatus } from './play-control.ts';
import { pickPlayer } from './pick.ts';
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
        onFirstPlay: () => {
          // The large button follows the rules of the play button of the bar (design 2.2).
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
    // The renderer made its listener first, so it makes its own state again before the steps.
    canvas.addEventListener('webglcontextrestored', () => {
      this.#builds.restore();
    });
    this.#applySettings();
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
      auto,
    });
    this.#scene.setTier(this.#pace.renderTier(this.#quality));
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

  /** Selects the venue and rebuilds only the 3D scene, so the music stays intact (design 2.8, 4.5). */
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
          () => ticket === this.#rebuilds && piece === this.#piece,
        );
        if (prepared) {
          this.#scene.show(prepared);
          this.#canvas.dataset['scene'] = venue;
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
      planFileSteps(piece.bytes, size, piece.title.title),
      () => {
        return live() && piece === this.#piece;
      },
      venue,
    );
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
    this.#canvas.dataset['scene'] = venue;
    // The player counts of the seat rows change with the section size (design 2.8).
    this.#showSeats(piece);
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
    const row = pieceSeatRows(piece)[seatIndex];
    if (row) {
      this.#ui.showPickLabel(`${row.name}, ${row.animals}`, point);
    }
  }

  /** Changes the camera mode (design 2.3, 2.5). A change back to Free does not reopen the drawer. */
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
      planFileSteps(bytes, sectionSize, file),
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
      given && source.scoreSize === size
        ? planScoreSteps(given)
        : planFileSteps(bytes, size, source.name),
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
    const next = demo === null ? null : DEMOS[nextDemo(demo)].title;
    this.#ui.endCard.setPiece(piece.title.title, piece.title.composer, next);
    this.#showListRow(piece);
    this.#ui.credits.show(demo);
    this.#showSeats(piece);
    // The button "Auto" of the section size names the size of the new piece (design 2.8).
    this.#applySettings();
    this.#playback.load(piece);
    // The screenshot script (tools/measure/src/screenshots.ts) waits for this attribute. A file of the user
    // has the value `file`.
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
    this.#media.showPiece(lines);
    this.#stageTitle = page;
    if (this.#page === 'stage') {
      document.title = page;
    }
  }

  #showSeats(piece: Piece): void {
    const rows = pieceSeatRows(piece);
    this.#seatNames = rows.map((row) => row.name);
    this.#ui.seatList.show(rows);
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
        // each shot holds its first camera, and each cut is hard (2.5).
        const view = {
          aspect: CINEMA_ASPECT,
          still: this.#scene.reducedMotion,
          room: this.#scene.cameraRoom,
        };
        shot = cameraAt(piece.shots, this.#songTime, transport, view, this.#shotCamera);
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
    this.#followTier(wallTime);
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
    this.#scene.render(shot, cover, ring, poser);
    // The WebGL canvas keeps no copy of the frame after this task (design 2.8).
    this.#frameCopy?.give(copyFrame(this.#canvas));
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
      firstScreenView(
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
      if (this.#failedFile !== null) {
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
          rows: pieceSeatRows(piece),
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
