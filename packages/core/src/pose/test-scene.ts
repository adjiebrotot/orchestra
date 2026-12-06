import { patchedDemo } from '../test-demos.ts';
import type { SmfFile } from '../midi/smf.ts';
import { conductorOn, layoutScene } from '../models/layout-scene.ts';
import type { SceneLayout } from '../models/layout.ts';
import { ModelCache } from '../models/model-cache.ts';
import type { PlayerModel } from '../models/player.ts';
import type { InstrumentId } from '../models/instruments/types.ts';
import type { SpeciesId } from '../models/species.ts';
import { scoreOf } from '../score/test-score.ts';
import type { Score, SectionSize } from '../score/types.ts';
import { preparePoses } from './plan.ts';
import type { PosePlan } from './plan.ts';
import type { SeatAudibility, Transport } from './types.ts';

export interface TestScene {
  readonly score: Score;
  readonly layout: SceneLayout;
  readonly plan: PosePlan;
  readonly models: ModelCache;
  /**
   * The species of the seat of each player before a recast ({@link recastScene}), or none when
   * each player has the species of its seat.
   */
  readonly seats?: readonly SpeciesId[];
}

/**
 * A recast of the seats of a role: another species plays the instrument of the role in its seats,
 * such as the wolf in the seats of the rabbit violinists (`violinist@wolf`).
 */
export interface Recast {
  readonly instrument: InstrumentId;
  /** The species of the role. The recast takes them out of the seats with the instrument. */
  readonly from: readonly SpeciesId[];
  readonly species: SpeciesId;
}

export function sceneOf(
  file: SmfFile | Uint8Array,
  seed = 1,
  sectionSize: SectionSize = 'auto',
): TestScene {
  const score = scoreOf(file, sectionSize);
  const models = new ModelCache();
  const layout = layoutScene(score, models);
  return { score, layout, plan: preparePoses(score, layout, seed, models), models };
}

/**
 * Puts another species into the seats of a role, as a test of a body in a role that is not its
 * own. The places of the layout stay, and the sweeps find the seats of a role by the species of
 * the seat ({@link seatSpecies}).
 */
export function recastScene(scene: TestScene, recast: Recast, seed = 1): TestScene {
  const changed = (index: number): boolean => {
    const cast = scene.layout.players[index]?.cast;
    return (
      cast !== undefined &&
      cast.instrument === recast.instrument &&
      recast.from.includes(cast.species)
    );
  };
  if (!scene.layout.players.some((_, index) => changed(index))) {
    return scene;
  }
  const players = scene.layout.players.map((place, index) =>
    changed(index) ? { ...place, cast: { ...place.cast, species: recast.species } } : place,
  );
  const layout = { ...scene.layout, players };
  return {
    score: scene.score,
    layout,
    plan: preparePoses(scene.score, layout, seed, scene.models),
    models: scene.models,
    seats: scene.layout.players.map((place) => place.cast.species),
  };
}

export function recastSceneOf(file: Uint8Array, recast: Recast | undefined): TestScene {
  const scene = sceneOf(file);
  return recast ? recastScene(scene, recast) : scene;
}

/**
 * Gives the species of the seat of a player: the species of its cast, or the species of the seat
 * before a recast ({@link recastScene}).
 */
export function seatSpecies(scene: TestScene, index: number): SpeciesId | undefined {
  return scene.seats?.[index] ?? scene.layout.players[index]?.cast.species;
}

/** Builds the scene of a demo (design 8.2) after the changes of `demos/patches.json`. */
export async function demoSceneOf(file: string): Promise<TestScene> {
  return sceneOf((await patchedDemo(file)).bytes);
}

/**
 * Builds the scene of a test file as {@link sceneOf} does, and puts the conductor on the podium
 * center also for a chamber group, which has no conductor (design 4.2). The tests of the beats of
 * the baton use it: the baton follows the beats of the score, not the places of the players.
 */
export function conductedSceneOf(file: SmfFile | Uint8Array): TestScene {
  const score = scoreOf(file);
  const models = new ModelCache();
  const chamber = layoutScene(score, models);
  const layout = { ...chamber, conductor: chamber.conductor ?? conductorOn(chamber.podium) };
  return { score, layout, plan: preparePoses(score, layout, 1, models), models };
}

export function ofConductor<T>(value: T | null): T {
  if (value === null) {
    throw new Error('The test scene has no conductor.');
  }
  return value;
}

export const PLAYING: Transport = {
  playing: true,
  changedAtWall: 0,
  before: null,
  startSec: 0,
  seekStart: false,
  endedAtSong: false,
  holdSec: 3,
  leadSec: Number.POSITIVE_INFINITY,
};

export const NOT_STARTED: Transport = {
  playing: false,
  changedAtWall: null,
  before: null,
  startSec: 0,
  seekStart: false,
  endedAtSong: false,
  holdSec: 3,
  leadSec: Number.POSITIVE_INFINITY,
};

export function allAudible(score: Score): SeatAudibility[] {
  return score.seats.map(() => ({ audible: true, changedAtWall: 0, before: null }));
}

export interface ScenePlayer<I extends InstrumentId = InstrumentId> {
  /** The index of the player in the layout and in the plan. */
  readonly index: number;
  readonly instrument: I;
  readonly model: PlayerModel;
}

export function firstPlayers<I extends InstrumentId>(
  scene: TestScene,
  instruments: readonly I[],
): ScenePlayer<I>[] {
  return instruments.map((instrument) => {
    const index = scene.layout.players.findIndex((p) => p.cast.instrument === instrument);
    const cast = scene.layout.players[index]?.cast;
    if (!cast) {
      throw new Error(`The test file has no ${instrument}.`);
    }
    return {
      index,
      instrument,
      model: scene.models.get(cast.species, cast.instrument, cast.kettles, cast.support),
    };
  });
}
