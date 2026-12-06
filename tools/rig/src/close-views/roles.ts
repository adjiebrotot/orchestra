/**
 * The role table of the close views: the views and the moments of each role, the head views,
 * the fill light, and the gallery path of a view.
 */
import type { GalleryMove, GalleryProbe } from '@pawchestra/web/gallery/items.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import type { Recast } from '@pawchestra/core/pose/test-scene.ts';
import { findRole } from '../fold-probe.ts';

/** One view of a close view: the turn of the gallery camera around the animal. */
export interface CloseViewAngle {
  /** The name of the view in the file names and the labels, such as `front` or `keys`. */
  readonly name: string;
  /**
   * The turn of the camera to the right side of the animal, in degrees. Around a body, 0 is the
   * front of the animal. Around a line, 0 is the +z side of the gallery.
   */
  readonly azimuth: number;
  /** The angle of the camera above the floor, in degrees, in place of the angle of the role. */
  readonly elevation?: number;
}

/**
 * One moment of a close view: a time of the gallery time slider in the test notes of the role,
 * the rest pose of design 5.2, or a point of the lift or of the lowering between them.
 */
export interface CloseMoment {
  /** The name of the moment in the file names and the labels. */
  readonly name: string;
  /** The time of the slider, in seconds. The rest pose ignores it. */
  readonly time: number;
  /** True for the rest pose: the arms hang, or the paws rest on the knees. */
  readonly rest: boolean;
  /** True for a player who stands as a soloist (the gallery query `stand`, design 4.5). */
  readonly stand?: boolean;
  /**
   * A point of the lift or of the lowering of the instruments at the time of the slider (the
   * gallery query `lift` or `lower`, design 7.1), or none for the playing pose or the rest pose.
   */
  readonly move?: GalleryMove;
}

/**
 * Gives the moments of the lift and of the lowering of a role (design 5.2), halfway through each
 * move: `lift50` and `lower50`. The slider stays at the time of the first moment of the role, so
 * that the lift goes from the rest pose to that moment, and the lowering goes back.
 *
 * @param time The time of the first moment of the role, in seconds.
 * @returns The two moments.
 */
function halfMoves(time: number): CloseMoment[] {
  return [
    { name: 'lift50', time, rest: false, move: { kind: 'lift', share: 0.5 } },
    { name: 'lower50', time, rest: false, move: { kind: 'lower', share: 0.5 } },
  ];
}

/** The four views of most roles: the front, the left side, the right side, and the back. */
const FOUR_VIEWS: readonly CloseViewAngle[] = [
  { name: 'front', azimuth: 0 },
  { name: 'left', azimuth: -90 },
  { name: 'right', azimuth: 90 },
  { name: 'back', azimuth: 180 },
];

/**
 * Gives the moments of a bowed role: the frog and the tip of a whole bow, a string crossing, the
 * rest pose, the half moves at the frog ({@link halfMoves}), and the standing soloist at the frog.
 *
 * @param stand True to add the standing soloist. A cellist and a bassist do not stand.
 * @returns The moments, in the order of the rows of the grid.
 */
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

/**
 * Gives the moments of a wind role: a long note, a time between two phrases, the rest pose, the
 * half moves at the note ({@link halfMoves}), and the standing soloist at the note.
 *
 * @param stand True to add the standing soloist. A tubist always stands.
 * @returns The moments, in the order of the rows of the grid.
 */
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

/**
 * The camera of a close view around the body of the animal (the query `body`). The box of the
 * body gives the vertical line, the target, and the distance at the zoom 1. A new role needs no
 * other value.
 */
export interface BodyCamera {
  /** The kind of the camera. */
  readonly kind: 'body';
  /** The zoom of the camera, 1 or more: 1 shows the whole body. */
  readonly zoom: number;
  /** The angle of the camera above the floor, in degrees. */
  readonly elevation: number;
  /**
   * True to look at the middle of the head (the gallery query `head`). The box of the body still
   * gives the distance at the zoom 1.
   */
  readonly head?: true;
}

/** The camera of a close view around a fixed vertical line of the gallery (`closeView()`). */
export interface LineCamera {
  /** The kind of the camera. */
  readonly kind: 'line';
  /** The zoom of the camera, 1 or more. */
  readonly zoom: number;
  /** The height of the point that the camera looks at, in meters. */
  readonly target: number;
  /** The angle of the camera above the floor, in degrees. */
  readonly elevation: number;
  /** The x of the vertical line around which the camera turns, in meters. */
  readonly x: number;
  /** The z of the vertical line around which the camera turns, in meters. */
  readonly z: number;
}

/** The point at which a line camera looks (`--aim`), in meters. */
export interface LineAim {
  /** The x of the vertical line around which the camera turns. */
  readonly x: number;
  /** The z of the vertical line around which the camera turns. */
  readonly z: number;
  /** The height of the point that the camera looks at. */
  readonly target: number;
}

/** The close view of one role of the gallery. */
export interface RoleViews {
  /** The species of the role, which the query `only` selects. */
  readonly species: SpeciesId;
  /**
   * The instrument of the role, which the query `only` selects in place of the species, for a
   * species that plays several instruments, as the badger of the percussion. The gallery then
   * shows one animal.
   */
  readonly instrument?: InstrumentId;
  /** The views, one column of the grid each. */
  readonly views: readonly CloseViewAngle[];
  /** The moments, one row of the grid each. */
  readonly moments: readonly CloseMoment[];
  /** The camera of the close views. */
  readonly camera: BodyCamera | LineCamera;
  /** The test notes of the gallery for the moments, or none for the default test notes. */
  readonly notes: string | null;
  /**
   * The recast of a recast role `<role>@<species>` (`findRole()` of `tools/rig/src/fold-probe.ts`): the
   * query `only` selects the recast name `<instrument>@<species>` of the gallery. None for a
   * role of the cast.
   */
  readonly recast?: Recast;
}

/**
 * A role with a close view: the bear conductor, the polar bear pianist, the deer harpist, the
 * rabbit violinist, the red fox violinist, the cat violist, the dog cellist, the hippo bassist,
 * the tan fox flutist, the panda trombonist, the mouse oboist, the elephant timpanist, the beaver
 * bassoonist, the pig hornist, the wolf clarinetist, the monkey trumpeter, the rhino tubist, the
 * penguin singer, or the badger bass drummer, snare drummer, cymbalist, percussionist, or
 * xylophonist.
 */
export type CloseRole = keyof typeof ROLE_VIEW_TABLE;

/** The close views of each role, before the type of {@link ROLE_VIEWS} widens them. */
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
    // A wide chord splits into C3 E3 G3 for the left paw and C5 E5 G5 for the right paw, then
    // A2 C3 E3 and A4 C5 E5 (design 5.3). Then the left paw plays the lowest keys, A0 C1 E1, and
    // the right paw the highest keys, E7 G7 C8, while the left paw plays C3 E3.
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
      // The column and the strings hide the left hand in the front view. This view from the front
      // left shows it at the strings.
      { name: 'strings', azimuth: -45 },
      // This low view from the back right shows the haunch and the puff tail on the seat.
      { name: 'seat', azimuth: 135, elevation: 10 },
    ],
    moments: [
      { name: 'chord', time: 0.49, rest: false },
      { name: 'pluck', time: 0.6, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.49),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A chord of C3 and G3 in the left hand and C5 and E5 in the right hand, then A2 and E3 with A4
    // and C5 (design 5.3).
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
    // A whole down-bow on A4, then a string crossing from G3 to E5.
    notes: ['0.5 2 A4', '3 0.25 G3', '3.25 0.25 E5', '3.5 0.25 G3'].join('\n'),
  },
  'fox-violinist': {
    species: 'fox-red',
    views: FOUR_VIEWS,
    moments: bowedMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // The test notes of the violinist.
    notes: ['0.5 2 A4', '3 0.25 G3', '3.25 0.25 E5', '3.5 0.25 G3'].join('\n'),
  },
  violist: {
    species: 'cat',
    views: FOUR_VIEWS,
    moments: bowedMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A whole down-bow on A4, then a string crossing from C3 to A4.
    notes: ['0.5 2 A4', '3 0.25 C3', '3.25 0.25 A4', '3.5 0.25 C3'].join('\n'),
  },
  cellist: {
    species: 'dog',
    views: FOUR_VIEWS,
    moments: bowedMoments(false),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A whole down-bow on A3, then a string crossing from C2 to A3.
    notes: ['0.5 2 A3', '3 0.25 C2', '3.25 0.25 A3', '3.5 0.25 C2'].join('\n'),
  },
  bassist: {
    species: 'hippo',
    views: FOUR_VIEWS,
    moments: bowedMoments(false),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A whole down-bow on G2, then a string crossing from E1 to G2.
    notes: ['0.5 2 G2', '3 0.25 E1', '3.25 0.25 G2', '3.5 0.25 E1'].join('\n'),
  },
  flutist: {
    species: 'fox-tan',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A long A5, a rest, then a short phrase with the right paw fingers closed (C5) and open (C6).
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
    // B♭2 in the first position, then E2 in the seventh, the end of the reach of the slide.
    notes: ['0.5 1 Bb2', '1.5 1 E2'].join('\n'),
  },
  oboist: {
    species: 'mouse',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A long A4, a rest, then a short phrase with the right paw fingers closed (D4) and open (C6).
    notes: ['0.5 1 A4', '2 0.25 D4', '2.25 0.25 C6', '2.5 0.25 E5'].join('\n'),
  },
  timpanist: {
    species: 'elephant',
    views: FOUR_VIEWS,
    moments: [
      { name: 'left', time: 0.5, rest: false },
      { name: 'between', time: 1, rest: false },
      // The top of the lift of the right mallet, 0.125 s before its strike (`STRIKE_MOTION`).
      { name: 'up', time: 1.375, rest: false },
      { name: 'right', time: 1.5, rest: false },
      // The left paw on its head, in the rest after the first note (`FingersDamp`).
      { name: 'muffle', time: 1.2, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 30 },
    // A2 on the second kettle, at the left of the trunk, then C3 on the third kettle, at its
    // right: each note takes the hand on its side (design 5.3). The gallery shows four kettles.
    notes: ['0.5 0.5 A2', '1.5 0.5 C3', '2.5 0.5 A2', '3.5 0.5 C3'].join('\n'),
  },
  bassoonist: {
    species: 'beaver',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A long B♭2, a rest, then a short phrase with the right paw fingers closed (D3) and open (F4).
    notes: ['0.5 1 Bb2', '2 0.25 D3', '2.25 0.25 F4', '2.5 0.25 C3'].join('\n'),
  },
  hornist: {
    species: 'pig',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A long open F3 (the written C4), a rest, then a short phrase: G3 with the first valve, an
    // open C4, and E4 with the second valve (design 5.3).
    notes: ['0.5 1 F3', '2 0.25 G3', '2.25 0.25 C4', '2.5 0.25 E4'].join('\n'),
  },
  clarinetist: {
    species: 'wolf',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A long G4, a rest, then a short phrase with the right paw fingers closed (D4) and open (C6).
    notes: ['0.5 1 G4', '2 0.25 D4', '2.25 0.25 C6', '2.5 0.25 E5'].join('\n'),
  },
  trumpeter: {
    species: 'monkey',
    views: FOUR_VIEWS,
    moments: windMoments(true),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A long open B♭3 (the written C4), a rest, then a short phrase: E♭4 with the first valve, an
    // open F4, and G4 with the first and the second valve (design 5.3).
    notes: ['0.5 1 Bb3', '2 0.25 Eb4', '2.25 0.25 F4', '2.5 0.25 G4'].join('\n'),
  },
  tubist: {
    species: 'rhino',
    views: FOUR_VIEWS,
    moments: windMoments(false),
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // A long open B♭1, a rest, then a short phrase: E♭2 with the first valve, an open F2, and G2
    // with the first and the second valve (design 5.3).
    notes: ['0.5 1 Bb1', '2 0.25 Eb2', '2.25 0.25 F2', '2.5 0.25 G2'].join('\n'),
  },
  singer: {
    species: 'penguin',
    views: FOUR_VIEWS,
    // The default test notes sound from 0 s to 2.5 s and from 3 s to 4 s, so the beak is open at
    // 1.75 s and closed at 2.75 s (`CHOIR_VIEWS` of `tools/measure/src/choir-check.ts`).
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
      // The free left paw on the far head, in the rest after the first note (`PalmDamp`).
      { name: 'muffle', time: 1.2, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // Three strikes of the bass drum (key 36) with the beater in the right paw, each with a rest
    // after it.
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
    // Four strikes of the snare drum (key 38) with the paws in turn, then one more.
    notes: ['0.5 0.25 38', '0.75 0.25 38', '1 0.25 38', '1.25 0.25 38', '2 0.5 38'].join('\n'),
  },
  cymbalist: {
    species: 'badger',
    instrument: 'cymbals',
    views: FOUR_VIEWS,
    moments: [
      { name: 'strike', time: 0.5, rest: false },
      // The cymbal rings after the strike.
      { name: 'ring', time: 1.2, rest: false },
      // After the end of the note, a paw stops the ring: the free paw at the rim of a suspended
      // cymbal (`EdgeDamp`), or the hand cymbals at the chest (`ChestDamp`).
      { name: 'muffle', time: 1.7, rest: false },
      { name: 'rest', time: 0, rest: true },
      ...halfMoves(0.5),
    ],
    camera: { kind: 'body', zoom: 1, elevation: 20 },
    // Two notes of the cymbals (key 49), each with a rest after it.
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
    // The triangle (key 81) in the left paw, then the tambourine (key 54) on the trap table.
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
    // The lowest bar (C5), the highest bar (F7), and the lowest and the highest sharp bar.
    notes: ['0.5 0.25 C5', '0.75 0.25 F7', '1 0.25 C#5', '1.25 0.25 D#7'].join('\n'),
  },
} satisfies Readonly<Record<string, RoleViews>>;

/**
 * The close views of the roles (design 7.1):
 *
 * - The conductor: the front, the right side, and the back, which the default view of the stage
 *   shows (design 2.5), at the four beats of the first bar of the default test notes (4/4 at 120
 *   BPM), between two beats, and in the rest pose. The conductor keeps its fixed line.
 * - The pianist: the front, both sides, the back, and the left paw on the keys. The moments are
 *   a chord of three keys in each hand, a time between two chords, the lowest keys, the highest
 *   keys, and the rest pose. The camera turns around the body. It looks down 35°, over the case
 *   of the piano in the front view. The view of the keys is low from the left, 15° to the front.
 * - The deer harpist on its stool: the front, both sides, the back, and the left hand at the
 *   strings from the front left. The moments are a chord of two strings in each hand just before
 *   the pluck, the time after the pluck, the rest pose, and halfway through the lift and the
 *   lowering at the chord. The side views, the back view, and a low view from the back right also
 *   show the haunch on the seat of the stool and the puff tail.
 * - The violinist: the front, both sides, and the back. The moments are the frog and the tip of a
 *   whole bow on the A string, a string crossing from the G string to the E string, the rest
 *   pose, halfway through the lift and the lowering at the frog ({@link halfMoves}), and the
 *   standing soloist at the frog.
 * - The red fox violinist of the second violins: the views and the moments of the violinist. The
 *   side views and the back view also show the tail, which goes back over the seat and through
 *   the open back of the chair.
 * - The cat violist of the violas: the views and the moments of the violinist, with a whole
 *   down-bow on the A string and a string crossing from the C string to the A string.
 * - The dog cellist of the cellos: the front, both sides, and the back. The moments are the frog
 *   and the tip of a whole down-bow on the A string, a string crossing from the C string to the A
 *   string, the rest pose, and halfway through the lift and the lowering at the frog. A cellist
 *   does not stand.
 * - The hippo bassist of the contrabasses, who stands: the views and the moments of the cellist,
 *   with a whole down-bow on the G string and a string crossing from the E string to the G
 *   string.
 * - The tan fox flutist: the front, both sides, and the back. The moments are a long note, a time
 *   between two phrases, the rest pose, halfway through the lift and the lowering at the note,
 *   and the standing soloist at the note.
 * - The panda trombonist: the front, both sides, and the back. The moments are a note in the
 *   first position, a note in the seventh position at the end of the reach of the slide, the rest
 *   pose, halfway through the lift and the lowering at the first note, and the standing soloist.
 * - The mouse oboist: the views and the moments of the flutist. The side views and the back view
 *   also show the long tail, which goes back from the haunch and lies on the floor behind the
 *   mouse, which has no chair.
 * - The elephant timpanist, who stands: the front, both sides, and the back. The moments are a
 *   strike of the left mallet on the front kettle at the left of the trunk, a strike of the right
 *   mallet on the front kettle at its right, a time between two strikes, the top of the lift
 *   of the right mallet before its strike, the rest pose, and halfway through the lift and the
 *   lowering at the first strike. The camera looks down 30°, as a seat of the hall looks at the
 *   back row.
 * - The beaver bassoonist: the views and the moments of the flutist. The side views and the back
 *   view also show the broad tail, which goes back from the haunch and lies on the floor behind
 *   the beaver, which has no chair.
 * - The pig hornist: the views and the moments of the flutist. The left paw presses the valves
 *   in the phrase, and the right paw stays in the bell.
 * - The wolf clarinetist: the views and the moments of the flutist. The side views and the back
 *   view also show the bushy tail, which goes back over the seat and hangs down behind it.
 * - The monkey trumpeter: the views and the moments of the flutist. The right paw presses the
 *   valves in the phrase. The side views and the back view also show the long tail, which goes
 *   back and down to its curl on the floor behind the monkey, which has no chair.
 * - The rhino tubist, who stands: the views and the moments of the flutist, with no standing
 *   soloist, because each tubist stands. The right paw presses the valves in the phrase. The side
 *   views and the back view also show the thin tail, which hangs down behind the haunch.
 * - The penguin singer of the choir, who stands on its riser: the front, both sides, and the back.
 *   The moments are an open beak in a note, a closed beak between two notes, and the rest pose,
 *   with the default test notes. The flippers hold the folder in each moment.
 * - The badger of the percussion, who stands: one role for each instrument, with the front, both
 *   sides, and the back. The moments are a strike of each hand, a time between two strikes, a
 *   muffle in a rest, the rest pose, and halfway through the lift and the lowering at the first
 *   strike.
 *   The bass drummer strikes with the beater in the right paw, the snare drummer and the
 *   xylophonist alternate their paws, the percussionist strikes the triangle in its left paw and
 *   then the tambourine, and the xylophonist strikes the lowest and the highest bars.
 *
 * A new role gives its species, its views, its moments, and its test notes, with the camera
 * `{ kind: 'body', zoom: 1, elevation }`.
 */
export const ROLE_VIEWS: Readonly<Record<CloseRole, RoleViews>> = ROLE_VIEW_TABLE;

/**
 * Tells if a name is a role with a close view.
 *
 * @param name The name.
 * @returns True for a key of {@link ROLE_VIEWS}.
 */
function isCloseRole(name: string): name is CloseRole {
  return Object.hasOwn(ROLE_VIEWS, name);
}

/** The roles with a close view, in the order of {@link ROLE_VIEWS} and of the usage text. */
export const CLOSE_ROLES: readonly CloseRole[] = Object.keys(ROLE_VIEWS).filter(isCloseRole);

/** The zoom of the face crops of `--target head`, from the distance that shows the whole body. */
const HEAD_ZOOM = 3;

/** The angle of the camera of the face crops above the floor, in degrees. */
const HEAD_ELEVATION = 10;

/** The views of the face crops of `--target head`: the front, 60° to the right, and the side. */
const HEAD_VIEWS: readonly CloseViewAngle[] = [
  { name: 'front', azimuth: 0 },
  { name: 'front-60', azimuth: 60 },
  { name: 'side', azimuth: 90 },
];

/**
 * Gives the face crops of a role (`--target head`): the views of {@link HEAD_VIEWS}, at the rest
 * pose and at the first moment of a note (no lift, no lowering, and seated), with the camera
 * around the body at the zoom {@link HEAD_ZOOM}, aimed at the middle of the head.
 *
 * @param role The close view of the role.
 * @returns The close view of the face crops.
 */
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

/**
 * The illuminance of the light from the camera of each close view (the gallery query `fill`), in
 * lux: about a third of the key light (`KEY_LIGHT.illuminance` 5.8), so that the side of a body
 * away from the key light shows its form. Each check screenshot has a fill light. A commit with no
 * query `fill` renders with no fill.
 */
const CLOSE_FILL_LUX = 2;

/**
 * The flag that renders each close view with no fill light (design 9.8): the fill of
 * {@link CLOSE_FILL_LUX} goes to 0. The gallery keeps its own light (design 7.1), so a frame of the
 * mode `play` with `--at` shows the light of the app.
 */
export const NO_FILL_FLAG = '--no-fill';

/** The fill light of the close views of this run, in lux ({@link NO_FILL_FLAG}). */
export let fillLux: number = CLOSE_FILL_LUX;

/**
 * Sets the fill light of the close views of this run. The entry calls it for
 * {@link NO_FILL_FLAG}, because a module that imports `fillLux` cannot assign it.
 *
 * @param lux The illuminance of the fill light, in lux.
 */
export function setFillLux(lux: number): void {
  fillLux = lux;
}

/**
 * Gives the path of the gallery page of a view and a moment: the animal of a role alone with its
 * instrument, close, at the camera of the view.
 *
 * @param role The role.
 * @param view The view.
 * @param moment The moment.
 * @param probe The probe of the body (the gallery query `probe`), or `null` for none.
 * @returns The path and the query, from the root of the site.
 */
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

/**
 * Gives the role of a name of the command line.
 *
 * @param name The name.
 * @returns The role, or `null` for a name that is not a role.
 */
export function roleOf(name: string | undefined): CloseRole | null {
  return CLOSE_ROLES.find((role) => role === name) ?? null;
}

/**
 * Reads a role of the command line that can be a recast role `<role>@<species>`, such as
 * `violinist@wolf` (`findRole()` of `tools/rig/src/fold-probe.ts`).
 *
 * @param name The name.
 * @returns The role and its recast, or `null` for a name that is not a role.
 * @throws Error if the recast names an unknown species or the own species of the role.
 */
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
