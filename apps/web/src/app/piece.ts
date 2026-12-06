import type { LoadProgress } from '@pawchestra/audio/player.ts';
import { fetchPlainBytes } from '@pawchestra/audio/plain-bytes.ts';
import type { RevisionKind } from '@pawchestra/core/contract/api.ts';
import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import { createScenePose } from '@pawchestra/core/pose/pose-at.ts';
import type { ScenePoseBuffer } from '@pawchestra/core/pose/pose-at.ts';
import type { SeatAudibility } from '@pawchestra/core/pose/types.ts';
import type { PreparedLayout } from '@pawchestra/render/stage-scene.ts';
import { stageMix } from '@pawchestra/core/score/stage-mix.ts';
import type { ChannelMix } from '@pawchestra/core/score/stage-mix.ts';
import type { Score, SectionSize } from '@pawchestra/core/score/types.ts';
import type { StageClearance } from '@pawchestra/core/shots/clearance.ts';
import type { ShotPlan } from '@pawchestra/core/shots/types.ts';
import { DEMOS, PERF_60 } from '@pawchestra/core/contract/demos.ts';
import { demoUrl, isDemoId } from './demos.ts';
import type { StageFile } from '@pawchestra/core/contract/demos.ts';
import type { TitleLines } from '@pawchestra/core/contract/file-title.ts';
import { meterTrack, seatSpans } from './meter.ts';
import type { MeterTrack, SeatSpans } from './meter.ts';
import type { SampleState } from './play-control.ts';
import type { PlannedScore, ScoreScene } from './scene-plan.ts';
import type { SeatFlags } from './seat-flags.ts';
import { playerCounts, seatRows } from './seat-text.ts';
import type { SeatRowText } from './seat-text.ts';

/** The current piece: its score, its pose plan, the pose buffer of its frames, and its load. */
export interface Piece {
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
  /** The title and the composer of the piece (design 2.8). */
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
  /** The pose plan of the score (design 5.1). */
  plan: PosePlan;
  /** The pose buffer that `poseAt()` writes in each frame. */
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
  /** True for each seat that sounds, from `seatsAudible()`. */
  audible: readonly boolean[];
  /** The audibility of each seat for `poseAt()` (design 5.5). */
  audibility: readonly (SeatAudibility | undefined)[];
}

/** The owner flag and the head of a piece of a library, for the sheet music (design 11.6). */
export interface LibraryHead {
  /** True if the user owns the piece: the strip shows "Edit the score". */
  readonly owner: boolean;
  /** The kind of the head. */
  readonly kind: RevisionKind;
  /** The score text of the bytes when the page has it, or `null`. */
  readonly text: string | null;
}

/** A score with its scene, and the 3D scene of its layout, ready to show. */
export interface BuiltScore extends PlannedScore {
  /** The 3D scene of the layout. */
  readonly prepared: PreparedLayout;
}

/** The bytes of a new piece of the user or of a library, with its texts (`App.#showBytes()`). */
export interface BytesSource {
  /** The id of a piece of a library, or `null` for a file of the user. */
  readonly libraryId: string | null;
  /** The title and the composer of the piece. */
  readonly title: TitleLines;
  /** The title of the page, from `pageTitle()`. */
  readonly pageTitle: string;
  /** The name of the file for an error of the build. */
  readonly name: string;
  /** The MIDI bytes. */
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
  /** The title and the composer of the piece. */
  readonly title: TitleLines;
  /** The title of the page, from `pageTitle()`. */
  readonly pageTitle: string;
  /** The MIDI bytes. */
  readonly bytes: Uint8Array;
  /** The score of the bytes. */
  readonly score: Score;
}

/**
 * Gives the section size of a file. `perf-60.mid` always uses "One per part" (design 9.5).
 *
 * @param file The demo or `perf-60.mid`, or `null` for a file of the user.
 * @param setting The value of the setting "Section size".
 * @returns The section size for `buildScore()`.
 */
export function sectionSizeOf(file: StageFile | null, setting: SectionSize): SectionSize {
  return file === PERF_60 ? 'one-per-part' : setting;
}

/**
 * Gives the title and the composer of a demo or of `perf-60.mid` (design 2.8, 8.2).
 *
 * @param file The demo, or `perf-60.mid`.
 * @returns The title and the composer.
 */
export function stageFileTitle(file: StageFile): TitleLines {
  return isDemoId(file) ? DEMOS[file] : { title: `${PERF_60}.mid`, composer: '' };
}

/**
 * Fetches a demo or `perf-60.mid` from the site. The build gzips each demo file (design 8.3).
 *
 * @param file The demo, or `perf-60.mid`.
 * @returns The plain bytes of the file.
 * @throws Error if the file does not load.
 */
export async function fetchStageFile(file: StageFile): Promise<Uint8Array> {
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
export function preparePiece(source: PieceFile, scene: ScoreScene, playWhenReady: boolean): Piece {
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
 * Gives the texts of the seat rows of a piece, with the players of its scene (design 2.8).
 *
 * @param piece The piece.
 * @returns The texts of each seat row.
 */
export function pieceSeatRows(piece: Piece): SeatRowText[] {
  const { seats, soloist } = piece.score;
  const counts = playerCounts(piece.plan.players, seats.length);
  return seatRows(seats, counts, soloist);
}
