import { srgb } from './mesh.ts';
import type { Rgb } from './mesh.ts';
import type { SpeciesId } from './species.ts';

/** In sRGB hex (design 4.5, species colors). */
export interface SpeciesColors {
  readonly fur: string;
  readonly belly: string;
  readonly accent: string;
}

/**
 * Design 4.5, species colors. The fur of the red fox is the fur of its old rig after the color
 * shift (`colors.shift` of `tools/mesh-rigs/fox.json` at cbc8db5e4).
 */
export const SPECIES_COLORS = {
  rabbit: { fur: '#ece6dc', belly: '#f4f0ea', accent: '#e9a7a5' },
  'fox-red': { fur: '#bd4a00', belly: '#f6eee0', accent: '#4a3324' },
  'fox-tan': { fur: '#c9a273', belly: '#e6d3b5', accent: '#9a7148' },
  wolf: { fur: '#bab2aa', belly: '#f0ece4', accent: '#8a807a' },
  elephant: { fur: '#a8a198', belly: '#b9b2a8', accent: '#b9a39a' },
  bear: { fur: '#93603a', belly: '#9c6a44', accent: '#c9a07a' },
  cat: { fur: '#8d9298', belly: '#e2ddd4', accent: '#5f646a' },
  hippo: { fur: '#8f7d83', belly: '#b8a3a6', accent: '#6f5f66' },
  deer: { fur: '#a8774c', belly: '#e5d3b8', accent: '#3a2a20' },
  panda: { fur: '#e9e5dc', belly: '#e9e5dc', accent: '#24211e' },
  mouse: { fur: '#9a8b7e', belly: '#c9bcae', accent: '#d6a59a' },
  beaver: { fur: '#6a4630', belly: '#8c6a52', accent: '#3e2e26' },
  dog: { fur: '#e6dfd1', belly: '#f3eee4', accent: '#a0643a' },
  monkey: { fur: '#8a5a3a', belly: '#d9b892', accent: '#5a3a26' },
  pig: { fur: '#d99a8e', belly: '#e6b2a8', accent: '#c98276' },
  rhino: { fur: '#8e8a84', belly: '#a6a29b', accent: '#cfc6b5' },
  badger: { fur: '#7d7a76', belly: '#e6e1d8', accent: '#24211e' },
  penguin: { fur: '#1f1d1c', belly: '#ece8e0', accent: '#d98a3a' },
  'polar-bear': { fur: '#efeae0', belly: '#f6f2ea', accent: '#1a1715' },
  mannequin: { fur: '#dbccb3', belly: '#bdccdb', accent: '#d9261f' },
} as const satisfies Readonly<Record<SpeciesId, SpeciesColors>>;

/** In linear values (design 4.5, scene colors). */
export const SCENE_COLORS = {
  stageTop: srgb('#7a6359'),
  /**
   * As the chairs of `orchestra-latest.png`. The pale `#cdb27a` lit to a saturation of about 0.48
   * against 0.65 under the warm white side lights.
   */
  chair: srgb('#c47c22'),
  stand: srgb('#1e1a16'),
  /**
   * Warm gray so the desk reads as an object in a close shot. The darker `#2e2722` still looks
   * black in the shade of the desk back.
   */
  standDesk: srgb('#544840'),
  standEdge: srgb('#a08b7a'),
  sheet: srgb('#ece6d6'),
} as const satisfies Readonly<Record<string, Rgb>>;

/** In linear values (design 4.5, instrument colors). */
export const INSTRUMENT_COLORS = {
  violinWood: srgb('#7a3a20'),
  violinTop: srgb('#b0562c'),
  celloWood: srgb('#7e3f1f'),
  celloTop: srgb('#b8622e'),
  bridge: srgb('#e3c99a'),
  endPinRubber: srgb('#151312'),
  fingerboard: srgb('#1b1714'),
  /** Lighter than the ebony of the fingerboard, so that the light shows the rim and the dish. */
  chinRest: srgb('#3e2a1f'),
  shoulderRest: srgb('#3a3835'),
  bowStick: srgb('#3b2a20'),
  bowHair: srgb('#e8e2d4'),
  strings: srgb('#9a9080'),
  harpFrame: srgb('#c9965e'),
  harpBoard: srgb('#e3c491'),
  harpStrip: srgb('#6e3f20'),
  harpHole: srgb('#1a120c'),
  harpGut: srgb('#e2d2ae'),
  harpNylon: srgb('#f0eadc'),
  harpC: srgb('#b8282a'),
  harpF: srgb('#26305a'),
  /**
   * Silver-plated copper. A bronze color with the metal finish took the warm light of the hall,
   * so the 12 wires read as one red area beside the red C strings.
   */
  harpWire: srgb('#a9aaa8'),
  pianoCase: srgb('#15120f'),
  pianoPlate: srgb('#9c7a36'),
  soundboard: srgb('#5a3c22'),
  pianoStrings: srgb('#d4d0c8'),
  pianoBassStrings: srgb('#a8703f'),
  sheet: srgb('#ece6d6'),
  whiteKeys: srgb('#f2eee6'),
  blackKeys: srgb('#15120f'),
  folder: srgb('#2a2522'),
  pearl: srgb('#efe6d2'),
  reed: srgb('#d9b46a'),
  reedThread: srgb('#8a2f2a'),
  windBore: srgb('#120e0b'),
  /** The lighter brown of `bassoon` read as orange under the warm light with the varnish. */
  bassoonStain: srgb('#5c2a1c'),
  silver: srgb('#c9c6bf'),
  oboe: srgb('#2a2522'),
  clarinet: srgb('#1f1b19'),
  brass: srgb('#dcb052'),
  /**
   * As the kettles of `orchestra-latest.png`. With the lighter `#c27a44`, the bowls read as a pale
   * peach in the hall light, at about 1.7 times the luma of the reference copper.
   */
  kettle: srgb('#96502a'),
  drumShell: srgb('#8a2f2a'),
  /** With the white `#efe9dc`, the heads clipped to white in the hall light. */
  drumHead: srgb('#d4c4a6'),
  hardware: srgb('#1e1a16'),
  stick: srgb('#cdb27a'),
  malletShaft: srgb('#b8854f'),
  xylophoneBars: srgb('#b07a45'),
  xylophoneFrame: srgb('#3a2a22'),
  timpaniBlack: srgb('#191614'),
  drumHoop: srgb('#3e1714'),
  cymbalGroove: srgb('#c89d4c'),
  leather: srgb('#4b2e1c'),
  felt: srgb('#ece4d2'),
  yarn: srgb('#7a2a36'),
  malletRubber: srgb('#2c3346'),
  rosewood: srgb('#7c3a24'),
  baton: srgb('#ece6d6'),
} as const satisfies Readonly<Record<string, Rgb>>;
