import { HALL_CREDIT, KONZERTHAUS_CREDIT } from '@pawchestra/audio/hall-credit.ts';
import { SOUNDFONT_CREDITS } from '@pawchestra/audio/soundfont-info.ts';
import { DEMO_IDS, demoInfo } from '@pawchestra/core/contract/demos.ts';
import type { CreditLink, DemoId, DemoInfo } from '@pawchestra/core/contract/demos.ts';

export const CREDITS_TEXT = 'Credits';

export const CLOSE_CREDITS_LABEL = 'Close the credits';

export const LICENSES_TEXT = 'Third-party licenses';

/** Written by `tools/site/src/licenses.ts` (design 7.3). */
export const LICENSES_FILE = 'third-party-licenses.txt';

export interface SoundCredit {
  readonly title: string;
  readonly credit: string;
  readonly links: readonly CreditLink[];
}

export interface PieceCredit {
  readonly title: string;
  readonly composer: string;
  readonly credit: string;
  readonly links?: readonly CreditLink[];
}

export const AUTHOR_TEXT = 'Based on Pawchestra, created by';

/** The author of Pawchestra, on the title card of the credits dialog (design 2.8). */
export const AUTHOR_LINK: CreditLink = {
  text: 'Xueqiao (Joe) Xu',
  href: 'https://github.com/qiao',
};

export const COPYRIGHT_TEXT = `© 2026 ${AUTHOR_LINK.text}`;

export const NOW_PLAYING_LABEL = 'Now playing';

export const SOUNDS_LABEL = 'Sounds';

export const OTHER_PIECES_LABEL = 'Other pieces';

/**
 * The site serves both hall impulse responses, so both rows show with each mix preset (design
 * 2.8, 6.8).
 */
export const HALL_REVERB_CREDITS: readonly SoundCredit[] = [
  { title: 'Hall reverb', asset: HALL_CREDIT },
  { title: 'Cinematic hall reverb', asset: KONZERTHAUS_CREDIT },
].map(({ title, asset }) => ({
  title,
  credit: asset.attribution,
  links: [
    { text: 'Source', href: asset.sourceUrl },
    { text: asset.license, href: asset.licenseUrl },
  ],
}));

/** The credits of the SoundFont (design 2.8, 6.2, 7.3). */
export const SOUND_CREDITS: readonly SoundCredit[] = SOUNDFONT_CREDITS.map((credit) => ({
  title: credit.name,
  credit: `${credit.author}, ${credit.license}.`,
  links: [{ text: 'Source', href: credit.url }],
}));

interface CreditTexts {
  readonly current: PieceCredit | null;
  readonly otherDemos: readonly PieceCredit[];
}

/** Gives the texts of the credits dialog (design 2.8, 7.3, 8.1). */
export function creditTexts(current: DemoId | null): CreditTexts {
  return {
    current: current ? pieceCredit(current) : null,
    otherDemos: DEMO_IDS.filter((id) => id !== current).map(pieceCredit),
  };
}

function pieceCredit(id: DemoId): PieceCredit {
  const demo: DemoInfo = demoInfo(id);
  const piece = { title: demo.title, composer: demo.composer, credit: demo.credit };
  if (demo.links) {
    return { ...piece, links: demo.links };
  }
  return piece;
}

export function licensesUrl(base: string): string {
  return `${base}${LICENSES_FILE}`;
}
