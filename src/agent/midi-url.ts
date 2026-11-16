/**
 * Gives the problem of the URL of a MIDI file for the tool `play_midi` (design 12.5), with no
 * request. The URL has the scheme `https:`, or the origin of the page. A path such as
 * `/demos/x.mid` is on the origin of the page. It reads no clock and no DOM.
 *
 * @param text The URL that the agent gives.
 * @param pageOrigin The origin of the page, such as `https://www.pawchestra.com`.
 * @returns The URL, or the message of its problem.
 */
export function midiUrlProblem(
  text: string,
  pageOrigin: string,
): { readonly url: URL } | { readonly message: string } {
  let url: URL;
  try {
    url = new URL(text, pageOrigin);
  } catch {
    return { message: 'The field url is not a valid URL.' };
  }
  if (url.username !== '' || url.password !== '') {
    return { message: 'The URL must not hold a user name or a password.' };
  }
  if (url.protocol !== 'https:' && url.origin !== pageOrigin) {
    return {
      message: 'The URL must use https:, or the origin of this page. Send the file as base64.',
    };
  }
  return { url };
}

/** The functions and the limits of a load of a MIDI file. */
export interface MidiFetch {
  /** Removes a gzip layer: `plainBytes()` of `audio/plain-bytes.ts` (design 7.2). */
  readonly plainBytes: (buffer: ArrayBuffer) => Promise<ArrayBuffer>;
  /** The largest file, in bytes (design 3.3). */
  readonly maxBytes: number;
  /** The longest load, in milliseconds. */
  readonly timeoutMs: number;
}

/**
 * Reads the body of an answer, and stops above a size.
 *
 * @param answer The answer.
 * @param maxBytes The largest size, in bytes.
 * @returns The bytes, or `null` above the size.
 */
async function readCapped(answer: Response, maxBytes: number): Promise<Uint8Array | null> {
  const reader = answer.body?.getReader();
  if (!reader) {
    return new Uint8Array(0);
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- a stream gives its parts one by one.
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.length;
    if (size > maxBytes) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the read ends here.
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

/**
 * Loads a MIDI file from a URL that {@link midiUrlProblem} accepted (design 12.5). The request
 * sends no cookie and no referrer. The read stops above the size limit and after the time limit,
 * and it removes a gzip layer. A browser hides the cause of a failed read, so the message names
 * the network and CORS.
 *
 * @param url The URL.
 * @param limits The functions and the limits.
 * @returns The bytes, or the message of the failure for the agent.
 */
export async function fetchMidi(
  url: URL,
  limits: MidiFetch,
): Promise<
  { readonly bytes: Uint8Array } | { readonly message: string; readonly tooLarge?: true }
> {
  const seconds = Math.round(limits.timeoutMs / 1000);
  const tooLarge = {
    message: `The file is larger than ${limits.maxBytes} bytes.`,
    tooLarge: true,
  } as const;
  try {
    const answer = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(limits.timeoutMs),
    });
    if (!answer.ok) {
      return { message: `The host answered with the HTTP status ${answer.status}.` };
    }
    const read = await readCapped(answer, limits.maxBytes);
    if (!read) {
      return tooLarge;
    }
    const plain = new Uint8Array(await limits.plainBytes(read.slice().buffer));
    return plain.length > limits.maxBytes ? tooLarge : { bytes: plain };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return { message: `The file did not load in ${seconds} seconds.` };
    }
    return {
      message:
        'The file did not load. The network failed, or the host does not permit CORS. Send the file as base64.',
    };
  }
}
