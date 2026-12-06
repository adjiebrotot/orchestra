/** The options of each decode: the map keeps its bytes, with no color change and no alpha. */
const DECODE = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;

/**
 * Decodes the image of a body map at a scale of each side (design 4.5). The resize of
 * `createImageBitmap()` needs the size of the image, so a smaller map decodes the file first and
 * then resizes that bitmap. A browser that ignores the resize gives the full size. The decode of
 * a file runs off the main thread, but the resize of a bitmap runs in the thread of the call: on
 * the main thread, it took about 20 ms for each map of 2048 × 2048 pixels on the development Mac.
 * Thus the app resizes in a Worker (`scene/map-worker.ts`).
 *
 * @param blob The image file.
 * @param scale The scale of each side: 1, or a smaller part.
 * @returns The bitmap.
 */
export async function decodeMap(blob: Blob, scale: number): Promise<ImageBitmap> {
  const full = await createImageBitmap(blob, DECODE);
  if (scale >= 1) {
    return full;
  }

  const small = await createImageBitmap(full, {
    ...DECODE,
    resizeWidth: Math.max(1, Math.round(full.width * scale)),
    resizeHeight: Math.max(1, Math.round(full.height * scale)),
    resizeQuality: 'high',
  });
  full.close();
  return small;
}

/** A request from the main thread to the Worker of the maps. */
export interface MapRequest {
  /** An id that the reply repeats. */
  readonly id: number;
  /** The image file. */
  readonly blob: Blob;
  /** The scale of each side: a part smaller than 1. */
  readonly scale: number;
}

/** A reply of the Worker of the maps. The Worker transfers the bitmap. */
export type MapReply =
  | { readonly type: 'decoded'; readonly id: number; readonly bitmap: ImageBitmap }
  | { readonly type: 'failed'; readonly id: number; readonly message: string };
