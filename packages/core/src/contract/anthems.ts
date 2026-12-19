import ANTHEM_LIST from '../../../../demos/anthems.json' with { type: 'json' };

/**
 * One entry of `demos/anthems.json` (design 8.2), which `tools/site/src/import-anthems.ts` writes
 * from a checkout of the anthem repository.
 */
export interface AnthemEntry {
  /** The folder of the anthem on the anthem site, such as `united-states`. */
  readonly slug: string;
  /** The country or the body of the anthem, as a list shows it. */
  readonly country: string;
  /** The title of the anthem, such as "The Star-Spangled Banner". */
  readonly title: string;
  /** The English title and the native titles, for the search of the list. */
  readonly keywords: string;
  /** The code of the flag of `country-flags.ts` of the render package. */
  readonly flag: string;
  /** The start of the file names, such as `the-star-spangled-banner`. */
  readonly file: string;
  /** The length of the full arrangement in whole seconds. */
  readonly fullSec: number;
  /** The length of the chorus cut in whole seconds. */
  readonly chorusSec: number;
  /** True when the melody is in the public domain, false when its owner holds it. */
  readonly publicDomain: boolean;
}

/** The two files of each anthem: the full arrangement and the chorus cut. */
export type AnthemCut = 'full' | 'chorus';

/** The site of the anthem repository, which serves each MIDI file. */
export const ANTHEM_SITE = 'https://anthem.adjiebrotots.com/';

/** The name of the anthem site in the credits. */
export const ANTHEM_SITE_NAME = 'Anthem Madness';

/** The anthems, in the order of the country names. */
export const ANTHEMS: readonly AnthemEntry[] = ANTHEM_LIST;

/**
 * Gives the hash id of one file of an anthem, such as `anthem-united-states-chorus`.
 *
 * @param anthem The anthem.
 * @param cut The file.
 * @returns The id.
 */
export function anthemId(anthem: AnthemEntry, cut: AnthemCut): string {
  return cut === 'full' ? `anthem-${anthem.slug}` : `anthem-${anthem.slug}-chorus`;
}

/**
 * Gives the URL of one MIDI file of an anthem on the anthem site.
 *
 * @param anthem The anthem.
 * @param cut The file.
 * @returns The URL.
 */
export function anthemUrl(anthem: AnthemEntry, cut: AnthemCut): string {
  const suffix = cut === 'full' ? 'orchestra' : 'orchestra-chorus';
  return `${ANTHEM_SITE}${anthem.slug}/${anthem.file}-${suffix}.mid`;
}

/**
 * Gives the license of the arrangement of an anthem: CC BY-SA 4.0 for a melody in the public
 * domain, and CC BY 4.0 for a melody that its owner holds (the rule of the anthem site).
 *
 * @param anthem The anthem.
 * @returns The name and the URL of the license.
 */
export function anthemLicense(anthem: AnthemEntry): readonly [string, string] {
  return anthem.publicDomain
    ? ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/']
    : ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'];
}
