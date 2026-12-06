import type { GalleryMove, GalleryProbe } from '@pawchestra/web/gallery/items.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import type { Recast } from '@pawchestra/core/pose/test-scene.ts';
import { findRole } from '../fold-probe.ts';

export interface CloseViewAngle {
  readonly name: string;
  readonly azimuth: number;
  readonly elevation?: number;
}

export interface CloseMoment {
  readonly name: string;
  readonly time: number;
  readonly rest: boolean;
  readonly stand?: boolean;
  readonly move?: GalleryMove;
}

function halfMoves(time: number): CloseMoment[] {
  return [
    { name: 'lift50', time, rest: false, move: { kind: 'lift', share: 0.5 } },
    { name: 'lower50', time, rest: false, move: { kind: 'lower', share: 0.5 } },
  ];
}

const FOUR_VIEWS: readonly CloseViewAngle[] = [
  { name: 'front', azimuth: 0 },
  { name: 'left', azimuth: -90 },
  { name: 'right', azimuth: 90 },
  { name: 'back', azimuth: 180 },
];

function bowedMoments(stand: boolean): CloseMoment[] {
  const moments: CloseMoment[] = [
    { name: 'frog', time: 0.55, rest: false },
    { name: 'tip', time: 2.4, rest: false },
    { name: 'crossing', time: 3.25, rest: false },
    { name: 'rest', time: 0, rest: true },
    ...halfMoves(0.55),
  ];
  if (stand) {
    moments.push({ name: 'stand', time: 0.55, rest: false, stand: true });
  }
  return moments;
}

function windMoments(stand: boolean): CloseMoment[] {
  const moments: CloseMoment[] = [
    { name: 'note', time: 0.6, rest: false },
    { name: 'between', time: 1.75, rest: false },
    { name: 'rest', time: 0, rest: true },
    ...halfMoves(0.6),
  ];
  if (stand) {
    moments.push({ name: 'stand', time: 0.6, rest: false, stand: true });
  }
  return moments;
}

export interface BodyCamera {
  readonly kind: 'body';
  readonly zoom: number;
  readonly elevation: number;
  readonly head?: true;
}

export interface LineCamera {
  readonly kind: 'line';
  readonly zoom: number;
  readonly target: number;
  readonly elevation: number;
  readonly x: number;
  readonly z: number;
}

export interface LineAim {
  readonly x: number;
  readonly z: number;
  readonly target: number;
}

export interface RoleViews {
  readonly species: SpeciesId;
  readonly instrument?: InstrumentId;
  readonly views: readonly CloseViewAngle[];
  readonly moments: readonly CloseMoment[];
  readonly camera: BodyCamera | LineCamera;
  readonly notes: string | null;
  readonly recast?: Recast;
}

export type CloseRole = keyof typeof ROLE_VIEW_TABLE;

const ROLE_VIEW_TABLE = {
  conductor: {
    species: 'bear',
    views: [
      { name: 'front', azimuth: 0 },
      { name: 'side', azimuth: 90 },
      { name: 'back', azimuth: 180 },
    ],
    moments: [
      { name: 'beat-1', time: 0, rest: false },
      { name: 'between', time: 0.25, rest: false },
      { name: 'beat-2', time: 0.5, rest: false },
      { name: 'beat-3', time: 1, rest: false },
      { name: 'beat-4', time: 1.5, rest: false },
      { name: 'rest', time: 0, rest: true },
    ],
    camera: { kind: 'line', zoom: 1.4, target: 0.9, elevation: 8, x: 0, z: 0 },
    notes: null,
  },
  pianist: {
    species: 'polar-bear',
    views: [
      ...FOUR_VIEWS,
      // The lid of the piano hides the paws in the front view. From above, the muzzle hides them.
      // This low view from the left, 15° to the front, shows the left paw on the keys.
      { name: 'keys', azimuth: -75, elevation: 25 },
    ],
    moments: [
      { name: 'chord', time: 0.6, rest: false },
      { name: 'between', time: 1.45, rest: false },
      { name: 'far-left', time: 2.6, rest: false },
      { name: 'far-right', time: 3.6, rest: false },
      { name: 'rest', time: 0, rest: true },
    ],
    camera: { kind: 'body', zoom: 1, elevation: 35 },
    // A wide chord splits into C3 E3 G3 for the left paw and C5 E5 G5 for the right paw, then A2 C3
    // E3 and A4 C5 E5 (design 5.3). Then the left paw plays the lowest keys, A0 C1 E1, and the
    // right paw the highest keys, E7 G7 C8.
    notes: [
      '0.5 0.8 C3',
      '0.5 0.8 E3',
      '0.5 0.8 G3',
      '0.5 0.8 C5',
      '0.5 0.8 E5',
      '0.5 0.8 G5',
      '1.5 0.8 A2',
      '1.5 0.8 C3',
      '1.5 0.8 E3',
      '1.5 0.8 A4',
      '1.5 0.8 C5',
      '1.5 0.8 E5',
      '2.5 0.8 A0',
      '2.5 0.8 C1',
      '2.5 0.8 E1',
      '3.5 0.8 C3',
      '3.5 0.8 E3',
      '3.5 0.8 E7',
      '3.5 0.8 G7',
      '3.5 0.8 C8',
    ].join('\n'),
  },
  harpist: {
    species: 'deer',
    views: [
      ...FOUR_VIEWS,
      // The column and the strings hide the left hand in the front view.
      { name: 'strings', azimuth: -45 },
      { name: 'seat', azimuth: 135, elevation: 10 },
    ],
    moments: [
      { name: 'chord', time: 0.49, rest: false },
      { name: 'pluck', time: 0.6, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.49),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: [
      '0.5 0.8 C3',
      '0.5 0.8 G3',
      '0.5 0.8 C5',
      '0.5 0.8 E5',
      '1.5 0.8 A2',
      '1.5 0.8 E3',
      '1.5 0.8 A4',
      '1.5 0.8 C5',
    ].join('\n'),
  },
  violinist: {
    species: 'rabbit',
    views: FOUR_VIEWS,
    moments: bowedMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 2 A4', '3 0.25 G3', '3.25 0.25 E5', '3.5 0.25 G3'].join('\n'),
  },
  'fox-violinist': {
    species: 'fox-red',
    views: FOUR_VIEWS,
    moments: bowedMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 2 A4', '3 0.25 G3', '3.25 0.25 E5', '3.5 0.25 G3'].join('\n'),
  },
  violist: {
    species: 'cat',
    views: FOUR_VIEWS,
    moments: bowedMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 2 A4', '3 0.25 C3', '3.25 0.25 A4', '3.5 0.25 C3'].join('\n'),
  },
  cellist: {
    species: 'dog',
    views: FOUR_VIEWS,
    moments: bowedMoments(false),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 2 A3', '3 0.25 C2', '3.25 0.25 A3', '3.5 0.25 C2'].join('\n'),
  },
  bassist: {
    species: 'hippo',
    views: FOUR_VIEWS,
    moments: bowedMoments(false),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 2 G2', '3 0.25 E1', '3.25 0.25 G2', '3.5 0.25 E1'].join('\n'),
  },
  flutist: {
    species: 'fox-tan',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 A5', '2 0.25 C5', '2.25 0.25 C6', '2.5 0.25 E5'].join('\n'),
  },
  trombonist: {
    species: 'panda',
    views: FOUR_VIEWS,
    moments: [
      { name: 'first', time: 0.6, rest: false },
      { name: 'seventh', time: 1.9, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.6),
      { name: 'stand', time: 0.6, rest: false, stand: true },
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 Bb2', '1.5 1 E2'].join('\n'),
  },
  oboist: {
    species: 'mouse',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 A4', '2 0.25 D4', '2.25 0.25 C6', '2.5 0.25 E5'].join('\n'),
  },
  timpanist: {
    species: 'elephant',
    views: FOUR_VIEWS,
    moments: [
      { name: 'left', time: 0.5, rest: false },
      { name: 'between', time: 1, rest: false },
      { name: 'up', time: 1.375, rest: false },
      { name: 'right', time: 1.5, rest: false },
      { name: 'muffle', time: 1.2, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 30 },
    notes: ['0.5 0.5 A2', '1.5 0.5 C3', '2.5 0.5 A2', '3.5 0.5 C3'].join('\n'),
  },
  bassoonist: {
    species: 'beaver',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 Bb2', '2 0.25 D3', '2.25 0.25 F4', '2.5 0.25 C3'].join('\n'),
  },
  hornist: {
    species: 'pig',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 F3', '2 0.25 G3', '2.25 0.25 C4', '2.5 0.25 E4'].join('\n'),
  },
  clarinetist: {
    species: 'wolf',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 G4', '2 0.25 D4', '2.25 0.25 C6', '2.5 0.25 E5'].join('\n'),
  },
  trumpeter: {
    species: 'monkey',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 Bb3', '2 0.25 Eb4', '2.25 0.25 F4', '2.5 0.25 G4'].join('\n'),
  },
  tubist: {
    species: 'rhino',
    views: FOUR_VIEWS,
    moments: windMoments(false),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 Bb1', '2 0.25 Eb2', '2.25 0.25 F2', '2.5 0.25 G2'].join('\n'),
  },
  singer: {
    species: 'penguin',
    views: FOUR_VIEWS,
    moments: [
      { name: 'note', time: 1.75, rest: false },
      { name: 'between', time: 2.75, rest: false },
      { name: 'rest', time: 0, rest: true },
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: null,
  },
  'bass-drummer': {
    species: 'badger',
    instrument: 'bass-drum',
    views: FOUR_VIEWS,
    moments: [
      { name: 'strike', time: 0.5, rest: false },
      { name: 'between', time: 1, rest: false },
      { name: 'muffle', time: 1.2, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 0.5 36', '1.5 0.5 36', '2.5 0.5 36'].join('\n'),
  },
  'snare-drummer': {
    species: 'badger',
    instrument: 'snare-drum',
    views: FOUR_VIEWS,
    moments: [
      { name: 'right', time: 0.5, rest: false },
      { name: 'left', time: 0.75, rest: false },
      { name: 'between', time: 1.5, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 0.25 38', '0.75 0.25 38', '1 0.25 38', '1.25 0.25 38', '2 0.5 38'].join('\n'),
  },
  cymbalist: {
    species: 'badger',
    instrument: 'cymbals',
    views: FOUR_VIEWS,
    moments: [
      { name: 'strike', time: 0.5, rest: false },
      { name: 'ring', time: 1.2, rest: false },
      { name: 'muffle', time: 1.7, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 1 49', '2.5 1 49'].join('\n'),
  },
  percussionist: {
    species: 'badger',
    instrument: 'small-percussion',
    views: FOUR_VIEWS,
    moments: [
      { name: 'triangle', time: 0.5, rest: false },
      { name: 'between', time: 1, rest: false },
      { name: 'tambourine', time: 1.5, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 0.5 81', '1.5 0.5 54', '2.5 0.5 81'].join('\n'),
  },
  xylophonist: {
    species: 'badger',
    instrument: 'xylophone',
    views: FOUR_VIEWS,
    moments: [
      { name: 'lowest', time: 0.5, rest: false },
      { name: 'highest', time: 0.75, rest: false },
      { name: 'between', time: 1.5, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    notes: ['0.5 0.25 C5', '0.75 0.25 F7', '1 0.25 C#5', '1.25 0.25 D#7'].join('\n'),
  },
} satisfies Readonly<Record<string, RoleViews>>;

/**
 * The close views of the roles (design 7.1). Each role has the front, both sides, and the back, the
 * moments of a note or a strike, the rest pose, and halfway through the lift and the lowering. A
 * new role gives its species, its views, its moments, and its test notes, with the camera
 * `{ kind: 'body', zoom: 1, elevation }`.
 *
 * - The conductor keeps its fixed line, and its views are the front, the right side, and the back,
 *   which the default view of the stage shows (design 2.5).
 * - The pianist looks down 35°, over the case of the piano in the front view. The view of the keys
 *   is low from the left, 15° to the front.
 * - The deer harpist shows the left hand at the strings from the front left, and a low view from
 *   the back right shows the haunch on the seat of the stool and the puff tail.
 * - The elephant timpanist looks down 30°, as a seat of the hall looks at the back row.
 * - The penguin singer uses the default test notes: an open beak in a note, and a closed beak
 *   between two notes.
 * - The badger of the percussion has one role for each instrument.
 */
export const ROLE_VIEWS: Readonly<Record<CloseRole, RoleViews>> = ROLE_VIEW_TABLE;

function isCloseRole(name: string): name is CloseRole {
  return Object.hasOwn(ROLE_VIEWS, name);
}

export const CLOSE_ROLES: readonly CloseRole[] = Object.keys(ROLE_VIEWS).filter(isCloseRole);

const HEAD_ZOOM = 3;

const HEAD_ELEVATION = 10;

const HEAD_VIEWS: readonly CloseViewAngle[] = [
  { name: 'front', azimuth: 0 },
  { name: 'front-60', azimuth: 60 },
  { name: 'side', azimuth: 90 },
];

export function headViews(role: RoleViews): RoleViews {
  const rest = role.moments.find((moment) => moment.rest);
  const note = role.moments.find((moment) => !moment.rest && !moment.move && !moment.stand);
  return {
    ...role,
    views: HEAD_VIEWS,
    moments: [...(rest ? [rest] : []), ...(note ? [note] : [])],
    camera: { kind: 'body', zoom: HEAD_ZOOM, elevation: HEAD_ELEVATION, head: true },
  };
}

const CLOSE_FILL_LUX = 2;

export const NO_FILL_FLAG = '--no-fill';

export let fillLux: number = CLOSE_FILL_LUX;

export function setFillLux(lux: number): void {
  fillLux = lux;
}

export function closeViewPath(
  role: RoleViews,
  view: CloseViewAngle,
  moment: CloseMoment,
  probe: GalleryProbe | null = null,
): string {
  const camera = role.camera;
  const query = new URLSearchParams({
    page: 'species',
    only: role.recast
      ? `${role.recast.instrument}@${role.recast.species}`
      : (role.instrument ?? role.species),
    zoom: String(camera.zoom),
    azimuth: String(view.azimuth),
    elevation: String(view.elevation ?? camera.elevation),
  });
  if (camera.kind === 'body') {
    query.set('body', '');
    if (camera.head) {
      query.set('head', '');
    }
  } else {
    query.set('target', String(camera.target));
    query.set('x', String(camera.x));
    query.set('z', String(camera.z));
  }
  if (moment.rest) {
    query.set('rest', '');
  }
  if (moment.stand) {
    query.set('stand', '');
  }
  if (moment.move) {
    query.set(moment.move.kind, String(moment.move.share));
  }
  if (probe) {
    query.set('probe', probe);
  }
  query.set('fill', String(fillLux));
  return `/gallery.html?${query.toString()}`;
}

export function roleOf(name: string | undefined): CloseRole | null {
  return CLOSE_ROLES.find((role) => role === name) ?? null;
}

export function castRoleOf(
  name: string | undefined,
): { readonly role: CloseRole; readonly recast: Recast | null } | null {
  const at = name?.indexOf('@') ?? -1;
  const role = roleOf(at < 0 ? name : name?.slice(0, at));
  if (!role || at < 0 || name === undefined) {
    return role ? { role, recast: null } : null;
  }
  const found = findRole(name);
  return found?.kind === 'player' && found.recast ? { role, recast: found.recast } : null;
}
