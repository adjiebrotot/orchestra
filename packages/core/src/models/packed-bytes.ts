export interface ByteReader {
  readonly bytes: Uint8Array;
  at: number;
}

export function byteReader(packed: string): ByteReader {
  // A plain loop is several times faster than Uint8Array.from() with a map function.
  const text = atob(packed);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i);
  }
  return { bytes, at: 0 };
}

export function toBase64(bytes: readonly number[]): string {
  // Chunked because String.fromCharCode takes a limited number of arguments.
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  }
  return btoa(text);
}

/** Appends an unsigned LEB128 integer to `out`. */
export function writeVarint(out: number[], value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`The number ${value} is not an integer of at least 0.`);
  }

  let rest = value;
  while (rest >= 0x80) {
    out.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  out.push(rest);
}

/** Maps signed integers 0, -1, 1, -2 to 0, 1, 2, 3. */
export function zigzag(value: number): number {
  return value < 0 ? -2 * value - 1 : 2 * value;
}

export function readByte(reader: ByteReader): number {
  const byte = reader.bytes[reader.at];
  if (byte === undefined) {
    throw new Error('The packed mesh ends early.');
  }

  reader.at += 1;
  return byte;
}

/** Reads an unsigned LEB128 integer ({@link writeVarint}). */
export function readVarint(reader: ByteReader): number {
  let value = 0;
  let scale = 1;
  for (;;) {
    const byte = readByte(reader);
    value += (byte & 0x7f) * scale;
    if (byte < 0x80) {
      return value;
    }
    scale *= 0x80;
  }
}

export function unzigzag(value: number): number {
  return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
}
