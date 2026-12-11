import DEMO_LIST from '../../../../demos/demos.json' with { type: 'json' };

/** A link of the credits dialog (design 2.8). */
export interface CreditLink {
  readonly text: string;
  readonly href: string;
}

/** Design 8.2. */
export interface DemoInfo {
  /** The title of the piece at the top left of the page and in the demo list. */
  readonly title: string;
  readonly composer: string;
  /** The credit line of the credits dialog. '' for none. */
  readonly credit: string;
  /** The links after the credit line, for example the source and the license of a CC BY file. */
  readonly links?: readonly CreditLink[];
  /** The song length in whole seconds. `tools/site/src/patch-demos.ts` fills it in. */
  readonly lengthSec: number;
}

/** One entry of `demos/demos.json`. */
interface DemoEntry extends Partial<DemoInfo> {
  /** The file name in `demos/src/` with no `.mid`. */
  readonly id: string;
}

const ENTRIES: readonly DemoEntry[] = DEMO_LIST;

/**
 * The hash ids of the demos, in the order of `demos/demos.json`. The first one is the default
 * demo. The list can be empty: then the first screen asks for a MIDI file.
 */
export const DEMO_IDS: readonly string[] = ENTRIES.map((entry) => entry.id);

/** The hash id of one demo: the name of its file in `demos/src/` with no `.mid`. */
export type DemoId = string;

/** The default demo: the first demo of the list, or `null` with no demo. */
export const DEFAULT_DEMO: DemoId | null = DEMO_IDS[0] ?? null;

/** The texts and the length of each demo, from `demos/demos.json`. */
export const DEMOS: Readonly<Record<DemoId, DemoInfo>> = Object.fromEntries(
  ENTRIES.map((entry) => {
    const info: DemoInfo = {
      title: entry.title ?? entry.id,
      composer: entry.composer ?? '',
      credit: entry.credit ?? '',
      lengthSec: entry.lengthSec ?? 0,
    };
    return [entry.id, entry.links ? { ...info, links: entry.links } : info];
  }),
);

/**
 * Gives the texts of a demo, or plain texts from its id when `demos/demos.json` has no entry.
 *
 * @param id The demo.
 * @returns The texts and the length.
 */
export function demoInfo(id: DemoId): DemoInfo {
  return DEMOS[id] ?? { title: id, composer: '', credit: '', lengthSec: 0 };
}

/**
 * The id of `perf-60.mid`, the file of the frame target (design 9.5, 9.7). Only the dev server
 * shows it, with the section size "One per part". `tools/site/src/write-perf-60.ts` writes it into
 * `apps/web/perf/`, which the build does not copy into `dist/`.
 */
export const PERF_60 = 'perf-60';

export type StageFile = DemoId;
