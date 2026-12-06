import type { AiEvent, EditRequest, GenerateRequest } from '@pawchestra/core/contract/api.ts';
import { ApiFailure, request } from '../client.ts';

/** Sends an AI request and reads its event stream, returning the last event or `null` (design 11.8). */
export async function runAiRequest(
  path: '/ai/generate' | '/ai/edit',
  body: GenerateRequest | EditRequest,
  signal: AbortSignal,
  onEvent: (event: AiEvent) => void,
): Promise<AiEvent | null> {
  const answer = await request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  });
  const reader = answer.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) {
    throw new ApiFailure('network');
  }

  let buffer = '';
  let last: AiEvent | null = null;
  const pump = async (): Promise<void> => {
    const { done, value } = await reader.read();
    if (done) {
      return;
    }
    buffer += value;
    let end = buffer.indexOf('\n\n');
    while (end >= 0) {
      const event = readEvent(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (event) {
        last = event;
        onEvent(event);
      }
      end = buffer.indexOf('\n\n');
    }
    await pump();
  };
  try {
    await pump();
  } catch (error) {
    if (signal.aborted) {
      return null;
    }
    console.error(error);
    throw new ApiFailure('network');
  }
  return last;
}

function readEvent(block: string): AiEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
  if (!data) {
    return null;
  }
  try {
    // SAFETY: the server writes each event as the JSON of an `AiEvent` (design 11.8).
    return JSON.parse(data) as AiEvent;
  } catch {
    return null;
  }
}
