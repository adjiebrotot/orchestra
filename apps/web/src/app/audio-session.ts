import type { MixName } from '@pawchestra/audio/output-chain.ts';
import type { WorkletPlayer } from '@pawchestra/audio/player.ts';

interface AudioSessionLike {
  type: string;
}

interface AudioSessionHost {
  readonly audioSession?: AudioSessionLike;
}

/**
 * Sets the Safari audio session to `playback` so iOS plays with the silent switch on (design 2.4).
 * Call it before the page makes its `AudioContext`.
 */
export function playWithSilentSwitch(host: AudioSessionHost): boolean {
  if (!host.audioSession) {
    return false;
  }
  host.audioSession.type = 'playback';
  return true;
}

interface MediaDevicesHost {
  readonly mediaDevices?: Pick<MediaDevices, 'enumerateDevices'>;
}

/**
 * Starts the audio output service before creating `AudioContext` (design 6.3, 7.2). In Chrome,
 * the first `AudioContext` blocked the main thread for about 145 ms; calling `enumerateDevices()`
 * first starts the service off the main thread so the next `AudioContext` takes about 1 ms.
 */
export async function warmAudioOutput(host: MediaDevicesHost): Promise<void> {
  if (!host.mediaDevices) {
    return;
  }
  await host.mediaDevices.enumerateDevices().catch(() => undefined);
}

interface StartedPlayer {
  readonly player: WorkletPlayer;
  /** True when a later load replaced this load (design 6.8). */
  readonly replaced: (error: Error) => boolean;
}

/** Loads the audio module after the first frame and creates the player (design 2.4, 6.3, 7.2). */
export async function startPlayer(
  output: Promise<void>,
  mix: MixName,
  onError: (error: Error) => void,
): Promise<StartedPlayer> {
  const { LoadReplacedError, WorkletPlayer } = await import('@pawchestra/audio/player.ts');
  // With the audio service started, the `AudioContext` does not block the main thread.
  await output;
  const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
  playWithSilentSwitch(navigator);
  const player = new WorkletPlayer(baseUrl, onError, mix);
  return { player, replaced: (error) => error instanceof LoadReplacedError };
}

declare global {
  interface Navigator {
    /** Safari 16.4 and later. It is not in the DOM types of TypeScript. */
    readonly audioSession?: AudioSessionLike;
  }
}
