import type { LoadProgress } from '@pawchestra/audio/player.ts';
import type { FirstScreenView } from '../ui/first-screen.ts';

export type SampleState = 'loading' | 'ready' | 'failed';

export interface PieceStatus {
  readonly samples: SampleState;
  readonly playing: boolean;
  readonly playWhenReady: boolean;
  readonly played: boolean;
}

/** Gives the status before the first piece shows (design 2.2). */
export function noPieceStatus(fileFailed: boolean, playWhenShown: boolean): PieceStatus {
  return {
    samples: fileFailed ? 'failed' : 'loading',
    playing: false,
    playWhenReady: !fileFailed && playWhenShown,
    played: false,
  };
}

type PlayAction = 'play' | 'pause' | 'wait' | 'cancel' | 'retry';

/** Gives the action of a click on the play button (design 2.4). */
export function playAction(status: PieceStatus): PlayAction {
  if (status.samples === 'failed') {
    return 'retry';
  }
  if (status.samples === 'loading') {
    return status.playWhenReady ? 'cancel' : 'wait';
  }
  return status.playing ? 'pause' : 'play';
}

/** Shows "Pause" while waiting for samples so a second click cancels the wait. */
export function playLabel(status: PieceStatus): 'Play' | 'Pause' {
  return waitsForSamples(status) || (status.samples === 'ready' && status.playing)
    ? 'Pause'
    : 'Play';
}

export function atSongEnd(status: PieceStatus, songSec: number, durationSec: number): boolean {
  return status.samples === 'ready' && status.played && !status.playing && songSec >= durationSec;
}

function waitsForSamples(status: PieceStatus): boolean {
  return status.samples === 'loading' && status.playWhenReady;
}

export function showsFirstScreen(status: PieceStatus): boolean {
  return !status.played;
}

export const INTRO_TEXT =
  'An orchestra of animals plays classical music. It also plays your MIDI file.';

export const SELECT_PIECE_TEXT = 'Select music';

export const WATCH_FILM_TEXT = 'Watch as a film';

export const LOADING_TEXT = 'Loading';

export const INSTRUMENTS_TEXT = 'Loading instruments';

export const WAIT_TEXT = 'The music starts after the load.';

/**
 * Share of the load ring that turns until the bytes pass it, so the ring does not jump back (design
 * 2.8).
 */
export const PENDING_SHARE = 0.15;

/** In seconds (design 2.8). */
export const SIZE_AFTER_SEC = 10;

function megabytes(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}

/** Gives the load text of the first screen, with `loadSec` in seconds (design 2.8). */
export function loadText(progress: LoadProgress | null, pieceShown: boolean, loadSec = 0): string {
  if (!pieceShown) {
    return LOADING_TEXT;
  }
  if (!progress || progress.total === 0) {
    return INSTRUMENTS_TEXT;
  }
  const count = `${INSTRUMENTS_TEXT}: ${progress.done} of ${progress.total}`;
  if (loadSec < SIZE_AFTER_SEC || progress.totalBytes <= 0) {
    return count;
  }
  return `${count} (${megabytes(progress.bytes)} of ${megabytes(progress.totalBytes)} MB)`;
}

/**
 * Gives the state of the first screen in one frame, with `loadSec` in seconds (design 2.2, 2.8).
 */
export function firstScreenView(
  status: PieceStatus,
  progress: LoadProgress | null,
  pieceShown: boolean,
  sessionPlayed = false,
  loadSec = 0,
): FirstScreenView {
  const loading = status.samples === 'loading';
  const waiting = waitsForSamples(status);
  const share = loadShare(progress);
  const pending = loading && share < PENDING_SHARE;
  const text = loading ? loadText(progress, pieceShown, loadSec) : '';
  return {
    shown: showsFirstScreen(status),
    loading,
    waiting,
    pending,
    intro: !sessionPlayed,
    playLabel: playLabel(status),
    loadShare: pending ? PENDING_SHARE : share,
    loadText: waiting ? `${text}\n${WAIT_TEXT}` : text,
  };
}

/** From 0 to 1 (design 2.8). */
export function loadShare(progress: LoadProgress | null): number {
  if (!progress) {
    return 0;
  }
  if (progress.totalBytes > 0) {
    return Math.min(1, progress.bytes / progress.totalBytes);
  }
  return progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;
}
