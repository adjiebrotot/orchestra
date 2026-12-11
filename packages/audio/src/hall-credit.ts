/** The credit of a file that the site serves under a license that asks for a credit. */
export interface AssetCredit {
  readonly text: string;
  /** The end of the credit line after the name of the file. */
  readonly attribution: string;
  readonly sourceUrl: string;
  readonly license: string;
  readonly licenseUrl: string;
}

const HALL_ATTRIBUTION =
  "St Paul's Hall, University of Huddersfield, from the 360° BRIR and FOA database by Bogdan " +
  'Ioan Bacila and Hyunkook Lee (Applied Psychoacoustics Lab, University of Huddersfield), CC BY ' +
  '4.0. Changed: decoded to stereo, direct sound removed, shortened.';

/**
 * The credit of `assets/hall/st-pauls-hall-c8m.wav` (design 2.8, 6.8, 7.3). This module has no
 * imports, so the UI can read it at a small cost.
 */
export const HALL_CREDIT: AssetCredit = {
  text: `Hall reverb: impulse response of ${HALL_ATTRIBUTION}`,
  attribution: HALL_ATTRIBUTION,
  sourceUrl: 'https://doi.org/10.5281/zenodo.2641166',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
};

const KONZERTHAUS_ATTRIBUTION =
  'the Konzerthaus of the Detmold University of Music, from the Open Database of Spatial Room ' +
  'Impulse Responses at Detmold University of Music by Sebastià V. Amengual Garí, Banu Sahin, ' +
  'Dusty Eddy, and Malte Kob (Detmold University of Music), CC BY 4.0. Changed: decoded to ' +
  'stereo, direct sound removed, shortened.';

/** The credit of `assets/hall/detmold-konzerthaus-r2.wav` (design 2.8, 6.8, 7.3). */
export const KONZERTHAUS_CREDIT: AssetCredit = {
  text: `Cinematic hall reverb: impulse response of ${KONZERTHAUS_ATTRIBUTION}`,
  attribution: KONZERTHAUS_ATTRIBUTION,
  sourceUrl: 'https://doi.org/10.5281/zenodo.4116247',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
};
