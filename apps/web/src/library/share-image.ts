import { LIMITS, SHARE_IMAGE_SIZE } from '@pawchestra/core/contract/api.ts';
import type { LibraryTools, StageCapture } from './host.ts';

/** The JPEG qualities that the image tries, from the best, until the file fits its limit. */
const JPEG_QUALITIES = [0.9, 0.82, 0.74, 0.66, 0.58, 0.5, 0.42, 0.34] as const;

/**
 * The places and the sizes of the texts on the share image, in pixels of the image (design 10.4):
 * the margin, the logo line, the title, and the composer line.
 */
const LAYOUT = {
  margin: 56,
  logoTop: 46,
  paw: 40,
  wordmarkHeight: 34,
  titleBaseline: 172,
  titleSize: 64,
  titleLeast: 40,
  composerGap: 50,
  composerSize: 28,
  shadeEnd: 0.6,
} as const;

/** The title lines of the share image. */
interface ImageLines {
  readonly title: string;
  /** The composer, or an empty text. */
  readonly composer: string;
}

/**
 * Draws the frame of the camera into a 2D canvas of `SHARE_IMAGE_SIZE` with a cover fit. It must
 * run in the task of the render, because the canvas of the stage keeps its pixels only until the
 * task ends.
 *
 * @param capture The rendered frame of the stage.
 * @returns The canvas of the share image.
 * @throws Error when the browser gives no 2D context.
 */
function drawStage(capture: StageCapture): HTMLCanvasElement {
  const { width, height } = SHARE_IMAGE_SIZE;
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  const context = image.getContext('2d');
  if (!context) {
    throw new Error('The browser gives no 2D context for the share image.');
  }

  const { canvas, frame } = capture;
  const ratio = canvas.width / Math.max(1, canvas.clientWidth);
  const scale = frame?.scale ?? 1;
  const middleX = (frame?.x ?? canvas.clientWidth / 2) * ratio;
  const middleY = (frame?.y ?? canvas.clientHeight / 2) * ratio;
  const frameWidth = canvas.width * scale;
  const frameHeight = canvas.height * scale;
  const aspect = width / height;
  const fit = Math.min(frameWidth, frameHeight * aspect);
  const cropWidth = Math.min(fit, canvas.width, canvas.height * aspect);
  const cropHeight = cropWidth / aspect;
  // The crop stays inside the canvas: the frame of an open drawer moves to the left.
  const clamp = (value: number, most: number): number => Math.min(Math.max(0, value), most);
  const left = clamp(middleX - cropWidth / 2, canvas.width - cropWidth);
  const top = clamp(middleY - cropHeight / 2, canvas.height - cropHeight);
  context.drawImage(canvas, left, top, cropWidth, cropHeight, 0, 0, width, height);
  return image;
}

/**
 * Loads an SVG image from its markup.
 *
 * @param markup The SVG markup.
 * @returns The image.
 */
function loadSvg(markup: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  return image.decode().then(() => image);
}

/**
 * Gives a font size at which a text fits a width, from the full size down to the least size.
 *
 * @param context The 2D context.
 * @param text The text.
 * @param family The font family.
 * @param maxWidth The width of the text box.
 * @returns The font size in pixels.
 */
function fitSize(
  context: CanvasRenderingContext2D,
  text: string,
  family: string,
  maxWidth: number,
): number {
  let size: number = LAYOUT.titleSize;
  while (size > LAYOUT.titleLeast) {
    context.font = `${size}px ${family}`;
    if (context.measureText(text).width <= maxWidth) {
      return size;
    }
    size -= 2;
  }
  return size;
}

/**
 * Cuts a text with an ellipsis until it fits a width in the font of the context.
 *
 * @param context The 2D context with its font.
 * @param text The text.
 * @param maxWidth The width of the text box.
 * @returns The text, or a shorter text with an ellipsis.
 */
function fitText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  let shown = text;
  while (shown.length > 1 && context.measureText(shown).width > maxWidth) {
    shown = `${[...shown].slice(0, -2).join('')}…`;
  }
  return shown;
}

/**
 * Draws the shade, the logo, the title, and the composer over the stage (design 10.4). The colors
 * and the fonts are the tokens of 2.8. The system fonts draw each script of a title.
 *
 * @param image The canvas of the share image with the stage.
 * @param lines The title lines.
 * @param marks The paw and the wordmark of the logo.
 */
async function drawTexts(
  image: HTMLCanvasElement,
  lines: ImageLines,
  marks: LibraryTools['marks'],
): Promise<void> {
  const context = image.getContext('2d');
  if (!context) {
    return;
  }
  const style = getComputedStyle(document.documentElement);
  const token = (name: string): string => style.getPropertyValue(name).trim();
  const accent = token('--accent');
  const serif = token('--font-serif');
  const sans = getComputedStyle(document.body).fontFamily;

  const shade = context.createLinearGradient(0, 0, 0, image.height * LAYOUT.shadeEnd);
  shade.addColorStop(0, token('--title-shade'));
  shade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = shade;
  context.fillRect(0, 0, image.width, image.height);

  const svg = (viewBox: string, body: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="${accent}">${body}</svg>`;
  const [paw, wordmark] = await Promise.all([
    loadSvg(svg('0 0 24 24', marks.paw)),
    loadSvg(svg(marks.wordmarkViewBox, `<path d="${marks.wordmark}"/>`)),
  ]);
  const { margin } = LAYOUT;
  context.drawImage(paw, margin, LAYOUT.logoTop, LAYOUT.paw, LAYOUT.paw);
  const [, , boxWidth = 1, boxHeight = 1] = marks.wordmarkViewBox.split(' ').map(Number);
  const markWidth = (LAYOUT.wordmarkHeight * boxWidth) / boxHeight;
  const markTop = LAYOUT.logoTop + (LAYOUT.paw - LAYOUT.wordmarkHeight) / 2;
  context.drawImage(wordmark, margin + LAYOUT.paw + 10, markTop, markWidth, LAYOUT.wordmarkHeight);

  const maxWidth = image.width - 2 * margin;
  context.shadowColor = 'rgba(0, 0, 0, 0.8)';
  context.shadowBlur = 6;
  context.shadowOffsetY = 2;
  context.textBaseline = 'alphabetic';
  context.fillStyle = token('--text');
  const titleSize = fitSize(context, lines.title, serif, maxWidth);
  context.font = `${titleSize}px ${serif}`;
  context.fillText(fitText(context, lines.title, maxWidth), margin, LAYOUT.titleBaseline);
  if (lines.composer) {
    context.font = `${LAYOUT.composerSize}px ${sans}`;
    context.fillStyle = token('--text-dim');
    const baseline = LAYOUT.titleBaseline + LAYOUT.composerGap;
    context.fillText(fitText(context, lines.composer, maxWidth), margin, baseline);
  }
}

/**
 * Writes a canvas as a JPEG, and lowers the quality until the file fits
 * `LIMITS.shareImageBytes`. Each quality waits for the one before it, because most images fit at
 * the first quality.
 *
 * @param image The canvas.
 * @param step The index of the quality in {@link JPEG_QUALITIES}.
 * @returns The JPEG.
 * @throws Error when no quality fits the limit.
 */
async function writeJpeg(image: HTMLCanvasElement, step = 0): Promise<Blob> {
  const quality = JPEG_QUALITIES[step];
  if (quality === undefined) {
    throw new Error('No JPEG quality fits the limit of the share image.');
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    image.toBlob(resolve, 'image/jpeg', quality);
  });
  if (blob && blob.size <= LIMITS.shareImageBytes) {
    return blob;
  }
  return writeJpeg(image, step + 1);
}

/**
 * Makes the share image of a piece in the browser of the owner (design 10.4): the frame of the
 * stage with a cover fit, a shade from the top, the paw and the wordmark in `--accent`, the title
 * in `--font-serif`, and the composer. The draw of the stage runs at once, in the task of the
 * render.
 *
 * @param capture The rendered frame of the stage, from `LibraryHost.captureStage()`.
 * @param lines The title lines.
 * @param marks The paw and the wordmark of the logo.
 * @returns The JPEG of `SHARE_IMAGE_SIZE`.
 */
export async function shareImage(
  capture: StageCapture,
  lines: ImageLines,
  marks: LibraryTools['marks'],
): Promise<Blob> {
  const image = drawStage(capture);
  await drawTexts(image, lines, marks);
  return writeJpeg(image);
}
