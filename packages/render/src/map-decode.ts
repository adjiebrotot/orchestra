const DECODE = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;

/**
 * Decodes the image of a body map at `scale` of each side (design 4.5). The resize of
 * `createImageBitmap()` needs the size of the image, so a smaller map decodes the file first and
 * then resizes that bitmap. The decode of a file runs off the main thread, but the resize of a
 * bitmap runs in the thread of the call (about 20 ms for each map of 2048 × 2048 pixels on the
 * development Mac), so the app resizes in a Worker (`map-worker.ts`).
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

export interface MapRequest {
  readonly id: number;
  readonly blob: Blob;
  /** The scale of each side, smaller than 1. */
  readonly scale: number;
}

/** The Worker transfers the bitmap. */
export type MapReply =
  | { readonly type: 'decoded'; readonly id: number; readonly bitmap: ImageBitmap }
  | { readonly type: 'failed'; readonly id: number; readonly message: string };
