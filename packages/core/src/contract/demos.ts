import DEMO_LIST from '../../../../demos/demos.json' with { type: 'json' };
import {
  ANTHEMS,
  ANTHEM_SITE,
  ANTHEM_SITE_NAME,
  anthemId,
  anthemLicense,
  anthemUrl,
} from './anthems.ts';
import type { AnthemCut, AnthemEntry } from './anthems.ts';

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
  /** The anthem of a file of the anthem site (`demos/anthems.json`), with no entry for a demo. */
  readonly anthem?: DemoAnthem;
}

/** The anthem facts of a demo row (design 2.8, 8.2). */
export interface DemoAnthem {
  /** The country or the body of the anthem. */
  readonly country: string;
  /** The code of the flag of `country-flags.ts` of the render package. */
  readonly flag: string;
  /** The full arrangement or the chorus cut. */
  readonly cut: AnthemCut;
  /** More words for the search of the list: the English and the native titles. */
  readonly keywords: string;
  /** The URL of the MIDI file on the anthem site. */
  readonly url: string;
}

/** One entry of `demos/demos.json`. */
interface DemoEntry extends Partial<DemoInfo> {
  /** The file name in `demos/src/` with no `.mid`. */
  readonly id: string;
}

const ENTRIES: readonly DemoEntry[] = DEMO_LIST;

/**
 * Gives the demo texts of one file of an anthem (design 8.1, 8.2). The credit names the license of
 * the arrangement, and the owner of a melody that is not in the public domain.
 *
 * @param anthem The anthem.
 * @param cut The file.
 * @returns The texts, the length, and the anthem facts.
 */
function anthemInfo(anthem: AnthemEntry, cut: AnthemCut): DemoInfo {
  const [license, licenseUrl] = anthemLicense(anthem);
  const owner = anthem.publicDomain
    ? 'The melody is in the public domain.'
    : `The melody belongs to its rights holders in ${anthem.country}, and is used as they permit.`;
  return {
    title: anthem.title,
    composer: cut === 'full' ? anthem.country : `${anthem.country}, chorus`,
    credit: `Orchestral arrangement by adjiebrotot for ${ANTHEM_SITE_NAME}, ${license}. ${owner}`,
    links: [
      { text: ANTHEM_SITE_NAME, href: `${ANTHEM_SITE}${anthem.slug}/` },
      { text: license, href: licenseUrl },
    ],
    lengthSec: cut === 'full' ? anthem.fullSec : anthem.chorusSec,
    anthem: {
      country: anthem.country,
      flag: anthem.flag,
      cut,
      keywords: anthem.keywords,
      url: anthemUrl(anthem, cut),
    },
  };
}

/** The demo texts of the files of the anthem site, by their hash ids. */
const ANTHEM_DEMOS: readonly (readonly [string, DemoInfo])[] = ANTHEMS.flatMap((anthem) =>
  (['full', 'chorus'] as const).map((cut): readonly [string, DemoInfo] => [
    anthemId(anthem, cut),
    anthemInfo(anthem, cut),
  ]),
);

/**
 * The hash ids of the demos of `demos/demos.json`, which the site serves from `demos/src/`
 * (design 8.3). The tools that read a demo file use this list.
 */
export const SITE_DEMO_IDS: readonly string[] = ENTRIES.map((entry) => entry.id);

/**
 * The hash ids of the demos: the demos of `demos/demos.json`, then the full arrangement and the
 * chorus cut of each anthem of `demos/anthems.json` (design 8.2). The first one is the default
 * demo. The list can be empty: then the first screen asks for a MIDI file.
 */
export const DEMO_IDS: readonly string[] = [...SITE_DEMO_IDS, ...ANTHEM_DEMOS.map(([id]) => id)];

/** The hash id of one demo: the name of its file in `demos/src/` with no `.mid`. */
export type DemoId = string;

/** The default demo: the first demo of the list, or `null` with no demo. */
export const DEFAULT_DEMO: DemoId | null = DEMO_IDS[0] ?? null;

/** The texts and the length of each demo, from `demos/demos.json` and `demos/anthems.json`. */
export const DEMOS: Readonly<Record<DemoId, DemoInfo>> = Object.fromEntries([
  ...ENTRIES.map((entry) => {
    const info: DemoInfo = {
      title: entry.title ?? entry.id,
      composer: entry.composer ?? '',
      credit: entry.credit ?? '',
      lengthSec: entry.lengthSec ?? 0,
    };
    return [entry.id, entry.links ? { ...info, links: entry.links } : info];
  }),
  ...ANTHEM_DEMOS,
]);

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
