import type { Bounds } from '@pawchestra/core/models/bounds.ts';
import { CONDUCTOR, SECTION_INSTRUMENTS, SECTION_SPECIES } from '@pawchestra/core/models/cast.ts';
import type { MeshData } from '@pawchestra/core/models/mesh.ts';
import { INSTRUMENT_SUPPORTS } from '@pawchestra/core/models/player.ts';
import type { Support } from '@pawchestra/core/models/props.ts';
import type { PlayingSection } from '@pawchestra/core/models/cast.ts';
import { isSpeciesId } from '@pawchestra/core/models/species.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import { INSTRUMENT_IDS } from '@pawchestra/core/models/instruments/catalog.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import { REST_TIMES, liftScale } from '@pawchestra/core/pose/rest.ts';
import type { RestMotion } from '@pawchestra/core/pose/rest.ts';
import type { Transport } from '@pawchestra/core/pose/types.ts';
import { clamp01 } from '@pawchestra/core/math.ts';
import { PLAYING } from './view-poses.ts';

export interface GalleryItem {
  readonly label: string;
  readonly species: SpeciesId;
  readonly instrument: InstrumentId;
}

/** In meters. */
interface ItemSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** The sections in the order of design 4.3. */
const SECTIONS = Object.keys(SECTION_SPECIES).filter(
  (key): key is PlayingSection => key in SECTION_INSTRUMENTS,
);

/** Lists each species with each instrument of its section (design 4.3, 4.6, 7.1), then the bear with the baton. */
export function speciesItems(): GalleryItem[] {
  const items = SECTIONS.flatMap((section) =>
    SECTION_SPECIES[section].flatMap((species) =>
      SECTION_INSTRUMENTS[section].map((instrument): GalleryItem => ({
        label: `${species}\n${instrument}`,
        species,
        instrument,
      })),
    ),
  );
  items.push({ label: 'bear\nbaton (conductor)', ...CONDUCTOR });
  return items;
}

/**
 * Lists each instrument alone (design 4.6, 7.1). The instrument keeps the place that it has in the
 * hands of the first species of its section, so a held instrument floats at the height of the
 * hands.
 */
export function instrumentItems(): GalleryItem[] {
  return INSTRUMENT_IDS.map((instrument): GalleryItem => {
    const section = SECTIONS.find((s) =>
      SECTION_INSTRUMENTS[s].some((id: InstrumentId) => id === instrument),
    );
    const species = section ? SECTION_SPECIES[section][0] : CONDUCTOR.species;
    return { label: instrument, species, instrument };
  });
}

/** Gives the item of a recast name `<instrument>@<species>`, such as `violin@wolf` (design 7.1). */
function recastItem(name: string): GalleryItem | null {
  const [instrument = '', species = '', ...extra] = name.split('@');
  const known = INSTRUMENT_IDS.find((id) => id === instrument);
  if (extra.length > 0 || !known || !isSpeciesId(species)) {
    return null;
  }
  return { label: `${species}\n${known}`, species, instrument: known };
}

/**
 * Selects the items of a comma-separated list of names (design 7.1). A recast name
 * `<instrument>@<species>` adds the species with the instrument.
 */
export function selectItems(items: readonly GalleryItem[], only: string | null): GalleryItem[] {
  if (only === null) {
    return [...items];
  }
  const names = new Set(only.split(',').map((name) => name.trim()));
  return [
    ...items.filter((item) => names.has(item.species) || names.has(item.instrument)),
    ...[...names].flatMap((name) => recastItem(name) ?? []),
  ];
}

export const GALLERY_ELEVATION_DEG = 35;

export const GALLERY_FOV_DEG = 30;

interface CloseView {
  /** The camera distance is the distance that shows all models, divided by the zoom. */
  readonly zoom: number;
  /** The height of the point that the camera looks at, in meters. */
  readonly target: number;
  /** In degrees. A positive turn moves the camera to the right side of the animals, which face it. */
  readonly azimuth: number;
  /** In degrees, from 0 to 89. */
  readonly elevation: number;
  /** In meters. The pianist sits at one end of its piano, so its close view moves the line to the pianist. */
  readonly x: number;
  /** In meters. */
  readonly z: number;
  /** True when the camera turns around the body of the first animal. */
  readonly body: boolean;
  /** True when a close view around the body looks at the head of the first animal. */
  readonly head: boolean;
  /**
   * In meters, or `null` for the distance that fits the models. A fixed distance keeps the camera
   * of two pages the same when their models differ in size, as the lineup of `pnpm close-views`
   * needs.
   */
  readonly distance: number | null;
}

/** Reads a close view from the query of the gallery (design 7.1). */
export function closeView(search: URLSearchParams): CloseView {
  const read = (name: string, fallback: number): number => {
    const value = Number(search.get(name) ?? Number.NaN);
    return Number.isFinite(value) ? value : fallback;
  };
  return {
    zoom: Math.max(1, read('zoom', 1)),
    target: read('target', 0.6),
    azimuth: read('azimuth', 0),
    elevation: Math.min(89, Math.max(0, read('elevation', GALLERY_ELEVATION_DEG))),
    x: read('x', 0),
    z: read('z', 0),
    body: search.has('body'),
    head: search.has('head'),
    distance: read('distance', 0) > 0 ? read('distance', 0) : null,
  };
}

/** Each bone before this one is a bone of the body. */
const FIRST_INSTRUMENT_BONE = boneIndex('instrument');

const HEAD_BONE = boneIndex('head');

/** Gives the box around the body of a player, in the axes of the model (design 7.1). */
export function bodyBoundsOf(mesh: MeshData): Bounds {
  return boundsOn(mesh, (bone) => bone < FIRST_INSTRUMENT_BONE, 'the body');
}

/** Gives the box around the head bone, with no ear and no eye, in the axes of the model (design 7.1). */
export function headBoundsOf(mesh: MeshData): Bounds {
  return boundsOn(mesh, (bone) => bone === HEAD_BONE, 'the head');
}

function boundsOn(mesh: MeshData, keep: (bone: number) => boolean, part: string): Bounds {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < mesh.bones.length; v++) {
    if (!keep(mesh.bones[v] ?? FIRST_INSTRUMENT_BONE)) {
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const value = mesh.positions[v * 3 + k] ?? 0;
      min[k] = Math.min(min[k] ?? Infinity, value);
      max[k] = Math.max(max[k] ?? -Infinity, value);
    }
  }
  if ((min[0] ?? 0) > (max[0] ?? 0)) {
    throw new Error(`The mesh has no corner on a bone of ${part}.`);
  }
  return {
    min: [min[0] ?? 0, min[1] ?? 0, min[2] ?? 0],
    max: [max[0] ?? 0, max[1] ?? 0, max[2] ?? 0],
  };
}

/**
 * Turns a close view around the body of an animal into the axes of the gallery (design 7.1). An
 * animal faces -z in its own axes, so the front of an animal with the turn `facing` (in radians)
 * is at the azimuth 180° minus the facing.
 */
export function aroundBody(view: CloseView, box: Bounds, facing: number): CloseView {
  const azimuth = view.azimuth + 180 - (facing * 180) / Math.PI;
  return {
    ...view,
    x: (box.min[0] + box.max[0]) / 2,
    z: (box.min[2] + box.max[2]) / 2,
    target: (box.min[1] + box.max[1]) / 2,
    // The azimuth from -180° to 180°.
    azimuth: azimuth - 360 * Math.round(azimuth / 360) + 0,
  };
}

/** The transport before the first play (design 5.2). */
const REST: Transport = {
  playing: false,
  changedAtWall: null,
  before: null,
  startSec: 0,
  seekStart: false,
  endedAtSong: false,
  holdSec: 3,
  leadSec: 0,
};

/**
 * Reads the support from the query of the gallery (design 7.1). A clip also stands each player,
 * because the clips of a standing person start on their feet (design 4.4).
 */
export function gallerySupport(search: URLSearchParams, instrument: InstrumentId): Support {
  return search.has('stand') || search.has('clip') ? 'stand' : INSTRUMENT_SUPPORTS[instrument];
}

/** A clip of the gallery query `clip=<file>[:<animation>]` (design 4.4, 7.1). */
interface GalleryClipQuery {
  /** The name of the file `clips/<file>.glb`. */
  readonly file: string;
  /** The name of the animation, or `null` for the first animation. */
  readonly animation: string | null;
}

export function galleryClip(search: URLSearchParams): GalleryClipQuery | null {
  const [file = '', ...rest] = (search.get('clip') ?? '').split(':');
  if (!/^[\w.-]+$/u.test(file)) {
    return null;
  }
  return { file, animation: rest.length > 0 ? rest.join(':') : null };
}

/** Reads the transport from the query of the gallery (design 5.2, 7.1). */
export function galleryTransport(search: URLSearchParams): Transport {
  return search.has('rest') ? REST : PLAYING;
}

/** Reads the fixed wall clock time in seconds from the query `wall`, to stop the idle motion (design 7.1). */
export function galleryWall(search: URLSearchParams): number | null {
  const text = search.get('wall')?.trim() ?? '';
  const seconds = Number(text);
  return text !== '' && Number.isFinite(seconds) ? seconds : null;
}

/** A point of the lift or of the lowering of the instruments (design 5.2, 7.1). */
export interface GalleryMove {
  readonly kind: 'lift' | 'lower';
  /** The share of the time of the move, from 0 at its start (after the seeded delay) to 1 at its end. */
  readonly share: number;
}

/**
 * Reads `lift` or `lower` from the query of the gallery (design 7.1). The query `lift` comes
 * before `lower`, and both come before `rest`.
 */
export function galleryMove(search: URLSearchParams): GalleryMove | null {
  for (const kind of ['lift', 'lower'] as const) {
    const text = search.get(kind)?.trim() ?? '';
    const share = Number(text);
    if (text !== '' && Number.isFinite(share)) {
      return { kind, share: clamp01(share) };
    }
  }
  return null;
}

/** The probes of the query `probe` of the gallery (design 7.1). */
export const GALLERY_PROBES = ['colors', 'normals', 'noshadow'] as const;

export type GalleryProbe = (typeof GALLERY_PROBES)[number];

export function galleryProbe(search: URLSearchParams): GalleryProbe | null {
  const text = search.get('probe');
  return GALLERY_PROBES.find((probe) => probe === text) ?? null;
}

/**
 * Gives the transport that puts an animal at the share of a move at `wallTime`, in seconds
 * (design 5.2). The lift has no count-in limit, so it keeps its own times.
 */
export function moveTransport(move: GalleryMove, motion: RestMotion, wallTime: number): Transport {
  if (move.kind === 'lift') {
    const leadSec = Number.POSITIVE_INFINITY;
    const { delaySec, durationSec } = motion.lift;
    const elapsed = (delaySec + move.share * durationSec) * liftScale(motion, leadSec);
    return {
      playing: true,
      changedAtWall: wallTime - elapsed,
      before: null,
      startSec: 0,
      seekStart: false,
      endedAtSong: false,
      holdSec: REST_TIMES.hold,
      leadSec,
    };
  }

  const { delaySec, durationSec } = motion.lower;
  const elapsed = REST_TIMES.hold + delaySec + move.share * durationSec;
  return {
    playing: false,
    changedAtWall: wallTime - elapsed,
    before: PLAYING,
    startSec: 0,
    seekStart: false,
    endedAtSong: false,
    holdSec: REST_TIMES.hold,
    leadSec: Number.POSITIVE_INFINITY,
  };
}

/**
 * Places items in centered rows on the floor, with row 0 at the back (-z). The gap in front of a
 * row is at least `gap` (in meters) and the height of the tallest item of the next row times
 * `hide` (1 divided by the tangent of the camera elevation) plus `label` (in meters), so that no
 * item hides a base or a label behind it.
 */
export function gridPlaces(
  sizes: readonly ItemSize[],
  columns: number,
  gap: number,
  hide: number,
  label = 0,
): [number, number][] {
  const rows: ItemSize[][] = [];
  for (let i = 0; i < sizes.length; i += columns) {
    rows.push(sizes.slice(i, i + columns));
  }
  const depths = rows.map((row) => Math.max(...row.map((size) => size.depth)));
  const heights = rows.map((row) => Math.max(...row.map((size) => size.height)));
  const gaps = rows.slice(1).map((_, r) => Math.max(gap, (heights[r + 1] ?? 0) * hide + label));
  const total =
    depths.reduce((sum, depth) => sum + depth, 0) + gaps.reduce((sum, next) => sum + next, 0);
  const places: [number, number][] = [];
  let z = -total / 2;
  rows.forEach((row, r) => {
    const depth = depths[r] ?? 0;
    const width = row.reduce((sum, size) => sum + size.width, 0) + gap * (row.length - 1);
    let x = -width / 2;
    for (const size of row) {
      places.push([x + size.width / 2, z + depth / 2]);
      x += size.width + gap;
    }
    z += depth + (gaps[r] ?? 0);
  });
  return places;
}

export function boundsOf(meshes: readonly MeshData[]): Bounds {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of meshes) {
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      const value = positions[i] ?? 0;
      min[axis] = Math.min(min[axis] ?? Infinity, value);
      max[axis] = Math.max(max[axis] ?? -Infinity, value);
    }
  }
  return {
    min: [min[0] ?? 0, min[1] ?? 0, min[2] ?? 0],
    max: [max[0] ?? 0, max[1] ?? 0, max[2] ?? 0],
  };
}
