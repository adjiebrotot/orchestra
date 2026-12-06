import { pieceGainDb } from '@pawchestra/audio/demo-loudness.ts';
import type { MixName } from '@pawchestra/audio/output-chain.ts';
import type { Player } from '@pawchestra/audio/player.ts';
import { startPlayer, warmAudioOutput } from './audio-session.ts';
import { DEFAULT_SPEED, DEFAULT_VOLUME, volumeGain } from './bar-rules.ts';
import type { Speed } from './bar-rules.ts';
import type { Failure } from './messages.ts';
import type { Piece } from './piece.ts';
import { followSeek, shownSongTime } from './seek.ts';
import { STOPPED, followSongTime, seekPlayState, setPlaying, startPlay } from './transport.ts';
import type { PlayState } from './transport.ts';

/** The audio of the page: the `Player` and its helpers, from the module that loads late. */
export interface Audio {
  /** The player of the page. */
  readonly player: Player;
  /**
   * Tells if a load failed because a later load replaced it (design 6.8).
   *
   * @param error The error of the load.
   * @returns True for a `LoadReplacedError`, which the app ignores.
   */
  readonly replaced: (error: Error) => boolean;
  /**
   * Resumes the suspended audio context in a user gesture. A click that waits for the samples
   * calls it, because Safari can reject a resume outside a user gesture (design 2.4, 6.8).
   */
  readonly resume: () => void;
  /** Gives the state of the audio context: the agent tools test the autoplay rule (12.5). */
  readonly contextState: () => AudioContextState;
}

/** The parts of the app that {@link Playback} uses. */
interface PlaybackHost {
  /**
   * Gives the current piece.
   *
   * @returns The piece, or `null` before the first piece.
   */
  current(): Piece | null;
  /**
   * Gives the song time of `Player.now()` in the last frame. The frame of the app reads it.
   *
   * @returns The song time, in seconds.
   */
  songTime(): number;
  /** Runs at each play, after the start of the count-in. */
  onPlay(): void;
  /**
   * Shows the failure of the audio of the current piece (design 2.8).
   *
   * @param failure `load` for the audio module or the samples, `play` for a later failure.
   * @param wallTime The wall time of the failure, in seconds.
   */
  onFail(failure: Failure, wallTime: number): void;
}

/**
 * The audio and the transport of the page (design 2.4, 6.5): the `Player` of the late audio
 * module, the play state of the poses, the seek point, the speed, and the volume. It loads the
 * samples of each piece, and pauses the transport after a failure.
 */
export class Playback {
  /** The parts of the app that the playback uses. */
  readonly #host: PlaybackHost;
  /** The mix preset of the session, from the query `mix` (design 6.8). */
  readonly #mix: MixName;
  /** The start of the audio output service, which the `AudioContext` waits for (design 6.3). */
  readonly #output: Promise<void>;
  /** The audio, or `null` until the audio module loads. */
  #audio: Audio | null = null;
  /** True after the first start of the audio module. */
  #started = false;
  /** The play state of the transport of the poses. */
  #state: PlayState = STOPPED;
  /** The seek point that the listener does not hear yet, or `null` (`app/seek.ts`). */
  #seekSec: number | null = null;
  /** The speed of the bar (design 2.4). */
  #speed: Speed = DEFAULT_SPEED;
  /** The position of the volume slider, from 0 to 100 (design 2.8). */
  #volume = DEFAULT_VOLUME;
  /** True while the mute button is on. */
  #muted = false;

  /**
   * Starts the audio output service of the browser (`warmAudioOutput()`). Make it at the start
   * of the app, so that the first `AudioContext` does not wait (design 6.3, 7.2).
   *
   * @param host The parts of the app that the playback uses.
   * @param mix The mix preset of the session.
   */
  constructor(host: PlaybackHost, mix: MixName) {
    this.#host = host;
    this.#mix = mix;
    this.#output = warmAudioOutput(navigator);
  }

  /** The audio, or `null` until the audio module loads. */
  get audio(): Audio | null {
    return this.#audio;
  }

  /** The play state of the transport of the poses. */
  get state(): PlayState {
    return this.#state;
  }

  /** True while the transport plays, also in the count-in. */
  get playing(): boolean {
    return this.#state.transport.playing;
  }

  /** The song time that the bar shows: the seek point that the listener does not hear yet. */
  get shownSec(): number {
    return shownSongTime(this.#seekSec, this.#host.songTime());
  }

  /** The speed of the bar (design 2.4). */
  get speed(): Speed {
    return this.#speed;
  }

  /** The position of the volume slider, from 0 to 100 (design 2.8). */
  get volume(): number {
    return this.#volume;
  }

  /** True while the mute button is on. */
  get muted(): boolean {
    return this.#muted;
  }

  /** The state of the audio context, or `null` before the audio module loads (design 12.5). */
  get contextState(): AudioContextState | null {
    return this.#audio?.contextState() ?? null;
  }

  /** Resumes the suspended audio context in a user gesture (design 2.4, 6.8). */
  resume(): void {
    this.#audio?.resume();
  }

  /**
   * Sets the speed of the bar (design 2.4).
   *
   * @param speed The new speed.
   */
  setSpeed(speed: Speed): void {
    this.#speed = speed;
    this.#audio?.player.setRate(speed);
  }

  /**
   * Moves the volume slider (design 2.8): the slider and the up and the down arrow keys. A move of
   * the volume turns the mute button off.
   *
   * @param volume The new position of the volume slider, from 0 to 100.
   */
  setVolume(volume: number): void {
    this.#volume = volume;
    this.#muted = false;
    this.#applyVolume();
  }

  /** Turns the mute button on or off (design 2.8): the mute button and the key M. */
  toggleMute(): void {
    this.#muted = !this.#muted;
    this.#applyVolume();
  }

  /** Sends the gain of the volume slider and the mute button to the `Player`. */
  #applyVolume(): void {
    this.#audio?.player.setVolume(volumeGain(this.#volume, this.#muted));
  }

  /**
   * Plays the piece, and records the change in the transport of the pose. A play starts the
   * count-in from the start point (design 5.4, 6.5): the seek point that the listener does not
   * hear yet, else the song time of the `Player`.
   *
   * @param piece The current piece, with its samples ready.
   */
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

  /** Pauses the piece. A pause in the count-in goes back to the start point and the rest pose. */
  pause(): void {
    const audio = this.#audio;
    if (!audio) {
      return;
    }
    const now = audio.player.now();
    audio.player.pause();
    this.#state = setPlaying(this.#state, false, performance.now() / 1000, now);
  }

  /**
   * Seeks the current piece (design 6.5). A seek during play ends the count-in.
   *
   * @param songSec The seek point, in song seconds.
   */
  seek(songSec: number): void {
    const piece = this.#host.current();
    const audio = this.#audio;
    if (!piece || !audio || piece.samples !== 'ready') {
      return;
    }
    const point = Math.min(Math.max(0, songSec), piece.score.durationSec);
    audio.player.seek(point);
    this.#seekSec = point;
    this.#state = seekPlayState(this.#state, point);
  }

  /**
   * Follows the song time of a frame: the seek point goes when the listener hears it, and the
   * transport pauses at the song end (design 6.5).
   *
   * @param durationSec The length of the current piece, in seconds.
   * @param wallTime The wall time of the frame, in seconds.
   */
  follow(durationSec: number, wallTime: number): void {
    const songTime = this.#host.songTime();
    this.#seekSec = followSeek(this.#seekSec, songTime);
    this.#state = followSongTime(this.#state, songTime, durationSec, wallTime);
  }

  /** Stops the old piece before a new piece shows: the transport goes back to the start. */
  stop(): void {
    if (this.#state.transport.playing) {
      this.#audio?.player.pause();
    }
    this.#state = STOPPED;
    this.#seekSec = null;
  }

  /**
   * Gives the `Player` the seats whose audibility changed (design 6.6). While the samples load,
   * the `Player` gets the silent seats when they are ready.
   *
   * @param piece The current piece, with its new audibility.
   * @param changed The seats that changed.
   */
  sendSeats(piece: Piece, changed: readonly number[]): void {
    const player = this.#audio?.player;
    if (player && piece.samples === 'ready') {
      for (const i of changed) {
        player.setSeatAudible(i, piece.audible[i] ?? true);
      }
    }
  }

  /**
   * Sends the silent seats of a piece to the `Player` after its samples load. A load resets the
   * seat flags of the `Player`, and a flag before the load has no effect on the new score
   * (design 6.6, 6.8).
   *
   * @param piece The piece with its samples ready.
   */
  #sendSilentSeats(piece: Piece): void {
    const player = this.#audio?.player;
    for (const [i, audible] of piece.audible.entries()) {
      if (!audible) {
        player?.setSeatAudible(i, false);
      }
    }
  }

  /**
   * Pauses the transport after a failure, and offers a retry on the play buttons and in the message
   * of the failure (design 2.8). The console gets the error.
   *
   * @param failed The piece whose audio failed.
   * @param error The error.
   * @param failure `load` for the audio module or the samples, `play` for a later failure.
   */
  #fail(failed: Piece, error: Error, failure: Failure): void {
    console.error(error);
    failed.samples = 'failed';
    failed.playWhenReady = false;
    if (failed === this.#host.current()) {
      const wallTime = performance.now() / 1000;
      this.#state = setPlaying(this.#state, false, wallTime, this.#host.songTime());
      this.#seekSec = null;
      this.#host.onFail(failure, wallTime);
    }
  }

  /**
   * Loads the samples of a piece into the `Player`. The piece starts when its samples are ready
   * and its `playWhenReady` is true (design 2.2).
   *
   * @param loading The piece.
   */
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
        if (loading === this.#host.current() && loading.playWhenReady) {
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

  /**
   * Starts the audio module again, or loads the samples again, after a failure. A click on play
   * asks for it, so the piece starts when its samples are ready.
   *
   * @param failed The piece whose audio failed.
   */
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

  /**
   * Starts the audio module at the first frame of the first piece (design 6.3, 7.2). Each later
   * call does nothing.
   *
   * @param piece The current piece.
   */
  startOnce(piece: Piece): void {
    if (this.#started) {
      return;
    }
    this.#started = true;
    this.#start().catch((error: Error) => {
      this.#fail(piece, error, 'load');
    });
  }

  /**
   * Loads the audio module after the first frame of the scene (design 6.3, 7.2), creates the
   * `Player` with the speed and the volume of the bar, and loads the samples of the current
   * piece before the first click.
   */
  async #start(): Promise<void> {
    // A failure during play pauses the transport, so that the animals do not play with no sound.
    // The next load starts a new engine (design 6.8).
    const { player, replaced } = await startPlayer(this.#output, this.#mix, (error) => {
      const piece = this.#host.current();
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
      contextState: () => player.context.state,
    };
    const piece = this.#host.current();
    if (piece) {
      this.load(piece);
    }
  }
}
