import { pieceGainDb } from '@pawchestra/audio/demo-loudness.ts';
import type { MixName } from '@pawchestra/audio/output-chain.ts';
import type { ClockAnchor } from '@pawchestra/audio/clock.ts';
import type { Player } from '@pawchestra/audio/player.ts';
import { startPlayer, warmAudioOutput } from './audio-session.ts';
import { DEFAULT_SPEED, DEFAULT_VOLUME, volumeGain } from './bar-rules.ts';
import type { Speed } from './bar-rules.ts';
import type { Failure } from './messages.ts';
import type { Piece } from './piece.ts';
import { followSeek, shownSongTime } from './seek.ts';
import { STOPPED, followSongTime, seekPlayState, setPlaying, startPlay } from './transport.ts';
import type { PlayState } from './transport.ts';

export interface Audio {
  readonly player: Player;
  /** True for a `LoadReplacedError`, which the app ignores (design 6.8). */
  readonly replaced: (error: Error) => boolean;
  /**
   * Resumes the audio context in a user gesture, because Safari can reject a resume outside one
   * (design 2.4, 6.8).
   */
  readonly resume: () => void;
  readonly contextState: AudioContextState;
  /** The audio context and the node that a video render records, with the clock anchors. */
  readonly record: () => {
    context: AudioContext;
    tap: AudioNode;
    anchors: () => readonly ClockAnchor[];
  };
}

interface PlaybackHost {
  readonly current: Piece | null;
  /** In seconds. */
  readonly songTime: number;
  onPlay(): void;
  /** `wallTime` is in seconds (design 2.8). */
  onFail(failure: Failure, wallTime: number): void;
}

/** Owns the lazy audio player, the transport state, seek, speed, and volume (design 2.4, 6.5). */
export class Playback {
  readonly #host: PlaybackHost;
  readonly #mix: MixName;
  readonly #output: Promise<void>;
  #audio: Audio | null = null;
  #started = false;
  #state: PlayState = STOPPED;
  /** In song seconds, while the seek has not reached the listener yet. */
  #seekSec: number | null = null;
  #speed: Speed = DEFAULT_SPEED;
  /** From 0 to 100. */
  #volume = DEFAULT_VOLUME;
  #muted = false;

  /**
   * Starts warming the audio output service so the first `AudioContext` does not block (design 6.3,
   * 7.2).
   */
  constructor(host: PlaybackHost, mix: MixName) {
    this.#host = host;
    this.#mix = mix;
    this.#output = warmAudioOutput(navigator);
  }

  get audio(): Audio | null {
    return this.#audio;
  }

  get state(): PlayState {
    return this.#state;
  }

  get playing(): boolean {
    return this.#state.transport.playing;
  }

  get shownSec(): number {
    return shownSongTime(this.#seekSec, this.#host.songTime);
  }

  get speed(): Speed {
    return this.#speed;
  }

  get volume(): number {
    return this.#volume;
  }

  get muted(): boolean {
    return this.#muted;
  }

  get contextState(): AudioContextState | null {
    return this.#audio?.contextState ?? null;
  }

  resume(): void {
    this.#audio?.resume();
  }

  setSpeed(speed: Speed): void {
    this.#speed = speed;
    this.#audio?.player.setRate(speed);
  }

  /** `volume` is from 0 to 100. */
  setVolume(volume: number): void {
    this.#volume = volume;
    this.#muted = false;
    this.#applyVolume();
  }

  toggleMute(): void {
    this.#muted = !this.#muted;
    this.#applyVolume();
  }

  #applyVolume(): void {
    this.#audio?.player.setVolume(volumeGain(this.#volume, this.#muted));
  }

  play(piece: Piece): void {
    const audio = this.#audio;
    if (!audio || piece.samples !== 'ready') {
      return;
    }
    const from = shownSongTime(this.#seekSec, audio.player.now());
    const wallTime = performance.now() / 1000;
    const { durationSec } = piece.score;
    const start = startPlay(
      this.#state,
      from,
      durationSec,
      piece.plan.beats,
      wallTime,
      this.#speed,
    );
    audio.player.play(start.countInSec);
    this.#state = start.state;
    this.#host.onPlay();
    piece.played = true;
    piece.playWhenReady = false;
  }

  pause(): void {
    const audio = this.#audio;
    if (!audio) {
      return;
    }
    const now = audio.player.now();
    audio.player.pause();
    this.#state = setPlaying(this.#state, false, performance.now() / 1000, now);
  }

  seek(songSec: number): void {
    const piece = this.#host.current;
    const audio = this.#audio;
    if (!piece || !audio || piece.samples !== 'ready') {
      return;
    }
    const point = Math.min(Math.max(0, songSec), piece.score.durationSec);
    audio.player.seek(point);
    this.#seekSec = point;
    this.#state = seekPlayState(this.#state, point);
  }

  follow(durationSec: number, wallTime: number): void {
    const songTime = this.#host.songTime;
    this.#seekSec = followSeek(this.#seekSec, songTime);
    this.#state = followSongTime(this.#state, songTime, durationSec, wallTime);
  }

  stop(): void {
    if (this.#state.transport.playing) {
      this.#audio?.player.pause();
    }
    this.#state = STOPPED;
    this.#seekSec = null;
  }

  sendSeats(piece: Piece, changed: readonly number[]): void {
    const player = this.#audio?.player;
    if (player && piece.samples === 'ready') {
      for (const i of changed) {
        player.setSeatAudible(i, piece.audible[i] ?? true);
      }
    }
  }

  /**
   * A load resets the seat flags of the `Player`, so silent seats are sent after load (design 6.6,
   * 6.8).
   */
  #sendSilentSeats(piece: Piece): void {
    const player = this.#audio?.player;
    for (const [i, audible] of piece.audible.entries()) {
      if (!audible) {
        player?.setSeatAudible(i, false);
      }
    }
  }

  #fail(failed: Piece, error: Error, failure: Failure): void {
    console.error(error);
    failed.samples = 'failed';
    failed.playWhenReady = false;
    if (failed === this.#host.current) {
      const wallTime = performance.now() / 1000;
      this.#state = setPlaying(this.#state, false, wallTime, this.#host.songTime);
      this.#seekSec = null;
      this.#host.onFail(failure, wallTime);
    }
  }

  load(loading: Piece): void {
    const audio = this.#audio;
    if (!audio) {
      return;
    }
    const gainDb = pieceGainDb(loading.file, this.#mix);
    const score = { ...loading.score, mix: loading.mix, gainDb };
    loading.loadStartSec = performance.now() / 1000;
    audio.player
      .load(score, (progress) => {
        loading.progress = progress;
      })
      .then(() => {
        loading.samples = 'ready';
        this.#sendSilentSeats(loading);
        if (loading === this.#host.current && loading.playWhenReady) {
          // A draft of the score editor starts at the first bar of its page (design 11.7).
          if (loading.startSec > 0) {
            this.seek(loading.startSec);
          }
          this.play(loading);
        }
      })
      .catch((error: Error) => {
        // The app ignores a load that a later selection replaced (design 6.8).
        if (!audio.replaced(error)) {
          this.#fail(loading, error, 'load');
        }
      });
  }

  retry(failed: Piece): void {
    failed.samples = 'loading';
    failed.progress = null;
    failed.playWhenReady = true;
    if (this.#audio) {
      this.#audio.resume();
      this.load(failed);
    } else {
      this.#start().catch((error: Error) => {
        this.#fail(failed, error, 'load');
      });
    }
  }

  /** Starts the audio module at the first frame of the first piece (design 6.3, 7.2). */
  startOnce(piece: Piece): void {
    if (this.#started) {
      return;
    }
    this.#started = true;
    this.#start().catch((error: Error) => {
      this.#fail(piece, error, 'load');
    });
  }

  async #start(): Promise<void> {
    // A failure during play pauses the transport, so that the animals do not play with no sound.
    // The next load starts a new engine (design 6.8).
    const { player, replaced } = await startPlayer(this.#output, this.#mix, (error) => {
      const piece = this.#host.current;
      if (piece) {
        this.#fail(piece, error, 'play');
      }
    });
    player.setRate(this.#speed);
    player.setVolume(volumeGain(this.#volume, this.#muted));
    this.#audio = {
      player,
      replaced,
      resume: () => {
        // A rejected resume needs no report here: the play after the load resumes again, and
        // `play()` gives a rejection to the error function (design 6.8).
        player.context.resume().catch(() => undefined);
      },
      get contextState() {
        return player.context.state;
      },
      record: () => ({ context: player.context, tap: player.tap, anchors: () => player.anchors }),
    };
    const piece = this.#host.current;
    if (piece) {
      this.load(piece);
    }
  }
}
