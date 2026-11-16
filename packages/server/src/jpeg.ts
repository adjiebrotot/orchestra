/** The size of an image, in pixels. */
export interface ImageSize {
  /** The width. */
  readonly width: number;
  /** The height. */
  readonly height: number;
}

/** The markers of a JPEG frame header (SOF0 to SOF15), with no DHT, JPG, and DAC. */
const FRAME_MARKERS: ReadonlySet<number> = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** The markers with no length field: TEM and RST0 to RST7. */
const BARE_MARKERS: ReadonlySet<number> = new Set([
  0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7,
]);

/** The start of scan and the end of the image. A frame header comes before both. */
const SCAN_OR_END: ReadonlySet<number> = new Set([0xda, 0xd9]);

/**
 * Reads the size of a JPEG file from its frame header (design 10.4). The server accepts a share
 * image only with the exact size, and it reads no pixel.
 *
 * @param bytes The bytes of the file.
 * @returns The size, or `null` for bytes that are no JPEG file with a frame header.
 */
export function jpegSize(bytes: Uint8Array): ImageSize | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let at = 2;
  while (at + 3 < bytes.length) {
    if (bytes[at] !== 0xff) {
      return null;
    }
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      // A fill byte before a marker.
      at += 1;
      continue;
    }
    if (BARE_MARKERS.has(marker)) {
      at += 2;
      continue;
    }
    if (SCAN_OR_END.has(marker)) {
      return null;
    }

    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
    if (FRAME_MARKERS.has(marker)) {
      if (length < 7 || at + 8 >= bytes.length) {
        return null;
      }
      const height = ((bytes[at + 5] ?? 0) << 8) | (bytes[at + 6] ?? 0);
      const width = ((bytes[at + 7] ?? 0) << 8) | (bytes[at + 8] ?? 0);
      return { width, height };
    }
    if (length < 2) {
      return null;
    }
    at += 2 + length;
  }
  return null;
}
