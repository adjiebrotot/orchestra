import { decodeMap } from './map-decode.ts';
import type { MapReply, MapRequest } from './map-decode.ts';

function reply(message: MapReply, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

/**
 * Decodes a body map at a smaller scale, and transfers the bitmap with no copy (design 7.2). A
 * failure gives a `failed` reply.
 */
async function decode(request: MapRequest): Promise<void> {
  try {
    const bitmap = await decodeMap(request.blob, request.scale);
    reply({ type: 'decoded', id: request.id, bitmap }, [bitmap]);
  } catch (error) {
    reply({ type: 'failed', id: request.id, message: String(error) });
  }
}

self.addEventListener('message', (event: MessageEvent<MapRequest>) => {
  void decode(event.data);
});
