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
import type { Score, SectionCounts, SectionSize } from '@pawchestra/core/score/types.ts';
import type { StageClearance } from '@pawchestra/core/shots/clearance.ts';
import type { ShotPlan } from '@pawchestra/core/shots/types.ts';
import { PERF_60, demoInfo } from '@pawchestra/core/contract/demos.ts';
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

export interface Piece {
  readonly file: StageFile | null;
  libraryId: string | null;
  library: LibraryHead | null;
  /** Score text given by an agent (`play_abc`, design 12.4), shown in place of `transcribe()`. */
  givenText: string | null;
  title: TitleLines;
  pageTitle: string;
  readonly bytes: Uint8Array;
  /** In song seconds. */
  startSec: number;
  score: Score;
  mix: readonly ChannelMix[];
  plan: PosePlan;
  poses: ScenePoseBuffer;
  shots: ShotPlan;
  /** The shots of the camera path of the director, or `null` for the automatic shots. */
  directed: ShotPlan | null;
  meter: MeterTrack;
  glow: SeatSpans;
  samples: SampleState;
  progress: LoadProgress | null;
  /** In wall seconds. */
  loadStartSec: number;
  playWhenReady: boolean;
  played: boolean;
  flags: readonly SeatFlags[];
  scene: ScoreScene;
  /** Built lazily on the first stage click. */
  clearance: StageClearance | null;
  audible: readonly boolean[];
  audibility: readonly (SeatAudibility | undefined)[];
}

export interface LibraryHead {
  readonly owner: boolean;
  readonly kind: RevisionKind;
  readonly text: string | null;
}

export interface BuiltScore extends PlannedScore {
  readonly prepared: PreparedLayout;
}

export interface BytesSource {
  readonly libraryId: string | null;
  readonly title: TitleLines;
  readonly pageTitle: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly score: Score | null;
  readonly scoreSize: SectionSize;
  /**
   * The player counts of the panel "Orchestra" that built `score`. A source with none had the
   * counts of the rules of design 3.8.
   */
  readonly scoreCounts?: SectionCounts;
  readonly library: LibraryHead | null;
  readonly givenText: string | null;
  /** In song seconds. */
  readonly startSec: number;
}

interface PieceFile {
  readonly file: StageFile | null;
  readonly libraryId: string | null;
  readonly title: TitleLines;
  readonly pageTitle: string;
  readonly bytes: Uint8Array;
  readonly score: Score;
}

/** `perf-60.mid` always uses "One per part" (design 9.5). */
export function sectionSizeOf(file: StageFile | null, setting: SectionSize): SectionSize {
  return file === PERF_60 ? 'one-per-part' : setting;
}

export function stageFileTitle(file: StageFile): TitleLines {
  return isDemoId(file) ? demoInfo(file) : { title: `${PERF_60}.mid`, composer: '' };
}

/** Fetches a demo or `perf-60.mid`. The build gzips each demo file (design 8.3). */
export async function fetchStageFile(file: StageFile): Promise<Uint8Array> {
  const base = import.meta.env.BASE_URL;
  return fetchPlainBytes(file === PERF_60 ? `${base}perf/perf-60.mid` : demoUrl(file, base));
}

/** Derives the score- and scene-dependent fields shared by a new piece and a scene rebuild. */
export function sceneParts(score: Score, scene: ScoreScene) {
  const { layout, plan, shots } = scene;
  return {
    score,
    scene,
    clearance: null,
    mix: stageMix(score, layout),
    plan,
    shots,
    directed: null,
    meter: meterTrack(score.notes, score.durationSec),
    glow: seatSpans(score.notes, score.seats.length),
    poses: createScenePose(plan),
  };
}

export function preparePiece(source: PieceFile, scene: ScoreScene, playWhenReady: boolean): Piece {
  const { score } = source;
  const piece: Piece = {
    ...source,
    ...sceneParts(score, scene),
    library: null,
    givenText: null,
    startSec: 0,
    samples: 'loading',
    progress: null,
    loadStartSec: performance.now() / 1000,
    playWhenReady,
    played: false,
    flags: [],
    audible: score.seats.map(() => true),
    audibility: [],
  };
  return piece;
}

/** With `noPig` (the setting "No pig", design 2.8), no row names a pig. */
export function pieceSeatRows(piece: Piece, noPig = false): SeatRowText[] {
  const { seats, soloist } = piece.score;
  const counts = playerCounts(piece.plan.players, seats.length);
  return seatRows(seats, counts, soloist, noPig);
}
