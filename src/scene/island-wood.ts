import type { Rgb } from '@pawchestra/core/models/mesh.ts';

/**
 * The wood of the sunny island (design 4.5, venues): timber with no finish that the sun and the
 * salt weathered, as the boards of a pier. The values are in meters, and the colors are linear.
 */
export const ISLAND_WOOD = {
  /**
   * The tint of wood that the sun bleached, as a factor of its brightness: a pale warm gray. The
   * bleach takes the orange out of the brown.
   */
  bleach: [1.24, 1.0, 0.8],
  /** The largest share of the bleached color in a board. */
  bleachShare: 0.46,
  /** The part of the light that the open furrows of the grain lose. */
  furrow: 0.34,
  /** The part of the light that a board loses at its edge, where it is worn, damp, and dirty. */
  edge: 0.34,
  /** The half width of a check, a thin split along the grain. */
  check: 0.0014,
  /** The radius of the head of a nail. */
  nail: 0.0055,
  /** The color of the head of a nail: dark iron with rust. */
  nailColor: [0.022, 0.014, 0.01],
  /** The distance from one joist under the planks of the pier and the walk to the next. */
  joist: 0.5,
} as const satisfies Record<string, number | Rgb>;

const BLEACH = `vec3(${ISLAND_WOOD.bleach.map((value) => value.toFixed(3)).join(', ')})`;
const NAIL_COLOR = `vec3(${ISLAND_WOOD.nailColor.map((value) => value.toFixed(3)).join(', ')})`;
const NAIL = ISLAND_WOOD.nail.toFixed(4);

/**
 * The GLSL of the wood of the sunny island (design 4.5, venues, {@link ISLAND_WOOD}): the color of
 * a board of dry, weathered timber, and its nails. The near parts (`NEAR_FRAGMENT` of
 * `scene/island-shaders.ts`) and the deck of the stage (`scene/island-stage.ts`) share it, so the
 * pier, the walk, the steps, the posts, and the deck have one wood. It needs `noise()` and
 * `hash2()` of `NOISE_GLSL`. Each pattern fades to its mean where it is smaller than a pixel, so
 * it does not shimmer.
 */
export const ISLAND_WOOD_GLSL = /* glsl */ `
// The share of a pattern of a size, in meters, that shows at a pixel of the width px.
float woodShow(float px, float size) {
  return 1.0 - smoothstep(0.6 * size, 2.0 * size, px);
}

// The color of a board of weathered wood. color: its base color, with or without its light. at:
// the place along the grain (x) and across it (y), in meters. edge: the distance from the nearer
// edge of the board, in meters. id: a number of the board from 0 to 1.
vec3 weatheredWood(vec3 color, vec2 at, float edge, float id) {
  // The patterns are long along the grain, so a pixel hides them by its width across the grain.
  float px = max(fwidth(at.y), 0.05 * fwidth(at.x)) + 1e-5;
  vec2 q = at + vec2(37.0, 11.0) * id;
  // The lines of the grain bend a little across the board.
  q.y += 0.016 * (noise(vec2(q.x * 0.9, q.y * 6.0)) - 0.5);
  // Large patches that the sun bleached, and long stains.
  float patches = noise(vec2(q.x * 0.5, q.y * 4.0) + 5.0);
  float stains = noise(vec2(q.x * 1.9, q.y * 12.0));
  // The growth rings, the open furrows between the fibers, and the pores.
  float rings = noise(vec2(q.x * 1.1, q.y * 52.0));
  float fibers = noise(vec2(q.x * 4.5, q.y * 165.0));
  float pores = noise(vec2(q.x * 14.0, q.y * 480.0));
  float showRings = woodShow(px, 0.019);
  float showFibers = woodShow(px, 0.006);
  float showPores = woodShow(px, 0.002);
  float furrow = mix(0.3, smoothstep(0.5, 0.82, fibers), showFibers);
  furrow = mix(furrow, furrow * (0.55 + 0.9 * pores), showPores);
  // A check: a thin dark split along the grain, with pointed ends, in some cells of the board.
  vec2 cell = vec2(q.x / 0.42, q.y / 0.045);
  vec2 cellAt = floor(cell);
  vec2 inCell = fract(cell);
  float reach = 0.18 + 0.3 * hash2(cellAt + 3.1);
  float along = (inCell.x - 0.5) / reach;
  float taper = max(1.0 - along * along, 0.0);
  float off = abs(inCell.y - 0.3 - 0.4 * hash2(cellAt + 7.7) - 0.05 * sin(cell.x * 5.0)) * 0.045;
  float width = ${ISLAND_WOOD.check.toFixed(4)} * taper;
  float check = step(0.66, hash2(cellAt + 1.3)) * (1.0 - smoothstep(width, width + px, off)) * clamp(width / px, 0.0, 1.0);
  // The edge of the board: worn, damp, and dark, with an uneven width.
  float worn = (1.0 - smoothstep(0.0, 0.012 + 0.022 * stains, edge)) * woodShow(px, 0.03);
  // The bleach of the sun: on the patches and on the ridges of the rings, and not at the edge.
  float bleach = clamp(0.25 + 0.75 * patches + 0.5 * (rings - 0.5) * showRings - 0.35 * furrow * showFibers, 0.0, 1.0) * (1.0 - worn);
  float brightness = dot(color, vec3(0.3, 0.52, 0.18));
  vec3 wood = mix(color, brightness * ${BLEACH}, ${ISLAND_WOOD.bleachShare.toFixed(2)} * bleach);
  float tone = (0.8 + 0.25 * stains + 0.15 * fract(id * 13.7))
    * (1.0 + 0.36 * (rings - 0.5) * showRings)
    * (1.0 - ${ISLAND_WOOD.furrow.toFixed(2)} * furrow)
    * (1.0 - ${ISLAND_WOOD.edge.toFixed(2)} * worn)
    * (1.0 - 0.6 * check);
  return wood * tone;
}

// The color of a board with a nail: a dark head, and a stain of rust that runs along the grain.
// offset: the place of the point from the middle of the nail, along the grain (x) and across it
// (y), in meters.
vec3 woodNail(vec3 color, vec2 offset) {
  float px = max(fwidth(offset.x), fwidth(offset.y)) + 1e-5;
  float distance = length(offset);
  float head = (1.0 - smoothstep(${NAIL} - px, ${NAIL} + px, distance)) * clamp(${NAIL} / (px * 1.5), 0.0, 1.0);
  float stain = (1.0 - smoothstep(0.004, 0.03, length(offset * vec2(0.3, 1.0)))) * woodShow(px, 0.012);
  return mix(color * (1.0 - 0.3 * stain), ${NAIL_COLOR}, 0.85 * head);
}
`;
