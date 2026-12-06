import { runAll } from '../score/steps.ts';
import type { Steps } from '../score/steps.ts';
import { buildBipedSteps } from './biped.ts';
import type { BodyBones } from './biped.ts';
import { seated } from './body-frame.ts';
import type { Stance } from './body-frame.ts';
import type { Vec3 } from './tuples.ts';
import { MeshBuilder } from './mesh.ts';
import type { MeshData } from './mesh.ts';
import { seatHeights } from './props.ts';
import type { SeatHeights, Support } from './props.ts';
import { makeSkeleton } from './rig.ts';
import type { BoneName, Skeleton } from './rig.ts';
import { SPECIES, instrumentScale } from './species.ts';
import { celloPinOf } from './instruments/cello-fit.ts';
import { bodyMapOf, bodyRigOf } from './body.ts';
import type { BodyRig } from './body-rig.ts';
import type { SpeciesId, SpeciesParams } from './species.ts';
import { buildInstrument } from './instruments/catalog.ts';
import { attachInstrument } from './instruments/hold.ts';
import type {
  HarpPedals,
  HarpStrings,
  PianoKeys,
  PieceCopies,
  PlacedPiece,
} from './instruments/hold.ts';
import type { KettleCount } from './instruments/percussion.ts';
import type { InstrumentBone, InstrumentId, InstrumentModel } from './instruments/types.ts';

/** Design 4.6. */
export const INSTRUMENT_SUPPORTS = {
  violin: 'chair',
  viola: 'chair',
  cello: 'chair',
  contrabass: 'stand',
  harp: 'stool',
  piano: 'bench',
  'choir-folder': 'riser',
  flute: 'chair',
  oboe: 'chair',
  clarinet: 'chair',
  bassoon: 'chair',
  horn: 'chair',
  trumpet: 'chair',
  trombone: 'chair',
  tuba: 'stand',
  timpani: 'stand',
  'bass-drum': 'stand',
  'snare-drum': 'stand',
  cymbals: 'stand',
  'small-percussion': 'stand',
  xylophone: 'stand',
  baton: 'stand',
} as const satisfies Readonly<Record<InstrumentId, Support>>;

/** The instruments whose soloist stands, as in a concerto (design 4.5). */
const STANDING_SOLOISTS: ReadonlySet<InstrumentId> = new Set<InstrumentId>([
  'violin',
  'viola',
  'flute',
  'oboe',
  'clarinet',
  'horn',
  'trumpet',
  'trombone',
]);

/** Design 4.5, 4.6. */
export function supportOf(instrument: InstrumentId, soloist: boolean): Support {
  return soloist && STANDING_SOLOISTS.has(instrument) ? 'stand' : INSTRUMENT_SUPPORTS[instrument];
}

/** In meters. */
export const CHAIR_BACK_CLEARANCE = 0.01;

export function stanceOn(support: Support, species: SpeciesParams): Stance {
  const seat = seatHeights(support, species);
  return seat ? seated(seat.seatHeight) : { kind: 'standing' };
}

/** One player: an animal and its instrument as one skinned mesh (design 4.4). */
export interface PlayerModel {
  readonly support: Support;
  readonly seat: SeatHeights | null;
  readonly mesh: MeshData;
  readonly skeleton: Skeleton;
  readonly body: BodyBones;
  readonly instrument: InstrumentModel;
  readonly pieces: readonly PlacedPiece[];
  readonly keys: PianoKeys | null;
  readonly strings: HarpStrings | null;
  readonly pedals: HarpPedals | null;
  readonly copies: PieceCopies | null;
  readonly bodyRig: BodyRig;
  readonly bodyMap: string | null;
}

/**
 * Supplies default bind positions for unused instrument bones so every skeleton has all bones
 * (design 4.7).
 */
function instrumentBones(body: BodyBones, placed: ReadonlyMap<InstrumentBone, Vec3>) {
  const instrument = placed.get('instrument') ?? body.positions.chest;
  return {
    instrument,
    slide: placed.get('slide') ?? instrument,
    bow: placed.get('bow') ?? body.palmR,
    malletL: placed.get('malletL') ?? body.palmL,
    malletR: placed.get('malletR') ?? body.palmR,
    baton: placed.get('baton') ?? body.palmR,
  } satisfies Readonly<Record<InstrumentBone, Vec3>>;
}

/**
 * Builds one player in its bind pose, facing -z with the origin on the floor under its center
 * (design 4.4, 4.6, 4.7). `kettles` applies only to timpani.
 */
export function buildPlayer(
  species: SpeciesId,
  instrument: InstrumentId,
  kettles: KettleCount = 4,
  support: Support = INSTRUMENT_SUPPORTS[instrument],
): PlayerModel {
  return runAll(buildPlayerSteps(species, instrument, kettles, support));
}

/** Builds one player as {@link buildPlayer} does, in steps (design 7.2). */
export function* buildPlayerSteps(
  species: SpeciesId,
  instrument: InstrumentId,
  kettles: KettleCount,
  support: Support,
): Steps<PlayerModel> {
  const builder = new MeshBuilder();
  const params: SpeciesParams = SPECIES[species];
  const seat = seatHeights(support, params);
  const stance: Stance = seat ? seated(seat.seatHeight) : { kind: 'standing' };
  yield;
  const body = yield* buildBipedSteps(builder, params, stance);
  yield;
  const scale = instrumentScale(params, instrument);
  const model = buildInstrument(
    instrument,
    kettles,
    scale,
    params.bowGrip,
    params.cymbalForm,
    params.tubaPipe,
    instrument === 'cello' ? celloPinOf(body, scale) : undefined,
  );
  yield;
  const placed = attachInstrument(builder, model, body);
  yield;
  const positions = {
    ...body.positions,
    ...instrumentBones(body, placed.bones),
  } satisfies Readonly<Record<BoneName, Vec3>>;
  return {
    support,
    seat,
    mesh: builder.build(),
    skeleton: makeSkeleton(positions, model.parent),
    body,
    instrument: model,
    pieces: placed.pieces,
    keys: placed.keys,
    strings: placed.strings,
    pedals: placed.pedals,
    copies: placed.copies,
    bodyRig: bodyRigOf(params.body, stance.kind === 'standing'),
    bodyMap: bodyMapOf(params.body, params.palette),
  };
}
