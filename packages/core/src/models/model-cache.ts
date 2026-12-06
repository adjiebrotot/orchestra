import { runAll } from '../score/steps.ts';
import type { Steps } from '../score/steps.ts';
import { INSTRUMENT_SUPPORTS, buildPlayerSteps } from './player.ts';
import type { PlayerModel } from './player.ts';
import type { Support } from './props.ts';
import type { SpeciesId } from './species.ts';
import type { KettleCount } from './instruments/percussion.ts';
import type { InstrumentId } from './instruments/types.ts';

/** Shares built `PlayerModel` instances across the layout, the pose plan, and the scene. */
export class ModelCache {
  readonly #models = new Map<string, PlayerModel>();

  /**
   * `kettles` applies only to timpani; `support` defaults to the instrument support (design 4.5).
   */
  get(
    species: SpeciesId,
    instrument: InstrumentId,
    kettles: KettleCount = 4,
    support: Support = INSTRUMENT_SUPPORTS[instrument],
  ): PlayerModel {
    const model = this.#models.get(`${species} ${instrument} ${kettles} ${support}`);
    return model ?? runAll(this.getSteps(species, instrument, kettles, support));
  }

  /** Builds the model in steps on a cache miss (design 7.2). */
  *getSteps(
    species: SpeciesId,
    instrument: InstrumentId,
    kettles: KettleCount = 4,
    support: Support = INSTRUMENT_SUPPORTS[instrument],
  ): Steps<PlayerModel> {
    const key = `${species} ${instrument} ${kettles} ${support}`;
    let model = this.#models.get(key);
    if (!model) {
      model = yield* buildPlayerSteps(species, instrument, kettles, support);
      this.#models.set(key, model);
    }
    return model;
  }
}
