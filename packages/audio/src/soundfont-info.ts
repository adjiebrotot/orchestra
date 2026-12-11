/**
 * The headroom of the SoundFont in dB (design 6.2). The presets from the sample libraries match
 * the levels of GeneralUser GS with no gain above 0 dB, so all presets play this much below
 * GeneralUser GS. The output chain adds this gain to keep the loudness of GeneralUser GS.
 */
export const SOUNDFONT_HEADROOM_DB = 6.5;

/** One source of the SoundFont, for the credits panel (design 2.8). */
interface SoundFontCredit {
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly url: string;
}

/** In the order of the credits panel (design 2.8, 6.2). */
export const SOUNDFONT_CREDITS: readonly SoundFontCredit[] = [
  {
    name: 'GeneralUser GS 2.0.3',
    author: 'S. Christian Collins',
    license: 'GeneralUser GS License v2.0',
    url: 'https://www.schristiancollins.com/generaluser.php',
  },
  {
    name: 'VSCO 2: Community Edition',
    author: 'Versilian Studios (Sam Gossner) and Ivy Audio (Simon Dalzell)',
    license: 'CC0',
    url: 'https://vis.versilstudios.net/vsco-community.html',
  },
  {
    name: 'Versilian Community Sample Library',
    author: 'Versilian Studios',
    license: 'CC0',
    url: 'https://github.com/sgossner/VCSL',
  },
];
