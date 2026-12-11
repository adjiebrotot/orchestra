import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';

export type ViewSide = 'front' | 'side' | 'back';

export interface ViewGroup {
  readonly species: SpeciesId;
  readonly instrument: InstrumentId;
  readonly stand: boolean;
  readonly podium: boolean;
  /** In CSS pixels, in the order front, side, and back. */
  readonly centers: readonly [number, number, number];
}

/** The vertical coordinates are in CSS pixels. */
interface ViewRow {
  readonly title: string;
  readonly titleTop: number;
  readonly floor: number;
  readonly top: number;
  readonly labelTop: number;
  readonly groups: readonly ViewGroup[];
}

/** In CSS pixels. */
export const VIEWS_PAGE_SIZE = 1024;

/**
 * The body light of the views page, in three.js units (design 7.1). A cool fill (`#c8d4ff`) made
 * the shaded white fur blue-gray, so the fill is warm.
 */
export const VIEW_LIGHT = {
  exposure: 1.15,
  keyColor: '#ffd0a0',
  key: 2.6,
  skyColor: '#fff4e8',
  groundColor: '#6a5a4a',
  fill: 1.6,
  rimColor: '#ffffff',
  rim: 1.5,
} as const;

export const VIEW_ELEVATION_DEG = 8;

/** The rows of the views page, in 1024 × 1024 px (design 7.1). */
export const VIEW_ROWS: readonly ViewRow[] = [
  {
    title: 'RABBITS',
    titleTop: 36,
    floor: 295,
    top: 76,
    labelTop: 312,
    groups: [
      {
        species: 'rabbit',
        instrument: 'violin',
        stand: false,
        podium: false,
        centers: [103, 273, 421],
      },
      {
        species: 'rabbit',
        instrument: 'clarinet',
        stand: false,
        podium: false,
        centers: [593, 742, 924],
      },
    ],
  },
  {
    title: 'FOXES',
    titleTop: 358,
    floor: 602,
    top: 399,
    labelTop: 626,
    groups: [
      {
        species: 'fox-red',
        instrument: 'violin',
        stand: false,
        podium: false,
        centers: [103, 273, 421],
      },
      {
        species: 'fox-red',
        instrument: 'clarinet',
        stand: true,
        podium: false,
        centers: [593, 742, 920],
      },
    ],
  },
  {
    title: 'OTHER ANIMALS',
    titleTop: 671,
    floor: 906,
    top: 722,
    labelTop: 929,
    groups: [
      {
        species: 'wolf',
        instrument: 'clarinet',
        stand: false,
        podium: false,
        centers: [75, 175, 275],
      },
      {
        species: 'bear',
        instrument: 'baton',
        stand: false,
        podium: true,
        centers: [403, 520, 634],
      },
      {
        species: 'dog',
        instrument: 'cello',
        stand: false,
        podium: false,
        centers: [752, 866, 970],
      },
    ],
  },
];

/** The rows of `/views.html?page=bears`, as `orchestra-latest.png` (design 7.1). */
export const BEAR_VIEW_ROWS: readonly ViewRow[] = [
  {
    title: 'POLAR BEAR',
    titleTop: 20,
    floor: 300,
    top: 60,
    labelTop: 312,
    groups: [
      {
        species: 'polar-bear',
        instrument: 'piano',
        stand: false,
        podium: false,
        centers: [150, 500, 860],
      },
    ],
  },
  {
    title: 'BEAR',
    titleTop: 345,
    floor: 620,
    top: 385,
    labelTop: 632,
    groups: [
      {
        species: 'bear',
        instrument: 'baton',
        stand: false,
        podium: true,
        centers: [200, 500, 800],
      },
    ],
  },
  {
    title: 'PANDA',
    titleTop: 665,
    floor: 940,
    top: 705,
    labelTop: 952,
    groups: [
      {
        species: 'panda',
        instrument: 'trombone',
        stand: false,
        podium: false,
        centers: [200, 500, 800],
      },
    ],
  },
];

interface ViewPage {
  readonly rows: readonly ViewRow[];
  readonly poseDemo: DemoId;
}

/** The pages of the views page (design 7.1). The demo of the bears has a piano and trombones. */
const VIEW_PAGES = {
  animals: { rows: VIEW_ROWS, poseDemo: 'beethoven-9' },
  bears: { rows: BEAR_VIEW_ROWS, poseDemo: 'boulanger-matin' },
} as const satisfies Readonly<Record<string, ViewPage>>;

export function viewPageOf(query: string): ViewPage {
  const name = new URLSearchParams(query).get('page');
  return name === 'bears' ? VIEW_PAGES.bears : VIEW_PAGES.animals;
}

/**
 * Gives the turn around y, in radians. A model faces -z, the camera looks along -z, and the side
 * view shows the right side of the model.
 */
export function viewTurn(view: ViewSide): number {
  switch (view) {
    case 'front':
      return Math.PI;
    case 'side':
      return -Math.PI / 2;
    case 'back':
      return 0;
    default: {
      const unhandled: never = view;
      throw new Error(`The view "${String(unhandled)}" is not known.`);
    }
  }
}
