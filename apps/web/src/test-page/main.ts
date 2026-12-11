import { DEFAULT_SCENE } from '@pawchestra/render/venue.ts';
import './style.css';

import { startPlayer } from '../app/audio-session.ts';
import { DEFAULT_VOLUME, volumeGain } from '../app/bar-rules.ts';
import { loadBodies } from '../app/body-loads.ts';
import { runSliced } from '@pawchestra/render/slices.ts';
import {
  STOPPED,
  changeAudibility,
  seekPlayState,
  setPlaying,
  startPlay,
} from '../app/transport.ts';
import type { PlayState } from '../app/transport.ts';
import { probeWebgl2 } from '../app/webgl.ts';
import type { Player } from '@pawchestra/audio/player.ts';
import { boundsOf, pageElement } from '../gallery/items.ts';
import { keyName } from '../gallery/notes.ts';
import type { TestNote } from '../gallery/notes.ts';
import { CONDUCTOR } from '@pawchestra/core/models/cast.ts';
import { SMALLEST_STAGE, layoutSceneSteps } from '@pawchestra/core/models/layout-scene.ts';
import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import { SPECIES } from '@pawchestra/core/models/species.ts';
import { POSE_SEED, headOf, preparePosesSteps } from '@pawchestra/core/pose/plan.ts';
import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import type { ScenePoseBuffer } from '@pawchestra/core/pose/pose-at.ts';
import type { ScenePose, SeatAudibility, Transport } from '@pawchestra/core/pose/types.ts';
import { watchPixelRatio } from '@pawchestra/render/pixel-ratio.ts';
import { startTierOf } from '@pawchestra/render/quality.ts';
import { StageScene } from '@pawchestra/render/stage-scene.ts';
import type { PreparedLayout } from '@pawchestra/render/stage-scene.ts';
import { buildScoreSteps } from '@pawchestra/core/score/score.ts';
import { stageMix } from '@pawchestra/core/score/stage-mix.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import type { Score } from '@pawchestra/core/score/types.ts';
import { BAR_COVER } from '@pawchestra/core/shots/frame.ts';
import type { FrameCover } from '@pawchestra/core/shots/frame.ts';
import type { CameraPose } from '@pawchestra/core/shots/types.ts';
import { focusKindOf, keepKeysAfterClick } from '../ui/dom.ts';
import { SilentClock } from './clock.ts';
import type { SongClock } from './clock.ts';
import { conductorPhrase } from './conductor-phrase.ts';
import { testKeyAction } from './keys.ts';
import type { TestKeyAction } from './keys.ts';
import { partsFile, phraseFile, phraseOf } from './phrases.ts';
import { roleOfHash, rolesBySpecies, testRoles } from './roles.ts';
import type { ConductorRole, PlayerRole, TestRole } from './roles.ts';
import { soloLayoutSteps } from './solo-layout.ts';
import { viewCamera } from './views.ts';
import type { ViewName, ViewSubject } from './views.ts';

/**
 * In song seconds. The processor pauses at the song length (design 6.5), so the seek comes first.
 */
const LOOP_EARLY_SEC = 0.03;

/**
 * The frame of the app stands above its bar (design 2.8). The test page has no bar, so the frame
 * moves down by half the bar to the middle of the page.
 */
const PAGE_COVER: FrameCover = { right: 0, lift: -BAR_COVER / 2, strip: 0 };

/**
 * The space above the head bone for the near limit of Free mode (`playersTop()` of
 * `packages/render/src/stage-scene.ts`), in meters.
 */
const HEAD_ROOM = 0.5;

const DEFAULT_ROLE = 'rabbit-violin';

const REST_FLAG = 'rest';

const SPEEDS: ReadonlySet<number> = new Set([0.25, 0.5, 1]);

interface Piece {
  readonly role: TestRole;
  readonly score: Score;
  readonly layout: SceneLayout;
  readonly plan: PosePlan;
  readonly poses: ScenePoseBuffer;
  readonly prepared: PreparedLayout;
  /**
   * All poses of the plan, or only the conductor when the stage hides the players of the phrase.
   */
  readonly shown: ScenePose;
  /**
   * Flags for `poseAt()` when the stage shows only the conductor, or `null` when it shows all
   * poses.
   */
  readonly hidden: Uint8Array | null;
  readonly subject: ViewSubject;
}

interface Audio {
  readonly player: Player;
  ready: Piece | null;
  /** True for a `LoadReplacedError` (design 6.8). */
  readonly replaced: (error: Error) => boolean;
}

const element = <T extends Element>(selector: string, type: abstract new () => T): T =>
  pageElement('test', selector, type);

function* scoreSteps(file: Uint8Array, role: TestRole): Steps<Score> {
  const result = yield* buildScoreSteps(file, 'one-per-part');
  if (!result.ok) {
    throw new Error(`The test phrase of ${role.id} is not valid: ${result.error}.`);
  }
  return result.score;
}

function* playerPieceSteps(role: PlayerRole, stage: StageScene): Steps<Piece> {
  const score = yield* scoreSteps(phraseFile(role.instrument), role);
  const models = new ModelCache();
  const layout = yield* soloLayoutSteps(score, role, models);
  const plan = yield* preparePosesSteps(score, layout, POSE_SEED, models);
  const poses = createScenePose(plan);
  // The first call of the pose code is slower, so it runs in a step before the first frame.
  poseAt(plan, 0, 0, STOPPED.transport, [], poses);
  yield;
  const prepared = yield* stage.prepareSteps(layout, models, DEFAULT_SCENE, score);

  const [place] = layout.players;
  if (!place) {
    throw new Error(`The layout of ${role.id} has no player.`);
  }
  const { species, instrument, kettles, support } = place.cast;
  const model = models.get(species, instrument, kettles, support);
  const head = headOf(model, place)[1];
  const subject = {
    top: boundsOf([model.mesh]).max[1],
    turn: 0,
    stageSide: layout.stageSide,
    playersTop: head + HEAD_ROOM,
  };
  return { role, score, layout, plan, poses, prepared, shown: poses, hidden: null, subject };
}

function podiumAtCenter(layout: SceneLayout): SceneLayout {
  const [px, , pz] = layout.podium;
  const move = <T extends { readonly position: Vec3 }>(place: T): T => {
    const [x, y, z] = place.position;
    return { ...place, position: [x - px, y, z - pz] };
  };
  return {
    ...layout,
    podium: [0, layout.podium[1], 0],
    conductor: layout.conductor ? move(layout.conductor) : null,
    players: layout.players.map(move),
    stands: layout.stands.map(move),
  };
}

/**
 * Builds the piece of the conductor on the smallest stage, with the podium at the stage center
 * (design 7.1). The sound plays all parts, and the cues turn to the places of the hidden players.
 */
function* conductorPieceSteps(role: ConductorRole, stage: StageScene): Steps<Piece> {
  const score = yield* scoreSteps(partsFile(conductorPhrase()), role);
  const models = new ModelCache();
  const layout = podiumAtCenter(yield* layoutSceneSteps(score, models));
  const { conductor } = layout;
  if (!conductor) {
    throw new Error(`The layout of ${role.id} has no conductor.`);
  }
  const plan = yield* preparePosesSteps(score, layout, POSE_SEED, models);
  const poses = createScenePose(plan);
  poseAt(plan, 0, 0, STOPPED.transport, [], poses);
  yield;
  const alone = { ...layout, stageSide: SMALLEST_STAGE, players: [], stands: [], risers: [] };
  const prepared = yield* stage.prepareSteps(alone, models, DEFAULT_SCENE, score);

  const model = models.get(CONDUCTOR.species, CONDUCTOR.instrument);
  const subject = {
    top: conductor.position[1] + boundsOf([model.mesh]).max[1],
    turn: Math.PI,
    stageSide: alone.stageSide,
    // The stage takes the top of its players for the near limit, and it shows no player.
    playersTop: 0,
  };
  const hidden = new Uint8Array(plan.players.length + 1);
  const shown = { players: [], conductor: poses.conductor };
  return { role, score, layout, plan, poses, prepared, shown, hidden, subject };
}

function pieceSteps(role: TestRole, stage: StageScene): Steps<Piece> {
  return role.group === 'conductor'
    ? conductorPieceSteps(role, stage)
    : playerPieceSteps(role, stage);
}

function posePiece(
  piece: Piece,
  songTime: number,
  wallTime: number,
  transport: Transport,
  audibility: readonly (SeatAudibility | undefined)[],
  needed: Uint8Array,
): ScenePose {
  const { plan, poses, hidden } = piece;
  if (!hidden) {
    return poseAt(plan, songTime, wallTime, transport, audibility, poses, needed);
  }
  hidden[plan.players.length] = needed[0] ?? 1;
  poseAt(plan, songTime, wallTime, transport, audibility, poses, hidden);
  return piece.shown;
}

function settledAudibility(score: Score, rest: boolean): (SeatAudibility | undefined)[] {
  return rest
    ? score.seats.map(() => changeAudibility(undefined, false, Number.NEGATIVE_INFINITY))
    : [];
}

function notesText(role: TestRole): string {
  const text = (note: TestNote): string =>
    `${note.start.toFixed(3)} ${note.length.toFixed(3)} ${keyName(note.key)}`;
  if (role.group !== 'conductor') {
    return phraseOf(role.instrument).map(text).join('\n');
  }
  return conductorPhrase()
    .flatMap((part) => part.notes.map((note) => `${part.instrument} ${text(note)}`))
    .join('\n');
}

/**
 * The test page (design 7.1): one animal plays the test phrase of its role in a loop, on the
 * stage of the app, with its sound after the first click.
 */
class TestPage {
  readonly #stage: StageScene;
  readonly #roles = testRoles();
  readonly #list = element('#role-list', HTMLDivElement);
  readonly #roleName = element('#role-name', HTMLParagraphElement);
  readonly #roleButtons = new Map<string, HTMLButtonElement>();
  readonly #play = element('#play', HTMLButtonElement);
  readonly #playLabel = element('#play .label', HTMLSpanElement);
  readonly #sound = element('#sound', HTMLButtonElement);
  readonly #soundLabel = element('#sound .label', HTMLSpanElement);
  readonly #time = element('#time', HTMLInputElement);
  readonly #timeValue = element('#time-value', HTMLOutputElement);
  readonly #link = element('#link', HTMLAnchorElement);
  readonly #notes = element('#notes', HTMLPreElement);
  readonly #status = element('#status', HTMLParagraphElement);
  readonly #panelToggle = element('#panel-toggle', HTMLButtonElement);
  readonly #mode = element('#mode', HTMLButtonElement);
  readonly #speeds = [...document.querySelectorAll<HTMLButtonElement>('[data-speed]')];
  readonly #views = [...document.querySelectorAll<HTMLButtonElement>('[data-view]')];
  #piece: Piece | null = null;
  #picked: TestRole | null = null;
  #lastBuild: Promise<unknown> = Promise.resolve();
  #state: PlayState = STOPPED;
  #paused = false;
  #silent = new SilentClock();
  #audio: Audio | null = null;
  #audioStarting = false;
  #muted = false;
  #rest = false;
  #audibility: (SeatAudibility | undefined)[] = [];
  #speed = 1;
  /** False from a loop seek until the song time is in the first half of the phrase again. */
  #loopArmed = true;
  #dragging = false;
  #view: CameraPose | null = null;

  constructor(stage: StageScene) {
    this.#stage = stage;
    this.#fillList();
    window.addEventListener('hashchange', () => {
      this.#pickHash(location.hash);
    });
    element('#role-prev', HTMLButtonElement).addEventListener('click', () => {
      this.#stepRole(-1);
    });
    element('#role-next', HTMLButtonElement).addEventListener('click', () => {
      this.#stepRole(1);
    });
    this.#mode.addEventListener('click', () => {
      this.#setRest(!this.#rest);
    });
    this.#play.addEventListener('click', () => {
      this.#togglePause();
    });
    this.#sound.addEventListener('click', () => {
      this.#clickSound();
    });
    this.#time.addEventListener('input', () => {
      this.#dragging = true;
      this.#seek(Number(this.#time.value));
    });
    this.#time.addEventListener('change', () => {
      this.#dragging = false;
    });
    for (const button of this.#speeds) {
      button.addEventListener('click', () => {
        this.#setSpeed(Number(button.dataset['speed']));
      });
    }
    for (const button of this.#views) {
      button.addEventListener('click', () => {
        this.#showView(button.dataset['view'] ?? 'front');
      });
    }
    // A turn or a zoom of the orbit controls leaves the camera of the preset.
    const canvas = element('#stage', HTMLCanvasElement);
    for (const type of ['pointerdown', 'wheel'] as const) {
      canvas.addEventListener(type, () => {
        this.#markView(null);
      });
    }
    keepKeysAfterClick(document);
    document.addEventListener('keydown', (event) => {
      this.#pressKey(event);
    });
    this.#pickHash(location.hash);
  }

  #pressKey(event: KeyboardEvent): void {
    const press = {
      key: event.key,
      repeat: event.repeat,
      modified: event.ctrlKey || event.altKey || event.metaKey,
      shift: event.shiftKey,
    };
    const action = testKeyAction(press, focusKindOf(document.activeElement));
    if (!action) {
      return;
    }
    event.preventDefault();
    this.#doKeyAction(action);
  }

  #doKeyAction(action: TestKeyAction): void {
    switch (action.kind) {
      case 'pause':
        this.#togglePause();
        break;
      case 'mode':
        this.#setRest(!this.#rest);
        break;
      case 'sound':
        this.#clickSound();
        break;
      case 'panel':
        this.#panelToggle.click();
        break;
      case 'speed':
        this.#setSpeed(action.speed);
        break;
      case 'view':
        this.#showView(action.view);
        break;
      case 'step':
        this.#stepTime(action.sec);
        break;
      case 'role':
        this.#stepRole(action.step);
        break;
    }
  }

  #fillList(): void {
    for (const { title, roles } of rolesBySpecies(this.#roles)) {
      const group = document.createElement('details');
      group.className = 'species';
      group.open = true;
      const summary = document.createElement('summary');
      summary.textContent = title;
      const items = document.createElement('ul');
      for (const role of roles) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = role.part;
        button.title = role.label;
        button.addEventListener('click', () => {
          this.#pickId(role.id);
        });
        this.#roleButtons.set(role.id, button);
        const item = document.createElement('li');
        item.append(button);
        items.append(item);
      }
      group.append(summary, items);
      this.#list.append(group);
    }
  }

  #markPicked(role: TestRole): void {
    for (const [id, button] of this.#roleButtons) {
      if (id === role.id) {
        button.setAttribute('aria-current', 'true');
        button.scrollIntoView({ block: 'nearest' });
      } else {
        button.removeAttribute('aria-current');
      }
    }
    this.#roleName.textContent = role.label;
  }

  #pickHash(hash: string): void {
    const [id = '', ...flags] = hash.replace(/^#/u, '').split('&');
    this.#setRest(flags.includes(REST_FLAG));
    this.#pickId(id);
  }

  #hashOf(role: TestRole): string {
    return `#${role.id}${this.#rest ? `&${REST_FLAG}` : ''}`;
  }

  #showLink(role: TestRole): void {
    const hash = this.#hashOf(role);
    history.replaceState(null, '', hash);
    this.#link.href = hash;
    this.#link.textContent = `Link to this role: ${location.pathname}${hash}`;
  }

  /**
   * Each seat becomes silent or sounds again (design 5.5). The conductor has no seat, so its pose
   * pauses or plays (design 5.2).
   */
  #setRest(rest: boolean): void {
    this.#mode.setAttribute('aria-checked', String(rest));
    if (rest === this.#rest) {
      return;
    }

    this.#rest = rest;
    this.#applyVolume();
    if (this.#picked) {
      this.#showLink(this.#picked);
    }
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    const wallTime = performance.now() / 1000;
    const songTime = Math.max(0, this.#clock().now());
    this.#audibility = piece.score.seats.map((_, i) =>
      changeAudibility(this.#audibility[i], !rest, wallTime),
    );
    if (piece.role.group === 'conductor') {
      const state = setPlaying(this.#state, !rest, wallTime, songTime);
      // A play from rest mode starts in the phrase, so it has no count-in.
      this.#state = rest ? state : seekPlayState(state, songTime);
    }
  }

  #applyVolume(): void {
    this.#audio?.player.setVolume(volumeGain(DEFAULT_VOLUME, this.#muted || this.#rest));
  }

  #pickId(id: string): void {
    const role =
      roleOfHash(this.#roles, id) ?? roleOfHash(this.#roles, DEFAULT_ROLE) ?? this.#roles[0];
    if (!role || role === this.#picked) {
      return;
    }

    this.#picked = role;
    this.#markPicked(role);
    this.#showLink(role);
    this.#notes.textContent = notesText(role);
    this.#showStatus(`Building ${role.label}.`);
    const build = this.#lastBuild.then(async () => this.#build(role));
    this.#lastBuild = build.catch(() => undefined);
    build.catch((error: Error) => {
      console.error(error);
      this.#showStatus(`The role did not build: ${error.message}`);
    });
  }

  #stepRole(step: number): void {
    const count = this.#roles.length;
    const at = this.#picked ? this.#roles.indexOf(this.#picked) : 0;
    const role = this.#roles[(((at + step) % count) + count) % count];
    if (role) {
      this.#pickId(role.id);
    }
  }

  /**
   * Builds the piece of a role in slices of the main thread (design 7.2). The bear and the
   * species of the seat load too, because `layoutSceneSteps()` builds their models first.
   */
  async #build(role: TestRole): Promise<void> {
    if (role !== this.#picked) {
      return;
    }
    const species = [...role.bodies, CONDUCTOR.species];
    await loadBodies([...new Set(species.map((id) => SPECIES[id].body))]);
    const stage = this.#stage;
    const piece = await runSliced(pieceSteps(role, stage), () => role === this.#picked);
    if (!piece) {
      stage.cancelBuild();
      return;
    }

    this.#audio?.player.pause();
    if (this.#audio) {
      this.#audio.ready = null;
    }
    stage.show(piece.prepared);
    this.#piece = piece;
    this.#time.max = String(piece.score.durationSec);
    this.#view = viewCamera('front', piece.subject);
    this.#markView('front');
    this.#startLoop(piece);
    this.#showStatus('');
    this.#loadAudio(piece);
  }

  #startLoop(piece: Piece): void {
    const silent = new SilentClock();
    silent.setRate(this.#speed);
    const first = startPlay(
      STOPPED,
      0,
      piece.score.durationSec,
      piece.plan.beats,
      performance.now() / 1000,
      this.#speed,
    );
    // In rest mode, the conductor holds the rest pose before the first play (design 5.2).
    this.#state = this.#rest && piece.role.group === 'conductor' ? STOPPED : first.state;
    this.#audibility = settledAudibility(piece.score, this.#rest);
    this.#silent = silent;
    this.#loopArmed = true;
    if (!this.#paused) {
      silent.play(first.countInSec);
    }
  }

  #clock(): SongClock {
    const audio = this.#audio;
    return audio && audio.ready === this.#piece ? audio.player : this.#silent;
  }

  #togglePause(): void {
    this.#paused = !this.#paused;
    this.#play.toggleAttribute('data-paused', this.#paused);
    this.#playLabel.textContent = this.#paused ? 'Play' : 'Pause';
    const clock = this.#clock();
    if (this.#paused) {
      clock.pause();
    } else {
      clock.play(0);
    }
  }

  #seek(songSec: number): void {
    this.#clock().seek(songSec);
    this.#state = seekPlayState(this.#state, songSec);
    this.#loopArmed = true;
  }

  #stepTime(sec: number): void {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    const songSec = Math.max(0, this.#clock().now()) + sec;
    this.#seek(Math.min(Math.max(0, songSec), piece.score.durationSec));
  }

  #setSpeed(speed: number): void {
    if (!SPEEDS.has(speed)) {
      return;
    }
    this.#speed = speed;
    for (const button of this.#speeds) {
      button.setAttribute('aria-pressed', String(Number(button.dataset['speed']) === speed));
    }
    this.#silent.setRate(speed);
    this.#audio?.player.setRate(speed);
  }

  #clickSound(): void {
    if (this.#audioStarting) {
      return;
    }
    if (!this.#audio) {
      this.#audioStarting = true;
      this.#startAudio()
        .catch((error: Error) => {
          console.error(error);
          this.#showStatus('The sound did not start. The animal plays with no sound.');
        })
        .finally(() => {
          this.#audioStarting = false;
        });
      return;
    }
    this.#muted = !this.#muted;
    this.#applyVolume();
    this.#showSoundButton();
  }

  #showSoundButton(): void {
    const on = Boolean(this.#audio) && !this.#muted;
    this.#sound.setAttribute('aria-checked', String(on));
    this.#soundLabel.textContent = on ? 'Sound on' : 'Sound off';
  }

  async #startAudio(): Promise<void> {
    // The test page does not warm the audio output, so the output promise is resolved.
    const { player, replaced } = await startPlayer(Promise.resolve(), 'hall', (error) => {
      console.error(error);
      this.#showStatus('The sound stopped. The animal plays with no sound.');
      if (this.#audio) {
        this.#audio.ready = null;
      }
    });
    player.setRate(this.#speed);
    player.setVolume(volumeGain(DEFAULT_VOLUME, this.#muted || this.#rest));
    player.context.resume().catch(() => undefined);
    this.#audio = { player, ready: null, replaced };
    this.#showSoundButton();
    if (this.#piece) {
      this.#loadAudio(this.#piece);
    }
  }

  #loadAudio(piece: Piece): void {
    const audio = this.#audio;
    if (!audio) {
      return;
    }
    this.#showStatus('Loading the sound files.');
    const score = { ...piece.score, mix: stageMix(piece.score, piece.layout), gainDb: 0 };
    audio.player
      .load(score, () => undefined)
      .then(() => {
        if (piece !== this.#piece) {
          return;
        }
        const songSec = this.#silent.now();
        audio.player.seek(Math.max(0, songSec));
        if (!this.#paused) {
          audio.player.play(Math.max(0, -songSec));
        }
        audio.ready = piece;
        this.#showStatus('');
      })
      .catch((error: Error) => {
        if (!audio.replaced(error)) {
          console.error(error);
          this.#showStatus('The sound files did not load. The animal plays with no sound.');
        }
      });
  }

  #showView(name: string): void {
    const piece = this.#piece;
    if (!piece || !isViewName(name)) {
      return;
    }
    this.#view = viewCamera(name, piece.subject);
    this.#markView(name);
  }

  #markView(name: ViewName | null): void {
    for (const button of this.#views) {
      button.setAttribute('aria-pressed', String(button.dataset['view'] === name));
    }
  }

  #showStatus(text: string): void {
    this.#status.textContent = text;
  }

  frame(): void {
    const piece = this.#piece;
    if (!piece) {
      return;
    }

    const wallTime = performance.now() / 1000;
    const clock = this.#clock();
    const { durationSec } = piece.score;
    let songTime = clock.now();
    if (this.#loopArmed && !this.#paused && songTime >= durationSec - LOOP_EARLY_SEC) {
      // A play during play does nothing, and a play after the end of the song plays from 0.
      clock.seek(0);
      clock.play(0);
      this.#state = seekPlayState(this.#state, 0);
      this.#loopArmed = false;
      songTime = 0;
    } else if (songTime < durationSec / 2) {
      this.#loopArmed = true;
    }

    const transport = this.#state.transport;
    const audibility = this.#audibility;
    this.#stage.render(this.#view, PAGE_COVER, null, (needed) =>
      posePiece(piece, songTime, wallTime, transport, audibility, needed),
    );
    this.#view = null;
    const shown = Math.min(Math.max(0, songTime), durationSec);
    if (!this.#dragging) {
      this.#time.value = String(shown);
    }
    this.#timeValue.value = `${shown.toFixed(2)} s`;
  }
}

function isViewName(text: string): text is ViewName {
  return text === 'front' || text === 'side' || text === 'back' || text === 'close';
}

/**
 * A screen at or below this width starts with the panel folded, and shows the list of the roles
 * as a drawer (`style.css`).
 */
const NARROW_SCREEN = '(max-width: 600px)';

function roleDrawer(): void {
  const toggle = element('#roles-toggle', HTMLButtonElement);
  const drawer = element('#roles', HTMLElement);
  const narrow = window.matchMedia(NARROW_SCREEN);
  const show = (open: boolean): void => {
    drawer.toggleAttribute('data-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide the roles' : 'Show the roles';
  };
  toggle.addEventListener('click', () => {
    show(toggle.getAttribute('aria-expanded') !== 'true');
  });
  element('#role-list', HTMLDivElement).addEventListener('click', (event) => {
    if (narrow.matches && event.target instanceof HTMLButtonElement) {
      show(false);
    }
  });
  show(false);
}

function foldPanel(): void {
  const toggle = element('#panel-toggle', HTMLButtonElement);
  const body = element('#panel-body', HTMLDivElement);
  const show = (open: boolean): void => {
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    const label = open ? 'Hide the controls' : 'Show the controls';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
  };
  toggle.addEventListener('click', () => {
    show(toggle.getAttribute('aria-expanded') !== 'true');
  });
  show(!window.matchMedia(NARROW_SCREEN).matches);
}

function start(canvas: HTMLCanvasElement): void {
  const targetFormat = probeWebgl2(document.createElement('canvas'));
  if (targetFormat === null) {
    element('#status', HTMLParagraphElement).textContent = 'This browser has no WebGL2.';
    return;
  }
  const stage = new StageScene(canvas, {
    tier: startTierOf(window),
    devicePixelRatio: window.devicePixelRatio,
    targetFormat,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  });
  const page = new TestPage(stage);
  const resize = (): void => {
    stage.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
  };
  window.addEventListener('resize', resize);
  watchPixelRatio(window, resize);
  resize();
  const frame = (): void => {
    page.frame();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

foldPanel();
roleDrawer();
start(element('#stage', HTMLCanvasElement));
