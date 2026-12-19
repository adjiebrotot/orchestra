/**
 * The built-in country flags of the stage dressing (design 4.5, backdrop). Each flag draws on a
 * canvas at any aspect, so a banner of any aspect ratio shows a flag with round discs and true
 * stars: the stripes stretch with the box, and the emblems keep their form.
 */

/** A 2D context of a canvas. */
type Context = CanvasRenderingContext2D;

/** Draws a flag in the box (0, 0)–(w, h), with the hoist at the left. */
type FlagDrawer = (context: Context, w: number, h: number) => void;

/**
 * Fills horizontal bands of the same height, from the top.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 * @param colors The colors of the bands.
 */
function bands(context: Context, w: number, h: number, colors: readonly string[]): void {
  for (const [i, color] of colors.entries()) {
    context.fillStyle = color;
    context.fillRect(0, (i * h) / colors.length, w, h / colors.length + 1);
  }
}

/**
 * Fills vertical bands of the same width, from the hoist.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 * @param colors The colors of the bands.
 */
function pales(context: Context, w: number, h: number, colors: readonly string[]): void {
  for (const [i, color] of colors.entries()) {
    context.fillStyle = color;
    context.fillRect((i * w) / colors.length, 0, w / colors.length + 1, h);
  }
}

/**
 * Fills a star.
 *
 * @param context The context.
 * @param x The x of the center.
 * @param y The y of the center.
 * @param radius The outer radius.
 * @param color The color.
 * @param points The number of points.
 * @param turn The turn of the first point from the top, in radians.
 */
function star(
  context: Context,
  x: number,
  y: number,
  radius: number,
  color: string,
  points = 5,
  turn = 0,
): void {
  const inner = radius * (points === 5 ? 0.382 : 0.45);
  context.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? radius : inner;
    const a = turn + (i * Math.PI) / points;
    context.lineTo(x + r * Math.sin(a), y - r * Math.cos(a));
  }
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

/**
 * Fills horizontal bands of different heights, from the top.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 * @param parts The color and the relative height of each band.
 */
function stripes(
  context: Context,
  w: number,
  h: number,
  parts: readonly (readonly [string, number])[],
): void {
  const total = parts.reduce((sum, [, weight]) => sum + weight, 0);
  let y = 0;
  for (const [color, weight] of parts) {
    context.fillStyle = color;
    context.fillRect(0, (y * h) / total, w, (weight * h) / total + 1);
    y += weight;
  }
}

/**
 * Fills a disc.
 *
 * @param context The context.
 * @param x The x of the center.
 * @param y The y of the center.
 * @param radius The radius.
 * @param color The color.
 */
function disc(context: Context, x: number, y: number, radius: number, color: string): void {
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

/**
 * Fills a polygon.
 *
 * @param context The context.
 * @param color The color.
 * @param points The corners.
 */
function polygon(
  context: Context,
  color: string,
  points: readonly (readonly [number, number])[],
): void {
  context.fillStyle = color;
  context.beginPath();
  for (const [x, y] of points) {
    context.lineTo(x, y);
  }
  context.closePath();
  context.fill();
}

/**
 * Strokes a line.
 *
 * @param context The context.
 * @param color The color.
 * @param width The line width.
 * @param points The points of the line.
 */
function stroke(
  context: Context,
  color: string,
  width: number,
  points: readonly (readonly [number, number])[],
): void {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.beginPath();
  for (const [x, y] of points) {
    context.lineTo(x, y);
  }
  context.stroke();
}

/**
 * Draws a Nordic cross flag.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 * @param field The color of the field.
 * @param crosses The color and the width (a fraction of the height) of each cross, outer first.
 * @param at The center of the upright bar, as a fraction of the width.
 */
function nordic(
  context: Context,
  w: number,
  h: number,
  field: string,
  crosses: readonly (readonly [string, number])[],
  at: number,
): void {
  context.fillStyle = field;
  context.fillRect(0, 0, w, h);
  for (const [color, width] of crosses) {
    context.fillStyle = color;
    context.fillRect(at * w - (width * h) / 2, 0, width * h, h);
    context.fillRect(0, h / 2 - (width * h) / 2, w, width * h);
  }
}

/**
 * Draws a flag with a serrated white band at the hoist, as Bahrain and Qatar.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 * @param color The color of the fly.
 * @param points The number of white points.
 * @param base The width of the white band, as a fraction of the width.
 * @param tip The x of the points, as a fraction of the width.
 */
function serrated(
  context: Context,
  w: number,
  h: number,
  color: string,
  points: number,
  base: number,
  tip: number,
): void {
  context.fillStyle = color;
  context.fillRect(0, 0, w, h);
  const edge: [number, number][] = [[0, 0]];
  for (let i = 0; i < points; i++) {
    edge.push([base * w, (i * h) / points], [tip * w, ((i + 0.5) * h) / points]);
  }
  edge.push([base * w, h], [0, h]);
  polygon(context, '#ffffff', edge);
}

/**
 * Draws a crescent that opens to the fly.
 *
 * @param context The context.
 * @param x The x of the center of the outer disc.
 * @param y The y of the center.
 * @param radius The radius of the outer disc.
 * @param color The color of the crescent.
 * @param field The color of the field behind it.
 */
function crescent(
  context: Context,
  x: number,
  y: number,
  radius: number,
  color: string,
  field: string,
): void {
  disc(context, x, y, radius, color);
  disc(context, x + 0.25 * radius, y, 0.8 * radius, field);
}

/**
 * Draws the Union Jack in the box (0, 0)–(w, h).
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function unionJack(context: Context, w: number, h: number): void {
  context.save();
  context.beginPath();
  context.rect(0, 0, w, h);
  context.clip();
  context.fillStyle = '#012169';
  context.fillRect(0, 0, w, h);
  const line = (width: number, color: string, ax: number, ay: number, bx: number, by: number) => {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(ax, ay);
    context.lineTo(bx, by);
    context.stroke();
  };
  line(h / 5, '#ffffff', 0, 0, w, h);
  line(h / 5, '#ffffff', w, 0, 0, h);
  line(h / 15, '#c8102e', 0, 0, w, h);
  line(h / 15, '#c8102e', w, 0, 0, h);
  line(h / 3, '#ffffff', w / 2, 0, w / 2, h);
  line(h / 3, '#ffffff', 0, h / 2, w, h / 2);
  line(h / 5, '#c8102e', w / 2, 0, w / 2, h);
  line(h / 5, '#c8102e', 0, h / 2, w, h / 2);
  context.restore();
}

/** The width of the raster of a flag artwork, in pixels. */
const ART_WIDTH = 2048;

/** The rasters of the loaded flag artworks, by the code of the flag. */
const ART = new Map<string, HTMLCanvasElement>();

/** The loads of the flag artworks that run or ended, by the code of the flag. */
const ART_LOADS = new Map<string, Promise<void>>();

/** The keyed crops of the artworks, by the code, the box, and the key colors. */
const KEYED = new Map<string, HTMLCanvasElement>();

/**
 * Gives a loader of the URL of each flag artwork of Wikimedia Commons and flag-icons (`assets/flags/`), by its
 * path relative to this module. Each file is an asset of a lazy chunk of Vite, so the first
 * download holds none of them (design 7.2).
 *
 * @returns The loaders.
 */
function artUrls(): Record<string, () => Promise<string>> {
  return import.meta.glob<string>('../../../assets/flags/*.svg', {
    query: '?url',
    import: 'default',
  });
}

/**
 * Gives the loader of the artwork of a flag.
 *
 * @param code The code of the flag.
 * @returns The loader, or `undefined` for a flag with no artwork.
 */
function artUrl(code: string): (() => Promise<string>) | undefined {
  return artUrls()[`../../../assets/flags/${code}.svg`];
}

/**
 * Tells if a flag shows all its artwork: it has none, or the artwork is loaded.
 *
 * @param code The code of the flag.
 * @returns True when a drawing of the flag is final.
 */
export function flagArtReady(code: string): boolean {
  return ART.has(code) || !artUrl(code);
}

/**
 * Loads the artworks of flags. A flag with no artwork or a failed load draws with no emblem.
 *
 * @param codes The codes of the flags.
 * @returns A promise that settles when each load ends.
 */
export async function loadFlagArt(codes: Iterable<string>): Promise<void> {
  const loads: Promise<void>[] = [];
  for (const code of codes) {
    const url = artUrl(code);
    if (!url) {
      continue;
    }
    let load = ART_LOADS.get(code);
    if (!load) {
      load = (async () => {
        const image = new Image();
        image.src = await url();
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = ART_WIDTH;
        canvas.height = Math.round((ART_WIDTH * image.naturalHeight) / image.naturalWidth);
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
        ART.set(code, canvas);
      })().catch(() => {
        // The flag keeps its field with no emblem.
      });
      ART_LOADS.set(code, load);
    }
    loads.push(load);
  }
  await Promise.all(loads);
}

/** A part of a flag artwork: the left, top, right, and bottom, as fractions of the flag. */
type ArtBox = readonly [number, number, number, number];

/**
 * Gives the source rectangle of a part of an artwork, in pixels.
 *
 * @param art The raster of the artwork.
 * @param box The part.
 * @returns The x, the y, the width, and the height.
 */
function sourceRect(art: HTMLCanvasElement, box: ArtBox): [number, number, number, number] {
  const [x0, y0, x1, y1] = box;
  return [x0 * art.width, y0 * art.height, (x1 - x0) * art.width, (y1 - y0) * art.height];
}

/**
 * Gives a part of an artwork in which the background colors that touch its edge are clear, so
 * that the part shows over any field.
 *
 * @param code The code of the flag.
 * @param art The raster of the artwork.
 * @param box The part.
 * @param keys The background colors, as `#rrggbb`.
 * @returns The part as a canvas.
 */
function keyedPart(
  code: string,
  art: HTMLCanvasElement,
  box: ArtBox,
  keys: readonly string[],
): HTMLCanvasElement {
  const id = `${code}:${box.join(',')}:${keys.join(',')}`;
  const cached = KEYED.get(id);
  if (cached) {
    return cached;
  }
  const [sx, sy, sw, sh] = sourceRect(art, box);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw));
  canvas.height = Math.max(1, Math.round(sh));
  const context = canvas.getContext('2d');
  if (context) {
    context.drawImage(art, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const data = image.data;
    const rgb = keys.map((key) => [1, 3, 5].map((i) => Number.parseInt(key.slice(i, i + 2), 16)));
    const near = (i: number): boolean =>
      rgb.some(
        ([r = 0, g = 0, b = 0]) =>
          Math.abs((data[i] ?? 0) - r) +
            Math.abs((data[i + 1] ?? 0) - g) +
            Math.abs((data[i + 2] ?? 0) - b) <
          90,
      );
    const { width, height } = canvas;
    const seen = new Uint8Array(width * height);
    const stack: number[] = [];
    for (let x = 0; x < width; x++) {
      stack.push(x, x + (height - 1) * width);
    }
    for (let y = 0; y < height; y++) {
      stack.push(y * width, y * width + width - 1);
    }
    while (stack.length > 0) {
      const p = stack.pop() ?? 0;
      if (seen[p] || !near(p * 4)) {
        continue;
      }
      seen[p] = 1;
      data[p * 4 + 3] = 0;
      const x = p % width;
      if (x > 0) {
        stack.push(p - 1);
      }
      if (x < width - 1) {
        stack.push(p + 1);
      }
      if (p >= width) {
        stack.push(p - width);
      }
      if (p < width * (height - 1)) {
        stack.push(p + width);
      }
    }
    context.putImageData(image, 0, 0);
  }
  KEYED.set(id, canvas);
  return canvas;
}

/** How a part of an artwork shows. */
interface PartOptions {
  /** Clips the part to the ellipse in its box, for a disc. */
  readonly round?: boolean;
  /** Clears the background colors that touch the edge of the part, as `#rrggbb`. */
  readonly keys?: readonly string[];
  /** Turns the part a quarter turn clockwise (1) or counterclockwise (-1). */
  readonly turn?: 1 | -1;
}

/**
 * Draws a part of the artwork of a flag upright, with its own aspect, centered on a point. A flag
 * whose artwork is not loaded draws nothing.
 *
 * @param context The context.
 * @param code The code of the flag.
 * @param box The part, as fractions of the flag.
 * @param x The x of the center.
 * @param y The y of the center.
 * @param width The width of the part as drawn, before a turn.
 * @param options How the part shows.
 */
function part(
  context: Context,
  code: string,
  box: ArtBox,
  x: number,
  y: number,
  width: number,
  options: PartOptions = {},
): void {
  const art = ART.get(code);
  if (!art) {
    return;
  }
  const [sx, sy, sw, sh] = sourceRect(art, box);
  const height = (width * sh) / sw;
  context.save();
  context.translate(x, y);
  if (options.turn) {
    context.rotate((options.turn * Math.PI) / 2);
  }
  if (options.round) {
    context.beginPath();
    context.ellipse(0, 0, width / 2, height / 2, 0, 0, Math.PI * 2);
    context.clip();
  }
  if (options.keys) {
    context.drawImage(
      keyedPart(code, art, box, options.keys),
      -width / 2,
      -height / 2,
      width,
      height,
    );
  } else {
    context.drawImage(art, sx, sy, sw, sh, -width / 2, -height / 2, width, height);
  }
  context.restore();
}

/**
 * Gives the width of a part of an artwork that fits in a box, with its own aspect.
 *
 * @param code The code of the flag.
 * @param box The part, as fractions of the flag.
 * @param maxWidth The largest width.
 * @param maxHeight The largest height.
 * @returns The width.
 */
function fitWidth(code: string, box: ArtBox, maxWidth: number, maxHeight: number): number {
  const art = ART.get(code);
  if (!art) {
    return maxWidth;
  }
  const [, , sw, sh] = sourceRect(art, box);
  return Math.min(maxWidth, (maxHeight * sw) / sh);
}

/**
 * Draws a flag turned for a vertical banner: the hoist at the top and the top edge at the left,
 * as a flag that hangs with its reverse side to the viewer.
 *
 * @param context The context.
 * @param w The width of the banner.
 * @param h The height of the banner.
 * @param draw The drawer of the flag.
 */
function flipped(context: Context, w: number, h: number, draw: FlagDrawer): void {
  context.save();
  context.transform(0, 1, 1, 0, 0, 0);
  draw(context, h, w);
  context.restore();
}

/** Gives the point on the canvas of a point of the flag, as the flag shows. */
type Place = (x: number, y: number) => readonly [number, number];

/**
 * Draws the marks of a flag that stay upright on a vertical banner, such as an emblem, a text,
 * or a star. The marks give each point in the frame of the flag (`w` from the hoist to the fly,
 * `h` across), and `at` moves the point onto the canvas.
 */
type Marks = (context: Context, w: number, h: number, turned: boolean, at: Place) => void;

/**
 * Gives the drawer of a flag and the drawer of its vertical banner. The banner turns the field
 * as {@link flipped}, and the marks stay upright at the turned points.
 *
 * @param field The drawer of the field: the stripes and the shapes that turn with the flag.
 * @param marks The marks that stay upright.
 * @returns The drawer of the flag and the drawer of the vertical banner.
 */
function withMarks(field: FlagDrawer, marks: Marks): readonly [FlagDrawer, FlagDrawer] {
  return [
    (c, w, h) => {
      field(c, w, h);
      marks(c, w, h, false, (x, y) => [x, y]);
    },
    (c, w, h) => {
      flipped(c, w, h, field);
      marks(c, h, w, true, (x, y) => [y, x]);
    },
  ];
}

/**
 * Fills an upright star at a point of the flag.
 *
 * @param context The context.
 * @param at The place of the points of the flag.
 * @param x The x of the center on the flag.
 * @param y The y of the center on the flag.
 * @param radius The outer radius.
 * @param color The color.
 * @param points The number of points.
 */
function upStar(
  context: Context,
  at: Place,
  x: number,
  y: number,
  radius: number,
  color: string,
  points = 5,
): void {
  const [px, py] = at(x, y);
  star(context, px, py, radius, color, points);
}

/**
 * Draws a part of an artwork upright at a point of the flag.
 *
 * @param context The context.
 * @param at The place of the points of the flag.
 * @param code The code of the flag.
 * @param box The part, as fractions of the flag.
 * @param x The x of the center on the flag.
 * @param y The y of the center on the flag.
 * @param width The width of the part as drawn.
 * @param options How the part shows.
 */
function upPart(
  context: Context,
  at: Place,
  code: string,
  box: ArtBox,
  x: number,
  y: number,
  width: number,
  options: PartOptions = {},
): void {
  const [px, py] = at(x, y);
  part(context, code, box, px, py, width, options);
}

/**
 * Gives the width of an upright part that fits in a box of the flag. On a vertical banner the
 * width of the part goes across the flag, and its height goes along the flag.
 *
 * @param code The code of the flag.
 * @param box The part, as fractions of the flag.
 * @param along The largest extent along the flag, from the hoist to the fly.
 * @param across The largest extent across the flag.
 * @param turned True on a vertical banner.
 * @returns The width.
 */
function fitUp(code: string, box: ArtBox, along: number, across: number, turned: boolean): number {
  return turned ? fitWidth(code, box, across, along) : fitWidth(code, box, along, across);
}

/**
 * Fills a crescent: a disc with a second disc cut out of it. The cut shows the field below, so
 * the crescent can lie across two stripes.
 *
 * @param context The context.
 * @param x The x of the center of the outer disc.
 * @param y The y of the center of the outer disc.
 * @param radius The radius of the outer disc.
 * @param cut The x, the y, and the radius of the cut disc.
 * @param color The color.
 */
function cutCrescent(
  context: Context,
  x: number,
  y: number,
  radius: number,
  cut: readonly [number, number, number],
  color: string,
): void {
  const [cx, cy, cr] = cut;
  context.save();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.clip();
  context.beginPath();
  context.rect(x - radius, y - radius, 2 * radius, 2 * radius);
  context.moveTo(cx + cr, cy);
  context.arc(cx, cy, cr, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill('evenodd');
  context.restore();
}

/**
 * Fills a triangle at the hoist, with its tip on the middle line.
 *
 * @param context The context.
 * @param h The height.
 * @param tip The x of the tip.
 * @param color The color.
 */
function hoistTriangle(context: Context, h: number, tip: number, color: string): void {
  polygon(context, color, [
    [0, 0],
    [tip, h / 2],
    [0, h],
  ]);
}

/**
 * Strokes a band from the lower hoist corner to the upper fly corner, as on the flags of the DR
 * Congo and Tanzania.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 * @param color The color.
 * @param width The width of the band, across it.
 */
function diagonalBand(context: Context, w: number, h: number, color: string, width: number): void {
  context.lineCap = 'butt';
  stroke(context, color, width, [
    [-0.25 * w, 1.25 * h],
    [1.25 * w, -0.25 * h],
  ]);
}

/**
 * Fills stripes of two colors in turn, from the top.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 * @param count The number of stripes.
 * @param first The color of the first stripe.
 * @param second The color of the second stripe.
 */
function alternate(
  context: Context,
  w: number,
  h: number,
  count: number,
  first: string,
  second: string,
): void {
  for (let i = 0; i < count; i++) {
    context.fillStyle = i % 2 === 0 ? first : second;
    context.fillRect(0, (i * h) / count, w, h / count + 1);
  }
}

/** The part of the Saudi artwork with the Shahada and the sword. */
const SA_ART: ArtBox = [0.25, 0.25, 0.75, 0.744];

/** The part of the Brazilian artwork with the globe. */
const BR_ART: ArtBox = [0.325, 0.25, 0.675, 0.75];

/** The part of the Mexican artwork with the arms. */
const MX_ART: ArtBox = [0.37, 0.295, 0.63, 0.705];

/** The part of the Cambodian artwork with the temple. */
const KH_ART: ArtBox = [0.29, 0.287, 0.71, 0.713];

/** The part of the Vatican artwork with the keys and the tiara. */
const VA_ART: ArtBox = [0.57, 0.24, 0.932, 0.775];

/** The part of the Spanish artwork with the arms. */
const ES_ART: ArtBox = [0.208, 0.295, 0.459, 0.705];

/** The part of the Bruneian artwork with the crest. */
const BN_ART: ArtBox = [0.32, 0.19, 0.68, 0.81];

/** The colors of the Bruneian field, which clear around the crest. */
const BN_KEYS = ['#f7e017', '#ffffff', '#000000'];

/** The part of the Iranian artwork with the emblem. */
const IR_ART: ArtBox = [0.424, 0.37, 0.576, 0.63];

/** One tile of the takbir of the Iranian artwork at the foot of the green stripe. */
const IR_TAKBIR_TOP: ArtBox = [8.4 / 630, 99 / 360, 64.4 / 630, 123 / 360];

/** One tile of the takbir of the Iranian artwork at the top of the red stripe. */
const IR_TAKBIR_FOOT: ArtBox = [8.4 / 630, 237 / 360, 64.4 / 630, 262 / 360];

/** The part of the Kazakh artwork with the sun and the eagle. */
const KZ_EMBLEM: ArtBox = [0.38, 0.205, 0.7, 0.775];

/** The part of the Kazakh artwork with the ornament at the hoist. */
const KZ_ORNAMENT: ArtBox = [0.028, 0.05, 0.092, 0.95];

/** The part of the Mongolian artwork with the Soyombo. */
const MN_ART: ArtBox = [0.07, 0.095, 0.263, 0.855];

/** The part of the Argentine artwork with the Sun of May. */
const AR_ART: ArtBox = [0.408, 0.355, 0.592, 0.645];

/** The part of the Canadian artwork with the maple leaf. */
const CA_ART: ArtBox = [0.3, 0.078, 0.7, 0.928];

/** The part of the Philippine artwork with the sun. */
const PH_SUN: ArtBox = [0.048, 0.288, 0.262, 0.712];

/** The stripes of North Korea, from the top. */
const KP_STRIPES: readonly (readonly [string, number])[] = [
  ['#024fa2', 6],
  ['#ffffff', 1],
  ['#ed1c27', 22],
  ['#ffffff', 1],
  ['#024fa2', 6],
];

/** The stripes of Spain, from the top. */
const ES_STRIPES: readonly (readonly [string, number])[] = [
  ['#ad1519', 1],
  ['#fabd00', 2],
  ['#ad1519', 1],
];

/** The bands of Venezuela, from the top. */
const VE_BANDS = ['#ffcc00', '#00247d', '#cf142b'];

/** The bands of Argentina, from the top. */
const AR_BANDS = ['#74acdf', '#ffffff', '#74acdf'];

/** The pales of Mexico, from the hoist. */
const MX_PALES = ['#006847', '#ffffff', '#ce1126'];

/** The pales of the Vatican City, from the hoist. */
const VA_PALES = ['#fff200', '#ffffff'];

/** The pales of Mongolia, from the hoist. */
const MN_PALES = ['#da2031', '#0066b2', '#da2031'];

/**
 * Draws the canton of Taiwan: the white sun on blue.
 *
 * @param context The context.
 * @param cw The width of the canton.
 * @param ch The height of the canton.
 */
function rocCanton(context: Context, cw: number, ch: number): void {
  context.fillStyle = '#000095';
  context.fillRect(0, 0, cw, ch);
  const s = Math.min(cw, 1.5 * ch) / 1.5;
  star(context, cw / 2, ch / 2, 0.37 * s, '#ffffff', 12);
  disc(context, cw / 2, ch / 2, 0.2 * s, '#000095');
  disc(context, cw / 2, ch / 2, 0.17 * s, '#ffffff');
}

/**
 * Draws the flag of Vietnam. The star stays upright at any aspect.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function vietnam(context: Context, w: number, h: number): void {
  context.fillStyle = '#da251d';
  context.fillRect(0, 0, w, h);
  star(context, w / 2, h / 2, 0.3 * Math.min(w, h), '#ffff00');
}

/**
 * Draws the flag of Europe. The stars stay upright at any aspect.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function europe(context: Context, w: number, h: number): void {
  context.fillStyle = '#003399';
  context.fillRect(0, 0, w, h);
  const r = Math.min(w, h) / 3;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    star(context, w / 2 + r * Math.sin(a), h / 2 - r * Math.cos(a), r / 6, '#ffcc00');
  }
}

/**
 * Draws the question mark: a black "?" in the middle of a white cloth. The mark stays upright and
 * keeps its form at any aspect.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function questionMark(context: Context, w: number, h: number): void {
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, w, h);
  const u = Math.min(w, h);
  context.font = `bold ${String(Math.round(0.8 * u))}px Georgia, 'Times New Roman', serif`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const metrics = context.measureText('?');
  const ascent = metrics.actualBoundingBoxAscent;
  const descent = metrics.actualBoundingBoxDescent;
  context.fillStyle = '#1a1a1a';
  context.fillText('?', w / 2, h / 2 + (ascent - descent) / 2);
}

/**
 * Draws the flag of ASEAN: eleven stalks of rice in a red disc. The emblem stays upright at any
 * aspect.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function asean(context: Context, w: number, h: number): void {
  context.fillStyle = '#0033a0';
  context.fillRect(0, 0, w, h);
  const u = Math.min(h, (2 * w) / 3);
  const x = w / 2;
  const y = h / 2;
  disc(context, x, y, 0.3 * u, '#ffffff');
  disc(context, x, y, 0.286 * u, '#ef3340');
  const pitch = 0.0283 * u;
  const half = 0.0102 * u;
  const top = 0.15 * u;
  context.fillStyle = '#f7e400';
  for (let i = -5; i <= 5; i++) {
    const sx = x + i * pitch;
    const waist = x + 0.47 * i * pitch;
    context.beginPath();
    context.moveTo(sx - half, y - top);
    context.lineTo(sx + half, y - top);
    context.quadraticCurveTo(sx + half, y, waist, y);
    context.quadraticCurveTo(sx + half, y, sx + half, y + top);
    context.lineTo(sx - half, y + top);
    context.quadraticCurveTo(sx - half, y, waist, y);
    context.quadraticCurveTo(sx - half, y, sx - half, y - top);
    context.fill();
  }
}

/**
 * Draws the flag of Iran. The stripes stay horizontal at any aspect, as on a vertical banner: the
 * takbir keeps the scale of the stripes, and the emblem stays upright.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function iran(context: Context, w: number, h: number): void {
  bands(context, w, h, ['#239f40', '#ffffff', '#da0000']);
  const s = h / 360;
  const tile = 56 * s;
  const count = Math.max(1, Math.floor(w / tile));
  const x0 = (w - count * tile) / 2;
  for (let i = 0; i < count; i++) {
    const x = x0 + (i + 0.5) * tile;
    part(context, 'ir', IR_TAKBIR_TOP, x, 111 * s, tile);
    part(context, 'ir', IR_TAKBIR_FOOT, x, 249.5 * s, tile);
  }
  part(context, 'ir', IR_ART, w / 2, h / 2, Math.min(95.76 * s, 0.8 * w));
}

/**
 * Draws the flag of Portugal: the artwork, or the field until it loads.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function portugal(context: Context, w: number, h: number): void {
  const art = ART.get('pt');
  if (art) {
    context.drawImage(art, 0, 0, w, h);
    return;
  }
  context.fillStyle = '#ff0000';
  context.fillRect(0, 0, w, h);
  context.fillStyle = '#006600';
  context.fillRect(0, 0, 0.4 * w, h);
}

/**
 * Draws the field of Brazil: the yellow rhombus on green.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function brazilField(context: Context, w: number, h: number): void {
  context.fillStyle = '#009440';
  context.fillRect(0, 0, w, h);
  polygon(context, '#ffcb00', [
    [0.085 * w, h / 2],
    [w / 2, 0.1214 * h],
    [0.915 * w, h / 2],
    [w / 2, 0.8786 * h],
  ]);
}

/**
 * Draws the field of Brunei: the white and black bands across the yellow.
 *
 * @param context The context.
 * @param w The width.
 * @param h The height.
 */
function bruneiField(context: Context, w: number, h: number): void {
  context.fillStyle = '#f7e017';
  context.fillRect(0, 0, w, h);
  polygon(context, '#ffffff', [
    [0, (50 / 720) * h],
    [0, (370 / 720) * h],
    [w, (520 / 720) * h],
    [w, (350 / 720) * h],
  ]);
  polygon(context, '#000000', [
    [0, (220 / 720) * h],
    [0, (370 / 720) * h],
    [w, (670 / 720) * h],
    [w, (520 / 720) * h],
  ]);
}

/*
 * The parts of the emblem artworks of flag-icons 7.5.0 (`assets/flags/`, MIT). Each file is the
 * flag-icons file with its field removed, so the emblem shows over the field that the code draws.
 * The boxes are fractions of the 4:3 artwork.
 */

/** The emblem of Afghanistan (2004–2021). */
const AF_ART: ArtBox = [0.3469, 0.2942, 0.6531, 0.7058];

/** The gear, the machete, and the star of Angola. */
const AO_ART: ArtBox = [0.2319, 0.2567, 0.5856, 0.8033];

/** The arms of Bolivia. */
const BO_ART: ArtBox = [0.375, 0.355, 0.625, 0.645];

/** The ornament of the hoist band of Belarus. */
const BY_ART: ArtBox = [0.0075, 0, 0.18, 1];

/** The arms of the Dominican Republic. */
const DO_ART: ArtBox = [0.425, 0.4, 0.575, 0.6];

/** The arms of Ecuador. */
const EC_ART: ArtBox = [0.2612, 0.1142, 0.7388, 0.8908];

/** The Eagle of Saladin of Egypt. */
const EG_ART: ArtBox = [0.4125, 0.3417, 0.5875, 0.6583];

/** The blue disc with the star of Ethiopia. */
const ET_ART: ArtBox = [0.3169, 0.3067, 0.6344, 0.73];

/** The red dragon of Wales. */
const WLS_ART: ArtBox = [0.0956, 0.1458, 0.8944, 0.8333];

/** The arms of Guatemala. */
const GT_ART: ArtBox = [0.3663, 0.3442, 0.6338, 0.655];

/** The arms of Croatia with the crown of five shields. */
const HR_ART: ArtBox = [0.325, 0.1383, 0.675, 0.7592];

/** The arms of Haiti on their white panel. */
const HT_ART: ArtBox = [0.3812, 0.3742, 0.6188, 0.6258];

/** The takbir of Iraq. */
const IQ_ART: ArtBox = [0.2775, 0.4025, 0.7256, 0.6];

/** The Maasai shield and the two spears of Kenya. */
const KE_ART: ArtBox = [0.345, 0.1417, 0.655, 0.8075];

/** The cedar of Lebanon. */
const LB_ART: ArtBox = [0.2994, 0.2533, 0.7119, 0.7517];

/** The maroon panel of Sri Lanka: the lion and the four bo leaves. */
const LK_ART: ArtBox = [0.3583, 0.0556, 0.9625, 0.9444];

/** The rising sun of Malawi. */
const MW_ART: ArtBox = [0.2019, 0.0183, 0.7981, 0.3217];

/** The star, the book, the hoe, and the rifle of Mozambique. */
const MZ_ART: ArtBox = [0.0944, 0.3425, 0.3369, 0.6508];

/** The two pennants of Nepal with their border. */
const NP_ART: ArtBox = [0, 0, 0.6131, 1];

/** The emblem of Oman: the khanjar and the two swords. */
const OM_ART: ArtBox = [0.0325, 0.0367, 0.2244, 0.2958];

/** The seal of Paraguay. */
const PY_ART: ArtBox = [0.4025, 0.37, 0.5975, 0.63];

/** The arms of Serbia. */
const RS_ART: ArtBox = [0.2106, 0.0833, 0.4925, 0.8342];

/** The white disc with the crowned crane of Uganda. */
const UG_ART: ArtBox = [0.3825, 0.3433, 0.6175, 0.6567];

/** The Sun of May of Uruguay. */
const UY_ART: ArtBox = [0.0494, 0.0658, 0.3669, 0.4892];

/** The African fish eagle of Zambia. */
const ZM_ART: ArtBox = [0.6094, 0.0858, 0.9925, 0.3075];

/** The Zimbabwe Bird. */
const ZW_ART: ArtBox = [0.1319, 0.3375, 0.2806, 0.6058];

/** The stripes of Kenya: black, white, red, white, green. */
const KE_STRIPES: readonly (readonly [string, number])[] = [
  ['#000000', 6],
  ['#ffffff', 1],
  ['#bb0000', 6],
  ['#ffffff', 1],
  ['#006600', 6],
];

/** The stripes of South Sudan: black, white, red, white, green. */
const SS_STRIPES: readonly (readonly [string, number])[] = [
  ['#000000', 6],
  ['#ffffff', 1],
  ['#da121a', 6],
  ['#ffffff', 1],
  ['#078930', 6],
];

/** The stripes of Mozambique: green, white, black, white, yellow. */
const MZ_STRIPES: readonly (readonly [string, number])[] = [
  ['#007168', 6],
  ['#ffffff', 0.6],
  ['#000000', 6],
  ['#ffffff', 0.6],
  ['#fce100', 6],
];

/** The stripes of Uzbekistan: blue, red, white, red, green. */
const UZ_STRIPES: readonly (readonly [string, number])[] = [
  ['#0099b5', 10],
  ['#ce1126', 0.6],
  ['#ffffff', 8.8],
  ['#ce1126', 0.6],
  ['#1eb53a', 10],
];

/** The stripes of Zimbabwe, from the top. */
const ZW_BANDS = ['#006400', '#ffd200', '#d40000', '#000000', '#d40000', '#ffd200', '#006400'];

/** The rings of the Olympic flag: the color and the center, in parts of the height. */
const OLYMPIC_RINGS: readonly (readonly [string, number, number])[] = [
  ['#0081c8', -0.3125, -0.073],
  ['#fcb131', -0.156, 0.073],
  ['#000000', 0, -0.073],
  ['#00a651', 0.156, 0.073],
  ['#ee334e', 0.3125, -0.073],
];

/**
 * Draws the field of Algeria with its crescent and star, which turn with the flag on a vertical
 * banner, as the crescent and star of Turkey do.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function algeria(c: Context, w: number, h: number): void {
  pales(c, w, h, ['#006233', '#ffffff']);
  const x = w / 2;
  cutCrescent(c, x, h / 2, 0.25 * h, [x + 0.0625 * h, h / 2, 0.2 * h], '#d21034');
  star(c, x + 0.12 * h, h / 2, 0.105 * h, '#d21034', 5, -Math.PI / 2);
}

/**
 * Draws the flag of Pakistan. Its rules hang a vertical flag with the white part at the top, and
 * the crescent and star turn with the flag.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function pakistan(c: Context, w: number, h: number): void {
  pales(c, w, h, ['#ffffff', '#01411c', '#01411c', '#01411c']);
  const x = (5 * w) / 8;
  const y = h / 2;
  const d = Math.SQRT1_2;
  cutCrescent(c, x, y, 0.3 * h, [x + 0.11 * h * d, y - 0.11 * h * d, 0.275 * h], '#ffffff');
  star(c, x + 0.2 * h * d, y - 0.2 * h * d, 0.1 * h, '#ffffff', 5, Math.PI / 4 + Math.PI / 5);
}

/**
 * Draws the flag of Tunisia. The crescent and star turn with the flag on a vertical banner.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function tunisia(c: Context, w: number, h: number): void {
  c.fillStyle = '#e70013';
  c.fillRect(0, 0, w, h);
  const x = w / 2;
  const y = h / 2;
  disc(c, x, y, 0.25 * h, '#ffffff');
  cutCrescent(c, x, y, 0.1875 * h, [x + 0.047 * h, y, 0.15 * h], '#e70013');
  star(c, x + 0.035 * h, y, 0.09 * h, '#e70013', 5, -Math.PI / 2);
}

/**
 * Draws the flag of Azerbaijan. The crescent and star turn with the flag on a vertical banner.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function azerbaijan(c: Context, w: number, h: number): void {
  bands(c, w, h, ['#00b5e2', '#ef3340', '#509e2f']);
  const x = w / 2 - 0.03 * h;
  cutCrescent(c, x, h / 2, 0.15 * h, [x + 0.037 * h, h / 2, 0.125 * h], '#ffffff');
  star(c, x + 0.105 * h, h / 2, 0.065 * h, '#ffffff', 8);
}

/**
 * Draws the flag of Uzbekistan. The crescent and the twelve stars are one group, which turns
 * with the flag on a vertical banner.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function uzbekistan(c: Context, w: number, h: number): void {
  stripes(c, w, h, UZ_STRIPES);
  const y = h / 6;
  cutCrescent(c, 0.155 * h, y, 0.11 * h, [0.185 * h, y, 0.09 * h], '#ffffff');
  for (const [row, count] of [
    [0, 3],
    [1, 4],
    [2, 5],
  ] as const) {
    for (let i = 0; i < count; i++) {
      star(c, (0.65 - 0.085 * i) * h, (0.08 + 0.085 * row) * h, 0.03 * h, '#ffffff');
    }
  }
}

/**
 * Draws the flag of Kuwait.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function kuwait(c: Context, w: number, h: number): void {
  bands(c, w, h, ['#007a3d', '#ffffff', '#ce1126']);
  const x = Math.min(w / 4, h / 2);
  polygon(c, '#000000', [
    [0, 0],
    [x, h / 3],
    [x, (2 * h) / 3],
    [0, h],
  ]);
}

/**
 * Draws the field of Belarus with the ornament at the hoist. The ornament is the same after a
 * quarter turn and a mirror, so it turns with the flag on a vertical banner.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function belarus(c: Context, w: number, h: number): void {
  c.fillStyle = '#c8313e';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#4aa657';
  c.fillRect(0.229 * h, (2 * h) / 3, w, h / 3 + 1);
  part(c, 'by', BY_ART, 0.125 * h, h / 2, 0.23 * h);
}

/**
 * Draws the flag of Nepal, the only flag that is not a rectangle. A vertical banner shows it
 * upright, because a turn would change its form.
 *
 * @param c The context.
 * @param w The width.
 * @param h The height.
 */
function nepal(c: Context, w: number, h: number): void {
  part(c, 'np', NP_ART, w / 2, h / 2, fitWidth('np', NP_ART, 0.9 * w, 0.92 * h));
}

/**
 * The flags, by their ISO 3166 code (or `asean` for a group), with the name of the menu, the
 * drawer, and the drawer of the vertical banner. With no vertical drawer, a banner shows the flag
 * {@link flipped}.
 */
const FLAGS: readonly (readonly [string, string, FlagDrawer, FlagDrawer?])[] = [
  [
    'id',
    'Indonesia',
    (c, w, h) => {
      bands(c, w, h, ['#e70011', '#ffffff']);
    },
  ],
  [
    'jp',
    'Japan',
    (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#bc002d';
      c.beginPath();
      c.arc(w / 2, h / 2, 0.3 * Math.min(h, w), 0, Math.PI * 2);
      c.fill();
    },
  ],
  [
    'cn',
    'China',
    (c, w, h) => {
      c.fillStyle = '#ee1c25';
      c.fillRect(0, 0, w, h);
      const u = Math.min(h / 20, w / 30);
      star(c, 5 * u, 5 * u, 3 * u, '#ffff00');
      for (const [x, y] of [
        [10, 2],
        [12, 4],
        [12, 7],
        [10, 9],
      ] as const) {
        star(c, x * u, y * u, u, '#ffff00', 5, Math.atan2(x - 5, -(y - 5)) + Math.PI);
      }
    },
    (c, w, h) => {
      // The vertical flag: the large star at the top middle, the small stars in an arc below it.
      c.fillStyle = '#ee1c25';
      c.fillRect(0, 0, w, h);
      const u = Math.min(w / 20, h / 30);
      const x = w / 2;
      const y = 5.8 * u;
      star(c, x, y, 3.6 * u, '#ffff00');
      for (const [dx, dy] of [
        [-6.2, 2.9],
        [6.2, 2.9],
        [-2.5, 6.7],
        [2.5, 6.7],
      ] as const) {
        star(c, x + dx * u, y + dy * u, 1.2 * u, '#ffff00', 5, Math.atan2(dx, -dy) + Math.PI);
      }
    },
  ],
  [
    'gb',
    'United Kingdom',
    (c, w, h) => {
      unionJack(c, w, h);
    },
    (c, w, h) => {
      // The Union Flag turns a quarter turn with its obverse to the viewer.
      c.save();
      c.translate(w, 0);
      c.rotate(Math.PI / 2);
      unionJack(c, h, w);
      c.restore();
    },
  ],
  [
    'us',
    'United States',
    (c, w, h) => {
      for (let i = 0; i < 13; i++) {
        c.fillStyle = i % 2 === 0 ? '#b22234' : '#ffffff';
        c.fillRect(0, (i * h) / 13, w, h / 13 + 1);
      }
      const cw = Math.min(0.4 * w, 0.76 * h);
      const ch = (7 / 13) * h;
      c.fillStyle = '#3c3b6e';
      c.fillRect(0, 0, cw, ch);
      for (let row = 0; row < 9; row++) {
        const count = row % 2 === 0 ? 6 : 5;
        for (let col = 0; col < count; col++) {
          const x = ((2 * col + (row % 2 === 0 ? 1 : 2)) * cw) / 12;
          const y = ((row + 1) * ch) / 10;
          star(c, x, y, 0.031 * h, '#ffffff');
        }
      }
    },
  ],
  [
    'fr',
    'France',
    (c, w, h) => {
      pales(c, w, h, ['#0055a4', '#ffffff', '#ef4135']);
    },
  ],
  [
    'de',
    'Germany',
    (c, w, h) => {
      bands(c, w, h, ['#000000', '#dd0000', '#ffce00']);
    },
  ],
  [
    'it',
    'Italy',
    (c, w, h) => {
      pales(c, w, h, ['#009246', '#ffffff', '#ce2b37']);
    },
  ],
  [
    'nl',
    'Netherlands',
    (c, w, h) => {
      bands(c, w, h, ['#ae1c28', '#ffffff', '#21468b']);
    },
  ],
  [
    'ua',
    'Ukraine',
    (c, w, h) => {
      bands(c, w, h, ['#0057b7', '#ffd700']);
    },
  ],
  [
    'in',
    'India',
    (c, w, h) => {
      bands(c, w, h, ['#ff9933', '#ffffff', '#138808']);
      const r = 0.4 * (h / 3);
      c.strokeStyle = '#000080';
      c.lineWidth = r * 0.12;
      c.beginPath();
      c.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      c.stroke();
      c.lineWidth = r * 0.04;
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12;
        c.beginPath();
        c.moveTo(w / 2, h / 2);
        c.lineTo(w / 2 + r * Math.cos(a), h / 2 + r * Math.sin(a));
        c.stroke();
      }
    },
  ],
  [
    'sg',
    'Singapore',
    (c, w, h) => {
      bands(c, w, h, ['#ef3340', '#ffffff']);
      const u = h / 2;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(0.25 * u + 0.2 * u, 0.5 * u, 0.3 * u, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ef3340';
      c.beginPath();
      c.arc(0.33 * u + 0.2 * u, 0.5 * u, 0.28 * u, 0, Math.PI * 2);
      c.fill();
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5;
        star(
          c,
          0.72 * u + 0.15 * u * Math.sin(a),
          0.5 * u - 0.15 * u * Math.cos(a),
          0.06 * u,
          '#fff',
        );
      }
    },
  ],
  [
    'au',
    'Australia',
    (c, w, h) => {
      c.fillStyle = '#012169';
      c.fillRect(0, 0, w, h);
      unionJack(c, Math.min(w / 2, h), h / 2);
      const cx = Math.min(w / 4, h / 2);
      star(c, cx, 0.75 * h, 0.15 * h, '#ffffff', 7);
      const fly = (x: number, y: number, r: number, points = 7) => {
        star(c, w - (1 - x) * Math.min(w / 2, h), y * h, r * h, '#ffffff', points);
      };
      fly(0.5, 0.833, 0.067);
      fly(0.25, 0.43, 0.067);
      fly(0.5, 0.17, 0.067);
      fly(0.72, 0.38, 0.067);
      fly(0.62, 0.53, 0.04, 5);
    },
  ],
  [
    'nz',
    'New Zealand',
    (c, w, h) => {
      c.fillStyle = '#012169';
      c.fillRect(0, 0, w, h);
      unionJack(c, Math.min(w / 2, h), h / 2);
      const fly = (x: number, y: number, r: number) => {
        const px = w - (1 - x) * Math.min(w / 2, h);
        star(c, px, y * h, r * h * 1.3, '#ffffff');
        star(c, px, y * h, r * h, '#c8102e');
      };
      fly(0.5, 0.8, 0.065);
      fly(0.28, 0.43, 0.055);
      fly(0.5, 0.17, 0.055);
      fly(0.72, 0.4, 0.05);
    },
  ],
  [
    'ae',
    'United Arab Emirates',
    (c, w, h) => {
      bands(c, w, h, ['#00732f', '#ffffff', '#000000']);
      c.fillStyle = '#ff0000';
      c.fillRect(0, 0, w / 4, h);
    },
  ],
  [
    'th',
    'Thailand',
    (c, w, h) => {
      stripes(c, w, h, [
        ['#a51931', 1],
        ['#f4f5f8', 1],
        ['#2d2a4a', 2],
        ['#f4f5f8', 1],
        ['#a51931', 1],
      ]);
    },
  ],
  [
    'fi',
    'Finland',
    (c, w, h) => {
      nordic(c, w, h, '#ffffff', [['#002f6c', 3 / 11]], 6.5 / 18);
    },
  ],
  [
    'bh',
    'Bahrain',
    (c, w, h) => {
      serrated(c, w, h, '#ce1126', 5, 0.24, 0.38);
    },
  ],
  [
    'kz',
    'Kazakhstan',
    (c, w, h) => {
      c.fillStyle = '#00abc2';
      c.fillRect(0, 0, w, h);
      const u = Math.min(h, w / 2);
      part(c, 'kz', KZ_ORNAMENT, 0.06 * u, h / 2, 0.12 * u);
      part(c, 'kz', KZ_EMBLEM, 0.54 * w, 0.49 * h, 0.624 * u);
    },
    (c, w, h) => {
      // The vertical flag: the ornament across the top, the sun and the eagle upright.
      c.fillStyle = '#00abc2';
      c.fillRect(0, 0, w, h);
      part(c, 'kz', KZ_ORNAMENT, w / 2, 0.12 * w, 0.12 * w, { turn: -1 });
      part(
        c,
        'kz',
        KZ_EMBLEM,
        w / 2,
        h / 2 + 0.08 * w,
        fitWidth('kz', KZ_EMBLEM, 0.62 * w, 0.4 * h),
      );
    },
  ],
  [
    'qa',
    'Qatar',
    (c, w, h) => {
      serrated(c, w, h, '#8a1538', 9, 0.27, 0.39);
    },
  ],
  [
    'br',
    'Brazil',
    (c, w, h) => {
      brazilField(c, w, h);
      const r = 0.25 * Math.min(h, 0.7 * w);
      disc(c, w / 2, h / 2, r, '#302681');
      part(c, 'br', BR_ART, w / 2, h / 2, 2 * r, { round: true });
    },
    (c, w, h) => {
      // The globe stays upright, so the motto reads.
      flipped(c, w, h, brazilField);
      const r = 0.25 * Math.min(w, 0.7 * h);
      disc(c, w / 2, h / 2, r, '#302681');
      part(c, 'br', BR_ART, w / 2, h / 2, 2 * r, { round: true });
    },
  ],
  [
    'bd',
    'Bangladesh',
    (c, w, h) => {
      c.fillStyle = '#006a4e';
      c.fillRect(0, 0, w, h);
      disc(c, 0.45 * w, h / 2, h / 3, '#f42a41');
    },
  ],
  [
    'ca',
    'Canada',
    (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#ff0000';
      c.fillRect(0, 0, w / 4, h);
      c.fillRect((3 * w) / 4, 0, w / 4 + 1, h);
      part(c, 'ca', CA_ART, w / 2, 0.503 * h, 0.388 * Math.min(w, 2 * h));
    },
  ],
  [
    'mx',
    'Mexico',
    (c, w, h) => {
      pales(c, w, h, MX_PALES);
      part(c, 'mx', MX_ART, w / 2, h / 2, 0.25 * Math.min(w, 1.75 * h));
    },
    (c, w, h) => {
      // The vertical flag: green at the top and the arms upright in the white band.
      flipped(c, w, h, (f, fw, fh) => {
        pales(f, fw, fh, MX_PALES);
      });
      part(c, 'mx', MX_ART, w / 2, h / 2, fitWidth('mx', MX_ART, 0.7 * w, 0.28 * h));
    },
  ],
  ['vn', 'Vietnam', vietnam, vietnam],
  [
    'kh',
    'Cambodia',
    (c, w, h) => {
      stripes(c, w, h, [
        ['#032ea1', 1],
        ['#e00025', 2],
        ['#032ea1', 1],
      ]);
      part(c, 'kh', KH_ART, w / 2, h / 2, 0.415 * Math.min(w, 1.5625 * h));
    },
    (c, w, h) => {
      // The vertical flag has narrower blue stripes, so the temple stays upright in the red.
      flipped(c, w, h, (f, fw, fh) => {
        stripes(f, fw, fh, [
          ['#032ea1', 1],
          ['#e00025', 3],
          ['#032ea1', 1],
        ]);
      });
      part(c, 'kh', KH_ART, w / 2, h / 2, fitWidth('kh', KH_ART, 0.54 * w, 0.3 * h));
    },
  ],
  [
    'la',
    'Laos',
    (c, w, h) => {
      stripes(c, w, h, [
        ['#ce1126', 1],
        ['#002868', 2],
        ['#ce1126', 1],
      ]);
      disc(c, w / 2, h / 2, 0.2 * h, '#ffffff');
    },
  ],
  [
    'kp',
    'North Korea',
    (c, w, h) => {
      stripes(c, w, h, KP_STRIPES);
      const x = Math.min(w / 3, (2 * h) / 3);
      disc(c, x, h / 2, 0.24 * h, '#ffffff');
      star(c, x, h / 2, 0.23 * h, '#ed1c27');
    },
    (c, w, h) => {
      // The vertical flag turns the stripes and keeps the star upright.
      flipped(c, w, h, (f, fw, fh) => {
        stripes(f, fw, fh, KP_STRIPES);
      });
      const y = Math.min(h / 3, (2 * w) / 3);
      disc(c, w / 2, y, 0.24 * w, '#ffffff');
      star(c, w / 2, y, 0.23 * w, '#ed1c27');
    },
  ],
  [
    'kr',
    'South Korea',
    (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      const r = h / 4;
      c.save();
      c.translate(w / 2, h / 2);
      c.rotate(Math.atan2(h, w));
      c.fillStyle = '#cd2e3a';
      c.beginPath();
      c.arc(0, 0, r, Math.PI, 0);
      c.fill();
      c.fillStyle = '#0047a0';
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI);
      c.fill();
      disc(c, -r / 2, 0, r / 2, '#cd2e3a');
      disc(c, r / 2, 0, r / 2, '#0047a0');
      c.restore();
      const bar = r / 6;
      for (const [sx, sy, bars] of [
        [-1, -1, [true, true, true]],
        [1, 1, [false, false, false]],
        [1, -1, [false, true, false]],
        [-1, 1, [true, false, true]],
      ] as const) {
        c.save();
        c.translate(w / 2 + sx * (w / 2 - 0.22 * w), h / 2 + sy * (h / 2 - 0.22 * h));
        c.rotate(Math.atan2(sy * h, sx * w) + Math.PI / 2);
        c.fillStyle = '#000000';
        for (const [i, solid] of bars.entries()) {
          const y = (i - 1) * 1.5 * bar - bar / 2;
          if (solid) {
            c.fillRect(-r / 2, y, r, bar);
          } else {
            c.fillRect(-r / 2, y, 0.45 * r, bar);
            c.fillRect(0.05 * r, y, 0.45 * r, bar);
          }
        }
        c.restore();
      }
    },
  ],
  [
    'tw',
    'Taiwan',
    (c, w, h) => {
      c.fillStyle = '#fe0000';
      c.fillRect(0, 0, w, h);
      rocCanton(c, w / 2, h / 2);
    },
    (c, w, h) => {
      // The vertical flag: the canton keeps its form across the top.
      c.fillStyle = '#fe0000';
      c.fillRect(0, 0, w, h);
      rocCanton(c, w, Math.min((2 * w) / 3, h / 2));
    },
  ],
  [
    'tr',
    'Türkiye',
    (c, w, h) => {
      c.fillStyle = '#e30a17';
      c.fillRect(0, 0, w, h);
      const x = Math.min(0.5 * h, w / 3);
      crescent(c, x, h / 2, 0.25 * h, '#ffffff', '#e30a17');
      star(c, x + 0.36 * h, h / 2, 0.125 * h, '#ffffff', 5, -Math.PI / 2);
    },
  ],
  [
    'za',
    'South Africa',
    (c, w, h) => {
      bands(c, w, h, ['#e03c31', '#001489']);
      const jx = Math.min(0.4 * w, 0.6 * h);
      c.lineCap = 'butt';
      c.lineJoin = 'miter';
      for (const [color, width] of [
        ['#ffffff', h / 3],
        ['#007749', h / 5],
      ] as const) {
        stroke(c, color, width, [
          [-0.2 * jx, -0.1 * h],
          [jx, h / 2],
          [-0.2 * jx, 1.1 * h],
        ]);
        stroke(c, color, width, [
          [0.5 * jx, h / 2],
          [w, h / 2],
        ]);
      }
      const len = Math.hypot(jx, h / 2);
      const triangle = (d: number): [number, number][] => [
        [0, (d * len) / jx],
        [jx - (d * len) / (h / 2), h / 2],
        [0, h - (d * len) / jx],
      ];
      polygon(c, '#ffb612', triangle(h / 10));
      polygon(c, '#000000', triangle(h / 10 + h / 24));
    },
  ],
  [
    'ar',
    'Argentina',
    (c, w, h) => {
      bands(c, w, h, AR_BANDS);
      part(c, 'ar', AR_ART, w / 2, h / 2, 0.175 * Math.min(w, 1.6 * h));
    },
    (c, w, h) => {
      // The Sun of May stays upright.
      flipped(c, w, h, (f, fw, fh) => {
        bands(f, fw, fh, AR_BANDS);
      });
      part(c, 'ar', AR_ART, w / 2, h / 2, 0.28 * Math.min(w, h / 1.6));
    },
  ],
  [
    'ie',
    'Ireland',
    (c, w, h) => {
      pales(c, w, h, ['#169b62', '#ffffff', '#ff883e']);
    },
  ],
  [
    'be',
    'Belgium',
    (c, w, h) => {
      pales(c, w, h, ['#000000', '#fdda24', '#ef3340']);
    },
  ],
  [
    'gr',
    'Greece',
    (c, w, h) => {
      for (let i = 0; i < 9; i++) {
        c.fillStyle = i % 2 === 0 ? '#0d5eaf' : '#ffffff';
        c.fillRect(0, (i * h) / 9, w, h / 9 + 1);
      }
      const s = Math.min((5 * h) / 9, w / 2);
      c.fillStyle = '#0d5eaf';
      c.fillRect(0, 0, s, (5 * h) / 9);
      c.fillStyle = '#ffffff';
      c.fillRect((2 * s) / 5, 0, s / 5, (5 * h) / 9);
      c.fillRect(0, (2 * h) / 9, s, h / 9);
    },
  ],
  [
    'mn',
    'Mongolia',
    (c, w, h) => {
      pales(c, w, h, MN_PALES);
      part(c, 'mn', MN_ART, w / 6, 0.476 * h, fitWidth('mn', MN_ART, (0.8 * w) / 3, 0.75 * h));
    },
    (c, w, h) => {
      // The Soyombo stays upright in the top stripe.
      flipped(c, w, h, (f, fw, fh) => {
        pales(f, fw, fh, MN_PALES);
      });
      part(c, 'mn', MN_ART, w / 2, h / 6, fitWidth('mn', MN_ART, 0.8 * w, 0.28 * h));
    },
  ],
  [
    'pt',
    'Portugal',
    portugal,
    (c, w, h) => {
      // The flag turns a quarter turn with its arms.
      c.save();
      c.translate(w, 0);
      c.rotate(Math.PI / 2);
      portugal(c, h, w);
      c.restore();
    },
  ],
  [
    'ro',
    'Romania',
    (c, w, h) => {
      pales(c, w, h, ['#002b7f', '#fcd116', '#ce1126']);
    },
  ],
  [
    'co',
    'Colombia',
    (c, w, h) => {
      stripes(c, w, h, [
        ['#fcd116', 2],
        ['#003893', 1],
        ['#ce1126', 1],
      ]);
    },
  ],
  [
    'es',
    'Spain',
    (c, w, h) => {
      stripes(c, w, h, ES_STRIPES);
      const u = Math.min(w, 1.5 * h);
      part(c, 'es', ES_ART, u / 3, h / 2, 0.245 * u);
    },
    (c, w, h) => {
      // The arms stay upright in the yellow stripe, near the hoist at the top.
      flipped(c, w, h, (f, fw, fh) => {
        stripes(f, fw, fh, ES_STRIPES);
      });
      part(
        c,
        'es',
        ES_ART,
        w / 2,
        Math.min(h, 1.5 * w) / 3,
        fitWidth('es', ES_ART, 0.45 * w, 0.3 * h),
      );
    },
  ],
  [
    'ch',
    'Switzerland',
    (c, w, h) => {
      c.fillStyle = '#da291c';
      c.fillRect(0, 0, w, h);
      const u = Math.min(w, h);
      c.fillStyle = '#ffffff';
      c.fillRect(w / 2 - (3 / 32) * u, h / 2 - (10 / 32) * u, (6 / 32) * u, (20 / 32) * u);
      c.fillRect(w / 2 - (10 / 32) * u, h / 2 - (3 / 32) * u, (20 / 32) * u, (6 / 32) * u);
    },
  ],
  [
    'va',
    'Vatican City',
    (c, w, h) => {
      pales(c, w, h, VA_PALES);
      part(c, 'va', VA_ART, 0.751 * w, 0.507 * h, 0.352 * Math.min(w, h));
    },
    (c, w, h) => {
      // The vertical flag: yellow at the top and the keys upright in the white half.
      flipped(c, w, h, (f, fw, fh) => {
        pales(f, fw, fh, VA_PALES);
      });
      part(c, 'va', VA_ART, w / 2, 0.75 * h, fitWidth('va', VA_ART, 0.7 * w, 0.4 * h));
    },
  ],
  [
    'se',
    'Sweden',
    (c, w, h) => {
      nordic(c, w, h, '#006aa7', [['#fecc02', 0.2]], 6 / 16);
    },
  ],
  [
    'no',
    'Norway',
    (c, w, h) => {
      nordic(
        c,
        w,
        h,
        '#ba0c2f',
        [
          ['#ffffff', 0.25],
          ['#00205b', 0.125],
        ],
        8 / 22,
      );
    },
  ],
  [
    'dk',
    'Denmark',
    (c, w, h) => {
      nordic(c, w, h, '#c8102e', [['#ffffff', 4 / 28]], 14 / 37);
    },
  ],
  [
    'pe',
    'Peru',
    (c, w, h) => {
      pales(c, w, h, ['#d91023', '#ffffff', '#d91023']);
    },
  ],
  [
    'sa',
    'Saudi Arabia',
    (c, w, h) => {
      c.fillStyle = '#005430';
      c.fillRect(0, 0, w, h);
      part(c, 'sa', SA_ART, w / 2, 0.497 * h, Math.min(0.5 * w, 0.75 * h));
    },
    (c, w, h) => {
      // The Shahada and the sword stay upright and readable.
      c.fillStyle = '#005430';
      c.fillRect(0, 0, w, h);
      part(c, 'sa', SA_ART, w / 2, 0.495 * h, fitWidth('sa', SA_ART, 0.74 * w, 0.45 * h));
    },
  ],
  [
    'my',
    'Malaysia',
    (c, w, h) => {
      for (let i = 0; i < 14; i++) {
        c.fillStyle = i % 2 === 0 ? '#cc0001' : '#ffffff';
        c.fillRect(0, (i * h) / 14, w, h / 14 + 1);
      }
      const ch = (8 / 14) * h;
      const cw = w / 2;
      c.fillStyle = '#010066';
      c.fillRect(0, 0, cw, ch);
      const r = 0.38 * ch;
      const x = Math.min(cw / 2, ch) - 0.25 * r;
      crescent(c, x, ch / 2, r, '#ffcc00', '#010066');
      star(c, x + 1.15 * r, ch / 2, 0.55 * r, '#ffcc00', 14);
    },
    (c, w, h) => {
      // The vertical flag: the canton across the top, the crescent open to the top, and the star
      // above it.
      for (let i = 0; i < 14; i++) {
        c.fillStyle = i % 2 === 0 ? '#cc0001' : '#ffffff';
        c.fillRect((i * w) / 14, 0, w / 14 + 1, h);
      }
      const ch = Math.min((8 / 14) * h, 1.75 * w);
      c.fillStyle = '#010066';
      c.fillRect(0, 0, w, ch);
      const u = Math.min(w, ch / 1.75);
      const top = (ch - 1.75 * u) / 2;
      disc(c, w / 2, top + 1.033 * u, 0.375 * u, '#ffcc00');
      disc(c, w / 2, top + 0.937 * u, 0.333 * u, '#010066');
      star(c, w / 2, top + 0.657 * u, 0.312 * u, '#ffcc00', 14);
    },
  ],
  [
    'bn',
    'Brunei',
    (c, w, h) => {
      bruneiField(c, w, h);
      part(c, 'bn', BN_ART, w / 2, h / 2, 0.36 * Math.min(w, 2 * h), { keys: BN_KEYS });
    },
    (c, w, h) => {
      // The bands turn, and the crest stays upright.
      flipped(c, w, h, bruneiField);
      part(c, 'bn', BN_ART, w / 2, h / 2, fitWidth('bn', BN_ART, 0.75 * w, 0.6 * h), {
        keys: BN_KEYS,
      });
    },
  ],
  ['ir', 'Iran', iran, iran],
  [
    'ph',
    'Philippines',
    (c, w, h) => {
      bands(c, w, h, ['#0038a8', '#ce1126']);
      const tip = Math.min(0.866 * h, w / 2);
      polygon(c, '#ffffff', [
        [0, 0],
        [tip, h / 2],
        [0, h],
      ]);
      const gold = '#fcd116';
      part(c, 'ph', PH_SUN, 0.358 * tip, h / 2, 0.494 * tip, { round: true });
      for (const [sx, sy] of [
        [0.09 * h, 0.09 * h],
        [0.09 * h, 0.91 * h],
        [tip - 0.13 * h, h / 2],
      ] as const) {
        star(c, sx, sy, 0.045 * h, gold);
      }
    },
  ],
  [
    've',
    'Venezuela',
    (c, w, h) => {
      bands(c, w, h, VE_BANDS);
      for (let i = 0; i < 8; i++) {
        const a = ((i - 3.5) * 2 * Math.PI) / 18;
        star(
          c,
          w / 2 + 0.3 * h * Math.sin(a),
          0.72 * h - 0.3 * h * Math.cos(a),
          0.035 * h,
          '#ffffff',
        );
      }
    },
    (c, w, h) => {
      // The arc turns with the stripes, and each star stays upright.
      flipped(c, w, h, (f, fw, fh) => {
        bands(f, fw, fh, VE_BANDS);
      });
      for (let i = 0; i < 8; i++) {
        const a = ((i - 3.5) * 2 * Math.PI) / 18;
        star(
          c,
          0.72 * w - 0.3 * w * Math.cos(a),
          h / 2 + 0.3 * w * Math.sin(a),
          0.035 * w,
          '#ffffff',
        );
      }
    },
  ],
  [
    'pl',
    'Poland',
    (c, w, h) => {
      bands(c, w, h, ['#ffffff', '#dc143c']);
    },
  ],
  ['dz', 'Algeria', algeria],
  [
    'at',
    'Austria',
    (c, w, h) => {
      bands(c, w, h, ['#c8102e', '#ffffff', '#c8102e']);
    },
  ],
  [
    'cd',
    'DR Congo',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#007fff';
        c.fillRect(0, 0, w, h);
        diagonalBand(c, w, h, '#f7d618', 0.24 * h);
        diagonalBand(c, w, h, '#ce1021', 0.17 * h);
      },
      (c, _w, h, _turned, at) => {
        upStar(c, at, 0.21 * h, 0.21 * h, 0.15 * h, '#f7d618');
      },
    ),
  ],
  [
    'eg',
    'Egypt',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#ce1126', '#ffffff', '#000000']);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'eg', EG_ART, w / 2, h / 2, fitUp('eg', EG_ART, 0.4 * w, 0.31 * h, turned));
      },
    ),
  ],
  [
    'et',
    'Ethiopia',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#078930', '#fcdd09', '#da121a']);
      },
      (c, w, h, _turned, at) => {
        const width = 0.42 * Math.min(h, w / 1.5);
        upPart(c, at, 'et', ET_ART, w / 2, h / 2, width, { round: true });
      },
    ),
  ],
  [
    'hu',
    'Hungary',
    (c, w, h) => {
      bands(c, w, h, ['#ce2939', '#ffffff', '#477050']);
    },
  ],
  [
    'ke',
    'Kenya',
    ...withMarks(
      (c, w, h) => {
        stripes(c, w, h, KE_STRIPES);
      },
      (c, w, h, turned, at) => {
        const width = turned
          ? fitWidth('ke', KE_ART, 0.62 * h, 0.6 * w)
          : fitWidth('ke', KE_ART, 0.5 * w, 0.8 * h);
        upPart(c, at, 'ke', KE_ART, w / 2, h / 2, width);
      },
    ),
  ],
  ['kw', 'Kuwait', kuwait],
  [
    'ma',
    'Morocco',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#c1272d';
        c.fillRect(0, 0, w, h);
      },
      (c, w, h, _turned, at) => {
        const [x, y] = at(w / 2, 0.52 * h);
        const r = 0.24 * Math.min(h, w / 1.5);
        const corners = [0, 2, 4, 1, 3].map((i): readonly [number, number] => {
          const a = (i * 2 * Math.PI) / 5;
          return [x + r * Math.sin(a), y - r * Math.cos(a)];
        });
        c.lineJoin = 'miter';
        stroke(c, '#006233', 0.18 * r, [...corners, corners[0] ?? [x, y], corners[1] ?? [x, y]]);
      },
    ),
  ],
  [
    'ng',
    'Nigeria',
    (c, w, h) => {
      pales(c, w, h, ['#008751', '#ffffff', '#008751']);
    },
  ],
  [
    'om',
    'Oman',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#db161b';
        c.fillRect(0, 0, w, h);
        const x = Math.min(0.38 * h, w / 3);
        c.fillStyle = '#ffffff';
        c.fillRect(x, 0, w - x, h / 3);
        c.fillStyle = '#008000';
        c.fillRect(x, (2 * h) / 3, w - x, h / 3 + 1);
      },
      (c, _w, h, _turned, at) => {
        upPart(c, at, 'om', OM_ART, 0.171 * h, 0.166 * h, 0.256 * h);
      },
    ),
  ],
  ['pk', 'Pakistan', pakistan],
  [
    'sd',
    'Sudan',
    (c, w, h) => {
      bands(c, w, h, ['#d21034', '#ffffff', '#000000']);
      hoistTriangle(c, h, Math.min((2 * h) / 3, w / 2), '#007229');
    },
  ],
  [
    'tz',
    'Tanzania',
    (c, w, h) => {
      c.fillStyle = '#1eb53a';
      c.fillRect(0, 0, w, h);
      polygon(c, '#00a3dd', [
        [w, 0],
        [w, h],
        [0, h],
      ]);
      diagonalBand(c, w, h, '#fcd116', 0.33 * h);
      diagonalBand(c, w, h, '#000000', 0.24 * h);
    },
  ],
  [
    'ug',
    'Uganda',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#000000', '#fcdc04', '#d90000', '#000000', '#fcdc04', '#d90000']);
      },
      (c, w, h, _turned, at) => {
        upPart(c, at, 'ug', UG_ART, w / 2, h / 2, 0.31 * Math.min(h, w / 1.5));
      },
    ),
  ],
  ['uz', 'Uzbekistan', uzbekistan],
  [
    'ye',
    'Yemen',
    (c, w, h) => {
      bands(c, w, h, ['#ce1126', '#ffffff', '#000000']);
    },
  ],
  [
    'iq',
    'Iraq',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#ce1126', '#ffffff', '#000000']);
      },
      (c, w, h, turned, at) => {
        // The takbir stays upright and reads from right to left, also on a vertical banner.
        upPart(c, at, 'iq', IQ_ART, w / 2, h / 2, fitUp('iq', IQ_ART, 0.6 * w, 0.22 * h, turned));
      },
    ),
  ],
  [
    'il',
    'Israel',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#0038b8';
        c.fillRect(0, 0.1 * h, w, 0.15 * h);
        c.fillRect(0, 0.75 * h, w, 0.15 * h);
      },
      (c, w, h, turned, at) => {
        // The Magen David stays upright, with a point at the top.
        const [x, y] = at(w / 2, h / 2);
        const r = 0.19 * (turned ? Math.min(h, w / 1.4) : h);
        c.lineJoin = 'miter';
        for (const turn of [0, Math.PI]) {
          const corners = [0, 1, 2].map((i): readonly [number, number] => {
            const a = turn + (i * 2 * Math.PI) / 3;
            return [x + r * Math.sin(a), y - r * Math.cos(a)];
          });
          stroke(c, '#0038b8', 0.2 * r, [...corners, corners[0] ?? [x, y], corners[1] ?? [x, y]]);
        }
      },
    ),
  ],
  [
    'mm',
    'Myanmar',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#fecb00', '#34b233', '#ea2839']);
      },
      (c, w, h, _turned, at) => {
        const r = 0.42 * Math.min(h, w / 1.5);
        upStar(c, at, w / 2, h / 2 + 0.095 * r, r, '#ffffff');
      },
    ),
  ],
  [
    'ru',
    'Russia',
    (c, w, h) => {
      bands(c, w, h, ['#ffffff', '#0039a6', '#d52b1e']);
    },
  ],
  [
    'ss',
    'South Sudan',
    ...withMarks(
      (c, w, h) => {
        stripes(c, w, h, SS_STRIPES);
        hoistTriangle(c, h, Math.min(0.866 * h, w / 2), '#0f47af');
      },
      (c, w, h, _turned, at) => {
        const tip = Math.min(0.866 * h, w / 2);
        upStar(c, at, tip / 3, h / 2, 0.14 * h, '#fcdd09');
      },
    ),
  ],
  [
    'ao',
    'Angola',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#cc092f', '#000000']);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'ao', AO_ART, w / 2, h / 2, fitUp('ao', AO_ART, 0.5 * w, 0.55 * h, turned));
      },
    ),
  ],
  [
    'cm',
    'Cameroon',
    ...withMarks(
      (c, w, h) => {
        pales(c, w, h, ['#007a5e', '#ce1126', '#fcd116']);
      },
      (c, w, h, _turned, at) => {
        const r = 0.16 * Math.min(h, w / 1.5);
        upStar(c, at, w / 2, h / 2 + 0.095 * r, r, '#fcd116');
      },
    ),
  ],
  [
    'cv',
    'Cape Verde',
    ...withMarks(
      (c, w, h) => {
        stripes(c, w, h, [
          ['#003893', 6],
          ['#ffffff', 1],
          ['#cf2027', 1],
          ['#ffffff', 1],
          ['#003893', 3],
        ]);
      },
      (c, _w, h, _turned, at) => {
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5;
          upStar(
            c,
            at,
            0.36 * h + 0.21 * h * Math.sin(a),
            0.625 * h - 0.21 * h * Math.cos(a),
            0.04 * h,
            '#f7d116',
          );
        }
      },
    ),
  ],
  [
    'cl',
    'Chile',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#ffffff', '#d52b1e']);
        c.fillStyle = '#0039a6';
        c.fillRect(0, 0, Math.min(h / 2, w / 3), h / 2);
      },
      (c, w, h, _turned, at) => {
        const side = Math.min(h / 2, w / 3);
        upStar(c, at, side / 2, h / 4, side / 4, '#ffffff');
      },
    ),
  ],
  [
    'hr',
    'Croatia',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#ff0000', '#ffffff', '#171796']);
      },
      (c, w, h, turned, at) => {
        // The arms stay upright and in the middle of the vertical banner.
        const width = turned
          ? fitWidth('hr', HR_ART, 0.55 * h, 0.6 * w)
          : fitWidth('hr', HR_ART, 0.5 * w, 0.62 * h);
        upPart(c, at, 'hr', HR_ART, w / 2, turned ? h / 2 : 0.449 * h, width);
      },
    ),
  ],
  [
    'cw',
    'Curaçao',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#002b7f';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#f9e814';
        c.fillRect(0, 0.625 * h, w, 0.125 * h);
      },
      (c, _w, h, _turned, at) => {
        upStar(c, at, 0.167 * h, 0.167 * h, 0.083 * h, '#ffffff');
        upStar(c, at, 0.333 * h, 0.333 * h, 0.111 * h, '#ffffff');
      },
    ),
  ],
  [
    'ec',
    'Ecuador',
    ...withMarks(
      (c, w, h) => {
        stripes(c, w, h, [
          ['#ffdd00', 2],
          ['#034ea2', 1],
          ['#ed1c24', 1],
        ]);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'ec', EC_ART, w / 2, h / 2, fitUp('ec', EC_ART, 0.4 * w, 0.7 * h, turned));
      },
    ),
  ],
  [
    'gh',
    'Ghana',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#ce1126', '#fcd116', '#006b3f']);
      },
      (c, w, h, _turned, at) => {
        const r = Math.min(h, w / 1.5) / 6;
        upStar(c, at, w / 2, h / 2 + 0.095 * r, r, '#000000');
      },
    ),
  ],
  [
    'ht',
    'Haiti',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#00209f', '#d21034']);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'ht', HT_ART, w / 2, h / 2, fitUp('ht', HT_ART, 0.4 * w, 0.26 * h, turned));
      },
    ),
  ],
  [
    'ci',
    'Ivory Coast',
    (c, w, h) => {
      pales(c, w, h, ['#f77f00', '#ffffff', '#009e60']);
    },
  ],
  [
    'jo',
    'Jordan',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#000000', '#ffffff', '#007a3d']);
        hoistTriangle(c, h, Math.min(h, w / 2), '#ce1126');
      },
      (c, w, h, _turned, at) => {
        upStar(c, at, 0.36 * Math.min(h, w / 2), h / 2, 0.085 * h, '#ffffff', 7);
      },
    ),
  ],
  [
    'lb',
    'Lebanon',
    ...withMarks(
      (c, w, h) => {
        stripes(c, w, h, [
          ['#ed1c24', 1],
          ['#ffffff', 2],
          ['#ed1c24', 1],
        ]);
      },
      (c, w, h, turned, at) => {
        // The cedar stays upright: a tree on its side would read as fallen.
        const width = turned
          ? fitWidth('lb', LB_ART, 0.46 * h, 0.5 * w)
          : fitWidth('lb', LB_ART, 0.6 * w, 0.5 * h);
        upPart(c, at, 'lb', LB_ART, w / 2, h / 2, width);
      },
    ),
  ],
  [
    'mz',
    'Mozambique',
    ...withMarks(
      (c, w, h) => {
        stripes(c, w, h, MZ_STRIPES);
        hoistTriangle(c, h, Math.min(0.65 * h, w / 2), '#d21034');
      },
      (c, _w, h, _turned, at) => {
        upPart(c, at, 'mz', MZ_ART, 0.2875 * h, 0.4967 * h, 0.323 * h);
      },
    ),
  ],
  ['np', 'Nepal', nepal, nepal],
  [
    'ps',
    'Palestine',
    (c, w, h) => {
      bands(c, w, h, ['#000000', '#ffffff', '#149954']);
      hoistTriangle(c, h, Math.min((2 * h) / 3, w / 2), '#e4312b');
    },
  ],
  [
    'pa',
    'Panama',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#d21034';
        c.fillRect(w / 2, 0, w / 2, h / 2);
        c.fillStyle = '#005293';
        c.fillRect(0, h / 2, w / 2, h / 2);
      },
      (c, w, h, _turned, at) => {
        const r = 0.1 * Math.min(h, w / 1.5);
        upStar(c, at, w / 4, h / 4, r, '#005293');
        upStar(c, at, (3 * w) / 4, (3 * h) / 4, r, '#d21034');
      },
    ),
  ],
  [
    'py',
    'Paraguay',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#d52b1e', '#ffffff', '#0038a8']);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'py', PY_ART, w / 2, h / 2, fitUp('py', PY_ART, 0.3 * w, 0.26 * h, turned));
      },
    ),
  ],
  [
    'gbsct',
    'Scotland',
    (c, w, h) => {
      c.fillStyle = '#005eb8';
      c.fillRect(0, 0, w, h);
      c.lineCap = 'butt';
      stroke(c, '#ffffff', h / 5, [
        [0, 0],
        [w, h],
      ]);
      stroke(c, '#ffffff', h / 5, [
        [w, 0],
        [0, h],
      ]);
    },
  ],
  [
    'sn',
    'Senegal',
    ...withMarks(
      (c, w, h) => {
        pales(c, w, h, ['#00853f', '#fdef42', '#e31b23']);
      },
      (c, w, h, _turned, at) => {
        const r = 0.15 * Math.min(h, w / 1.5);
        upStar(c, at, w / 2, h / 2 + 0.095 * r, r, '#00853f');
      },
    ),
  ],
  [
    'lk',
    'Sri Lanka',
    ...withMarks(
      (c, w, h) => {
        const b = 0.0556 * h;
        c.fillStyle = '#ffb700';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#005641';
        c.fillRect(b, b, 0.183 * h, h - 2 * b);
        c.fillStyle = '#ff5b00';
        c.fillRect(b + 0.183 * h, b, 0.183 * h, h - 2 * b);
        c.fillStyle = '#8d2029';
        c.fillRect(0.478 * h, b, w - 0.478 * h - b, h - 2 * b);
      },
      (c, w, h, turned, at) => {
        // The lion and the bo leaves stay upright in the panel.
        const b = 0.0556 * h;
        const along = w - 0.478 * h - b;
        const width = fitUp('lk', LK_ART, along, h - 2 * b, turned);
        upPart(c, at, 'lk', LK_ART, 0.478 * h + along / 2, h / 2, width);
      },
    ),
  ],
  ['tn', 'Tunisia', tunisia],
  [
    'uy',
    'Uruguay',
    ...withMarks(
      (c, w, h) => {
        alternate(c, w, h, 9, '#ffffff', '#0038a8');
        const side = Math.min((5 * h) / 9, w / 2);
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, side, (5 * h) / 9);
      },
      (c, w, h, _turned, at) => {
        const side = Math.min((5 * h) / 9, w / 2);
        upPart(c, at, 'uy', UY_ART, side / 2, (2.5 * h) / 9, 0.76 * side);
      },
    ),
  ],
  [
    'gbwls',
    'Wales',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#ffffff', '#00b140']);
      },
      (c, w, h, turned, at) => {
        // The dragon stays upright and walks to the left, as it walks to the hoist.
        const width = turned
          ? fitWidth('gbwls', WLS_ART, 0.92 * h, 0.6 * w)
          : fitWidth('gbwls', WLS_ART, 0.8 * w, 0.69 * h);
        upPart(c, at, 'gbwls', WLS_ART, w / 2, turned ? h / 2 : 0.49 * h, width);
      },
    ),
  ],
  [
    'sy',
    'Syria',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#007a3d', '#ffffff', '#000000']);
      },
      (c, w, h, _turned, at) => {
        const dx = Math.min(0.28 * w, 0.42 * h);
        for (const x of [w / 2 - dx, w / 2, w / 2 + dx]) {
          upStar(c, at, x, h / 2 + 0.012 * h, 0.13 * h, '#ce1126');
        }
      },
    ),
  ],
  [
    'ne',
    'Niger',
    (c, w, h) => {
      bands(c, w, h, ['#e05206', '#ffffff', '#0db02b']);
      disc(c, w / 2, h / 2, 0.14 * h, '#e05206');
    },
  ],
  [
    'ml',
    'Mali',
    (c, w, h) => {
      pales(c, w, h, ['#14b53a', '#fcd116', '#ce1126']);
    },
  ],
  [
    'bf',
    'Burkina Faso',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#ef2b2d', '#009e49']);
      },
      (c, w, h, _turned, at) => {
        const r = 0.3 * Math.min(h, w / 1.5);
        upStar(c, at, w / 2, h / 2 + 0.095 * r, r, '#fcd116');
      },
    ),
  ],
  [
    'mg',
    'Madagascar',
    (c, w, h) => {
      bands(c, w, h, ['#fc3d32', '#007e3a']);
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, Math.min(w / 3, h / 2), h);
    },
  ],
  [
    'mw',
    'Malawi',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#000000', '#ce1126', '#339e35']);
      },
      (c, w, h, turned, at) => {
        // The sun keeps rising: it stays upright in the black stripe.
        upPart(c, at, 'mw', MW_ART, w / 2, 0.17 * h, fitUp('mw', MW_ART, 0.8 * w, 0.3 * h, turned));
      },
    ),
  ],
  [
    'zm',
    'Zambia',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#198a00';
        c.fillRect(0, 0, w, h);
        const pale = 0.177 * h;
        for (const [i, color] of ['#de2010', '#000000', '#ef7d00'].entries()) {
          c.fillStyle = color;
          c.fillRect(w - (3 - i) * pale, 0.37 * h, pale + 1, 0.63 * h);
        }
      },
      (c, w, h, _turned, at) => {
        upPart(c, at, 'zm', ZM_ART, w - 0.265 * h, 0.197 * h, 0.511 * h);
      },
    ),
  ],
  [
    'zw',
    'Zimbabwe',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ZW_BANDS);
        const tip = Math.min(0.679 * h, w / 2);
        hoistTriangle(c, h, tip + 0.05 * h, '#000000');
        polygon(c, '#ffffff', [
          [0, 0.03 * h],
          [tip, h / 2],
          [0, 0.97 * h],
        ]);
      },
      (c, _w, h, _turned, at) => {
        upStar(c, at, 0.255 * h, 0.473 * h, 0.225 * h, '#d40000');
        upPart(c, at, 'zw', ZW_ART, 0.275 * h, 0.472 * h, 0.198 * h);
      },
    ),
  ],
  [
    'so',
    'Somalia',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#4189dd';
        c.fillRect(0, 0, w, h);
      },
      (c, w, h, _turned, at) => {
        const r = 0.26 * Math.min(h, w / 1.5);
        upStar(c, at, w / 2, h / 2 + 0.095 * r, r, '#ffffff');
      },
    ),
  ],
  [
    'gt',
    'Guatemala',
    ...withMarks(
      (c, w, h) => {
        pales(c, w, h, ['#4997d0', '#ffffff', '#4997d0']);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'gt', GT_ART, w / 2, h / 2, fitUp('gt', GT_ART, 0.3 * w, 0.42 * h, turned));
      },
    ),
  ],
  [
    'cu',
    'Cuba',
    ...withMarks(
      (c, w, h) => {
        alternate(c, w, h, 5, '#002a8f', '#ffffff');
        hoistTriangle(c, h, Math.min(0.866 * h, w / 2), '#cf142b');
      },
      (c, w, h, _turned, at) => {
        upStar(c, at, Math.min(0.866 * h, w / 2) / 3, h / 2, 0.14 * h, '#ffffff');
      },
    ),
  ],
  [
    'bo',
    'Bolivia',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#d52b1e', '#f9e300', '#007934']);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'bo', BO_ART, w / 2, h / 2, fitUp('bo', BO_ART, 0.4 * w, 0.3 * h, turned));
      },
    ),
  ],
  [
    'do',
    'Dominican Republic',
    ...withMarks(
      (c, w, h) => {
        const arm = 0.1 * h;
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, w, h);
        for (const [x, y, color] of [
          [0, 0, '#002d62'],
          [1, 0, '#ce1126'],
          [0, 1, '#ce1126'],
          [1, 1, '#002d62'],
        ] as const) {
          c.fillStyle = color;
          c.fillRect(
            x === 0 ? 0 : w / 2 + arm,
            y === 0 ? 0 : h / 2 + arm,
            w / 2 - arm,
            h / 2 - arm,
          );
        }
      },
      (c, w, h, _turned, at) => {
        upPart(c, at, 'do', DO_ART, w / 2, h / 2, 0.2 * h);
      },
    ),
  ],
  [
    'cz',
    'Czech Republic',
    (c, w, h) => {
      bands(c, w, h, ['#ffffff', '#d7141a']);
      hoistTriangle(c, h, Math.min(w / 2, 0.75 * h), '#11457e');
    },
  ],
  [
    'rs',
    'Serbia',
    ...withMarks(
      (c, w, h) => {
        bands(c, w, h, ['#c6363c', '#0c4076', '#ffffff']);
      },
      (c, w, h, turned, at) => {
        // The arms stay upright and in the middle of the vertical banner.
        const width = turned
          ? fitWidth('rs', RS_ART, 0.42 * h, 0.5 * w)
          : fitWidth('rs', RS_ART, 0.4 * w, 0.75 * h);
        upPart(
          c,
          at,
          'rs',
          RS_ART,
          Math.min(0.36 * w, 0.54 * h),
          turned ? h / 2 : 0.459 * h,
          width,
        );
      },
    ),
  ],
  ['by', 'Belarus', belarus],
  ['az', 'Azerbaijan', azerbaijan],
  [
    'pr',
    'Puerto Rico',
    ...withMarks(
      (c, w, h) => {
        alternate(c, w, h, 5, '#ed0000', '#ffffff');
        hoistTriangle(c, h, Math.min(0.866 * h, w / 2), '#0050f0');
      },
      (c, w, h, _turned, at) => {
        upStar(c, at, Math.min(0.866 * h, w / 2) / 3, h / 2, 0.14 * h, '#ffffff');
      },
    ),
  ],
  [
    'esct',
    'Catalonia',
    (c, w, h) => {
      alternate(c, w, h, 9, '#fcdd09', '#da121a');
    },
  ],
  [
    'af',
    'Afghanistan',
    ...withMarks(
      (c, w, h) => {
        pales(c, w, h, ['#000000', '#be0000', '#007a36']);
      },
      (c, w, h, turned, at) => {
        upPart(c, at, 'af', AF_ART, w / 2, h / 2, fitUp('af', AF_ART, 0.3 * w, 0.41 * h, turned));
      },
    ),
  ],
  [
    'olymp',
    'Olympic Movement',
    ...withMarks(
      (c, w, h) => {
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, w, h);
      },
      (c, w, h, turned, at) => {
        // The rings stay upright, in the order of the Olympic Charter.
        const [x, y] = at(w / 2, h / 2);
        const u = turned ? Math.min(h, w / 1.4) : Math.min(h, w / 1.5);
        c.lineWidth = 0.029 * u;
        for (const [color, dx, dy] of OLYMPIC_RINGS) {
          c.strokeStyle = color;
          c.beginPath();
          c.arc(x + dx * u, y + dy * u, 0.1375 * u, 0, Math.PI * 2);
          c.stroke();
        }
      },
    ),
  ],
  [
    'red',
    'Red Flag',
    (c, w, h) => {
      c.fillStyle = '#cc0000';
      c.fillRect(0, 0, w, h);
    },
  ],
  ['asean', 'ASEAN', asean, asean],
  ['qmark', 'Question Mark (?)', questionMark, questionMark],
  ['eu', 'European Union', europe, europe],
];

/** The other names of a flag that the search of the menu finds. */
const ALIASES = new Map([
  ['ae', 'UAE Emirates'],
  ['cd', 'Congo Kinshasa DRC'],
  ['ci', "Cote d'Ivoire"],
  ['cv', 'Cabo Verde'],
  ['cw', 'Curacao'],
  ['cz', 'Czechia'],
  ['esct', 'Senyera Spain'],
  ['gbsct', 'Saltire UK Britain'],
  ['gbwls', 'Cymru UK Britain Dragon'],
  ['mm', 'Burma'],
  ['olymp', 'Olympics Rings IOC'],
  ['red', "Workers' Movement Internationale Socialism"],
  ['asean', 'Association of Southeast Asian Nations'],
  ['ch', 'Swiss'],
  ['cn', 'PRC'],
  ['eu', 'EU Europe'],
  ['gb', 'UK Britain England'],
  ['kp', 'DPRK'],
  ['kr', 'ROK Korea'],
  ['la', 'Lao'],
  ['nl', 'Holland'],
  ['qmark', 'Unknown Mystery'],
  ['tr', 'Turkey Turkiye'],
  ['us', 'USA America'],
  ['va', 'Holy See'],
  ['za', 'RSA'],
]);

/** The built-in flags, in the order of the menu: the code, the name, and the other names. */
export const COUNTRY_FLAGS: readonly (readonly [string, string, string])[] = FLAGS.map(
  ([code, name]): readonly [string, string, string] => [code, name, ALIASES.get(code) ?? ''],
).toSorted((a, b) => a[1].localeCompare(b[1]));

/**
 * Gives the name of a built-in flag.
 *
 * @param code The code of the flag.
 * @returns The name, or the code for an unknown flag.
 */
export function flagName(code: string): string {
  return FLAGS.find(([id]) => id === code)?.[1] ?? code.toUpperCase();
}

/** The aspect of a flag on a pole, as the height over the width. */
export const FLAG_ASPECT = 2 / 3;

/**
 * Draws a built-in flag on a new canvas.
 *
 * @param code The code of the flag. An unknown code gives a plain white cloth.
 * @param width The width of the canvas, in pixels.
 * @param height The height of the canvas, in pixels.
 * @param upright True for a banner that hangs from its hoist. A flag with a vertical design shows
 *   it. Another flag turns so that its hoist is at the top and its top edge at the left of the
 *   viewer, as a flag that hangs on a wall.
 * @returns The canvas.
 */
export function drawFlag(
  code: string,
  width: number,
  height: number,
  upright: boolean,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d');
  if (!context) {
    return canvas;
  }
  const entry = FLAGS.find(([id]) => id === code);
  const draw = entry?.[2];
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (!entry || !draw) {
    return canvas;
  }
  const vertical = entry[3];
  if (upright && vertical) {
    vertical(context, canvas.width, canvas.height);
  } else if (upright) {
    flipped(context, canvas.width, canvas.height, draw);
  } else {
    draw(context, canvas.width, canvas.height);
  }
  return canvas;
}
