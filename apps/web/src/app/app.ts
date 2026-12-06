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

/**
 * The longest wait of a change of the venue for a frame of the stage, in milliseconds (design
 * 2.8). Without a frame, the stage fades in place of the postcard.
 */
const FRAME_COPY_WAIT_MS = 100;

/**
 * The load flow of the page and its frame (design 2.2, 2.4, 6.5): it shows a piece on the stage,
 * plays it with the poses in sync, and connects the UI to the parts of the page. `Playback` holds
 * the audio and the transport, `Strips` the note lights and the sheet music, `LibraryBridge` the
 * library panel, `SceneBuilds` the builds of the 3D scene, and `FramePace` the frame rate.
 */
export class App {
  /** The canvas of the stage. */
  readonly #canvas: HTMLCanvasElement;
  /** The 3D scene on the canvas. */
  readonly #scene: StageScene;
  /** The UI over the canvas. */
  readonly #ui: Ui;
  /** The piece on the stage, or `null` before the first piece. */
  #piece: Piece | null = null;
  /** The audio and the transport of the page. */
  readonly #playback: Playback;
  /**
   * The song time of `Player.now()` in the last frame. `frame()` reads it here, because the
   * freeze plugin of `tools/rig/src/close-views/site.ts` changes that line of this file.
   */
  #songTime = 0;
  /** The levels of the meter of the demo list in the last frame (design 2.8). */
  readonly #meterLevels = new Float32Array(METER_BARS);
  /** The levels of the rings of the seat list in the last frame, one for each seat (design 2.8). */
  #seatLevels = new Float32Array(0);
  /** The number of the last selection. A later selection replaces an earlier one. */
  #request = 0;
  /** The number of the last change of the section size. A later change replaces its build. */
  #rebuilds = 0;
  /** The builds of the 3D scene, one after the other (design 7.2). */
  readonly #builds: SceneBuilds;
  /**
   * The wait of a change of the venue for a copy of the next frame of the stage, or `null` with
   * no wait (design 2.8). The frame gives the copy right after its render.
   */
  #frameCopy: {
    /** The copy, or `null` when no frame comes in time. */
    readonly copy: Promise<HTMLCanvasElement | null>;
    /** Resolves the wait one time, and ends it. */
    readonly give: (frame: HTMLCanvasElement | null) => void;
  } | null = null;
  /** The demo whose file did not load, for "Try again", or `null` (design 2.2, 2.8). */
  #failedFile: StageFile | null = null;
  /**
   * True after a click on play before the first piece shows: the piece then starts when its
   * samples are ready (design 2.2).
   */
  #playWhenShown = false;
  /** True after the first play of the session (design 2.8, the first screen). */
  #sessionPlayed = false;
  /** The value of the setting "Scene" (design 2.8, 4.5). */
  #venue: SceneId = DEFAULT_SCENE;
  /** The value of the setting "Section size" (design 2.8, 3.8). */
  #sectionSize: SectionSize = 'auto';
  /** The value of the setting "Quality" (design 2.6). */
  #quality: QualitySetting = 'auto';
  /** The value of the setting "Frame rate" (design 2.6). */
  #frameRate: FrameRateSetting = 'auto';
  /** The value of the setting "Wireframe" (design 2.8). */
  #wireframe: WireframeSetting = 'off';
  /** The name of each seat of the current piece, for the lanes of the note lights (2.8). */
  #seatNames: readonly string[] = [];
  /** The note lights and the sheet music (design 2.8, 11.6). */
  readonly #strips: Strips;
  /** The connection to the chunk `library` (design 10.10). */
  readonly #library: LibraryBridge;
  /** The cap of the frame rate, its counter, and the automatic tier (design 2.6). */
  readonly #pace: FramePace;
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
   * The state of the countdown of the end card (design 2.8): `idle` before the song end,
   * `running` at the end, `stopped` after a tap or a key, and `done` after it started the next
   * demo.
   */
  #countdown: 'idle' | 'running' | 'stopped' | 'done' = 'idle';
  /** True after the first drag or pinch of the view in the session: the drag hint goes (2.8). */
  #dragged = false;
  /** The page of the top nav that covers the stage, or `stage` (design 2.3). */
  #page: AppPage = 'stage';
  /** The title of the document for the stage: the title of its piece (design 7.4). */
  #stageTitle = document.title;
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
    this.#builds = new SceneBuilds(scene);
    this.#playback = new Playback(
      {
        current: () => this.#piece,
        songTime: () => this.#songTime,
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
      current: () => this.#piece,
      selection: () => this.#request,
      sectionSize: () => this.#sectionSize,
      seatNames: () => this.#seatNames,
      playing: () => this.#playback.playing,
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

  /**
   * Shows the settings, and gives the renderer the tier of the quality setting and the wireframe
   * setting (design 2.6, 2.8).
   */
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
   * Loads the chunk `library` with no message after a failure (design 2.3, 10.10), so that the top
   * nav shows "Sign in" or the account button: `LibraryBridge.preload()`.
   */
  preloadLibrary(): void {
    this.#library.preload();
  }

  /**
   * Shows the page "Create" for the hash `#library`, and also shows the message of a failed
   * sign-in for `#sign-in-error` (design 10.2, 10.7): `LibraryBridge.showHashPanel()`.
   *
   * @param hash The hash of the address.
   * @returns True for one of the two hashes.
   */
  showHashPanel(hash: string): boolean {
    return this.#library.showHashPanel(hash);
  }

  /**
   * Selects the venue around the stage (design 2.8, 4.5). Before the first piece shows, it stores
   * the venue for the initial build. With a shown piece, it rebuilds only the 3D scene while the
   * music, the song time, and the mute and solo flags stay intact.
   *
   * @param venue The new venue.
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

  /**
   * Waits for a copy of the next frame of the stage, for the front of the postcard (design 2.8).
   * Two waits at the same time get the same copy. A frame that does not come in
   * {@link FRAME_COPY_WAIT_MS}, for example during a build or on a page, gives `null`.
   *
   * @returns A promise that resolves with the copy, or with `null`.
   */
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
    // A page of the top nav has its own address (design 2.3).
    const link = this.#page === 'stage' ? this.#link() : null;
    const { pathname, search, hash } = window.location;
    if (link !== null && `${pathname}${search}${hash}` !== link) {
      history.replaceState(history.state, '', link);
    }
  }

  /**
   * Gives the address of the current piece (design 2.2, 10.3), from `pieceLink()`.
   *
   * @returns The path, the query, and the hash, or `null` before the first piece.
   */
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

  /** The page of the top nav that covers the stage, or `stage` (design 2.3). */
  get page(): AppPage {
    return this.#page;
  }

  /**
   * Shows a page of the top nav over the stage, or the stage (design 2.3). The first show of a
   * page loads the chunk `library`, and a show of "Discover" loads its list. The title of the
   * document follows the page. A move from a control of the app adds an entry to the history. A
   * move in the history adds none, and it keeps the address.
   *
   * @param page The page.
   * @param push True for a move from a control of the app.
   */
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

  /**
   * Shows the page of the address after a move in the history (design 2.3).
   *
   * @param path The path of the address, `location.pathname`.
   * @returns True if the move needs nothing more: the path names a page, or the address names the
   *   piece on the stage. False if the caller opens the piece of the address.
   */
  followPath(path: string): boolean {
    const page = pageOfPath(path, import.meta.env.BASE_URL, ACCOUNTS);
    this.showPage(page, false);
    if (page !== 'stage') {
      return true;
    }
    const { pathname, search, hash } = window.location;
    return this.#link() === `${pathname}${search}${hash}`;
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
   * Selects a demo for the user: a row of the demo list, or "Try again" after its file did not
   * load. The piece starts when its samples are ready (design 2.2). The URL hash names the demo
   * only after its file loads, so that a reload does not open a demo that did not show.
   *
   * @param file The demo, or `perf-60.mid`.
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

  /**
   * Selects the last file of the user again: a click on its row in the demo list (design 2.8). A
   * click on the row of the file that shows only plays it, as a click on the current demo does.
   */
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
   * Opens the link `/m/<id>` of a piece of a library (design 10.3): `LibraryBridge.openLink()`.
   *
   * @param id The id of the path.
   */
  async openLink(id: string): Promise<void> {
    await this.#library.openLink(id);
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

  /**
   * Rebuilds the venue of a new piece when the setting "Scene" changed during its build (design
   * 4.5).
   *
   * @param built The venue of the completed build.
   */
  #followScene(built: SceneId): void {
    if (built === this.#venue) {
      return;
    }
    const target = this.#venue;
    this.#venue = built;
    this.setScene(target);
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
   * @param venue The venue built into `prepared`.
   */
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
    this.#library.showCurrent(piece.libraryId);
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
    this.#stageTitle = page;
    if (this.#page === 'stage') {
      document.title = page;
    }
  }

  /**
   * Shows the seat rows of a piece, with the players of its scene (design 2.8).
   *
   * @param piece The piece.
   */
  #showSeats(piece: Piece): void {
    const rows = pieceSeatRows(piece);
    this.#seatNames = rows.map((row) => row.name);
    this.#ui.seatList.show(rows);
  }

  /**
   * Toggles the mute or the solo button of a seat (design 6.6). The seats that change get the new
   * value in the `Player` and in the poses. While the samples load, the `Player` gets the silent
   * seats when they are ready (`Playback.load()`).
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
    this.#playback.sendSeats(piece, changed);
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
    return this.#pace.due(nowMs, this.#frameRate);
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
      this.#playback.playing &&
      document.visibilityState === 'visible' &&
      !this.#builds.running;
    if (this.#pace.followTier(wallTime, measuring)) {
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
    const action = playAction({ ...piece, playing: this.#playback.playing });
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
        return {
          rows: pieceSeatRows(piece),
          flags: piece.flags,
          audible: piece.audible,
        };
      },
      editing: () => this.#library.editing,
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

  /**
   * Starts the audio again after a failure: the play buttons and "Try again" of the message
   * (design 2.8). The message of the failure closes.
   *
   * @param failed The piece whose audio failed.
   */
  #retry(failed: Piece): void {
    this.#message = null;
    this.#playback.retry(failed);
  }
}

/** Enters or leaves the full screen of the page. */
function toggleFullScreen(): void {
  const change = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  change.catch(reportError);
}
