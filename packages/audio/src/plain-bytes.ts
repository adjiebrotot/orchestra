import { fetchOk } from './fetch-ok.ts';

/**
 * Removes the gzip layer if present. The build gzips each preset and demo file in place
 * (design 6.2, 8.3), and GitHub Pages sends them with no `Content-Encoding`, while the dev server
 * sends plain files. A gzip file starts with `1f 8b` (RFC 1952), an SF3 file with `RIFF`, and a
 * MIDI file with `MThd`.
 */
export async function plainBytes(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 2));
  if (head[0] !== 0x1f || head[1] !== 0x8b) {
    return buffer;
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function fetchPlainBytes(url: string | URL): Promise<Uint8Array> {
  const response = await fetchOk(url);
  return new Uint8Array(await plainBytes(await response.arrayBuffer()));
}
