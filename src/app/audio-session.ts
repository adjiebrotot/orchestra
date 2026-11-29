import type { MixName } from '../audio/output-chain.ts';
import type { WorkletPlayer } from '../audio/player.ts';

/** The audio session of Safari (the Audio Session API): its type sets how the page plays sound. */
interface AudioSessionLike {
  type: string;
}

/** The part of `navigator` that {@link playWithSilentSwitch} uses. A test can give a fake. */
interface AudioSessionHost {
  readonly audioSession?: AudioSessionLike;
}

/**
 * Sets the audio session of the page to `playback`, when the browser has the API (design 2.4).
 * On iOS, the silent switch mutes Web Audio, but a page with a `playback` session plays with the
 * switch on, as a music app does. Call it before the page makes its `AudioContext`.
 *
 * @param host The navigator of the page.
 * @returns True if the browser has the API.
 */
export function playWithSilentSwitch(host: AudioSessionHost): boolean {
  if (!host.audioSession) {
    return false;
  }
  host.audioSession.type = 'playback';
  return true;
}

/** The part of `navigator` that {@link warmAudioOutput} uses. A test can give a fake. */
interface MediaDevicesHost {
  /** The media devices. A page that is not a secure context has none. */
  readonly mediaDevices?: Pick<MediaDevices, 'enumerateDevices'>;
}

/**
 * Starts the audio output service of the browser before the page makes its `AudioContext`
 * (design 6.3, 7.2). In Chrome, the first `AudioContext` of a browser waits on the main thread
 * until the audio service starts: about 145 ms on the development Mac. The list of the media
 * devices starts the service with no wait on the main thread, and the next `AudioContext` then
 * takes about 1 ms. The list needs no permission, and the app does not read it.
 *
 * @param host The navigator of the page.
 * @returns A promise that resolves when the list arrives, or at once with no API. It never
 *   rejects.
 */
export async function warmAudioOutput(host: MediaDevicesHost): Promise<void> {
  if (!host.mediaDevices) {
    return;
  }
  await host.mediaDevices.enumerateDevices().catch(() => undefined);
}

/** A started player, with the test of a replaced load. */
export interface StartedPlayer {
  /** The player of the page. */
  readonly player: WorkletPlayer;
  /**
   * Tells if a load failed because a later load replaced it (design 6.8). The page ignores such
   * a failure.
   */
  readonly replaced: (error: Error) => boolean;
}

/**
 * Loads the audio module after the first frame of the scene (design 6.3, 7.2), waits for the
 * audio output service, sets the session for the silent switch of iOS (design 2.4), and creates
 * the player. The app and the game share it.
 *
 * @param output The warm-up of the audio output ({@link warmAudioOutput}).
 * @param mix The mix of the page.
 * @param onError Gets a failure during play.
 * @returns The player and the test of a replaced load.
 */
export async function startPlayer(
  output: Promise<void>,
  mix: MixName,
  onError: (error: Error) => void,
): Promise<StartedPlayer> {
  const { LoadReplacedError, WorkletPlayer } = await import('../audio/player.ts');
  // With the audio service started, the `AudioContext` does not block the main thread.
  await output;
  const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
  playWithSilentSwitch(navigator);
  const player = new WorkletPlayer(baseUrl, onError, mix);
  return { player, replaced: (error) => error instanceof LoadReplacedError };
}

declare global {
  interface Navigator {
    /** The audio session of Safari 16.4 and later. The DOM types of TypeScript do not have it. */
    readonly audioSession?: AudioSessionLike;
  }
}
