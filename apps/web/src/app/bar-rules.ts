import { clamp01 } from '@pawchestra/core/math.ts';

/** In seconds (design 2.3). */
export const BAR_HIDE_SEC = 3;

/** The speeds of the speed menu of the bar (design 2.4, 2.8). */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5] as const;

export type Speed = (typeof SPEEDS)[number];

export const DEFAULT_SPEED: Speed = 1;

export interface BarActivity {
  readonly playing: boolean;
  /** In seconds. */
  readonly idleSec: number;
  readonly focused: boolean;
  readonly hovered: boolean;
  readonly drawerOpen: boolean;
}

/** Tells if the bar shows (design 2.3, 2.8). */
export function barShows(activity: BarActivity): boolean {
  return (
    !activity.playing ||
    activity.idleSec < BAR_HIDE_SEC ||
    activity.focused ||
    activity.hovered ||
    activity.drawerOpen
  );
}

interface UiActivity extends BarActivity {
  readonly cinematic: boolean;
  readonly panelFocused: boolean;
  readonly panelHovered: boolean;
  readonly held: boolean;
}

interface UiShown {
  readonly bar: boolean;
  readonly panels: boolean;
}

/**
 * Tells which parts of the UI show (design 2.3). In Cinematic mode during play, the bar and the
 * drawer hide together so that the film fills the screen.
 */
export function uiShown(activity: UiActivity): UiShown {
  if (!activity.cinematic) {
    return { bar: barShows(activity), panels: true };
  }

  const shown =
    !activity.playing ||
    activity.idleSec < BAR_HIDE_SEC ||
    activity.focused ||
    activity.hovered ||
    activity.panelFocused ||
    activity.panelHovered ||
    activity.held;
  return { bar: shown, panels: shown };
}

export function speedText(speed: Speed): string {
  return `${Number.isInteger(speed) ? speed.toFixed(1) : String(speed)}×`;
}

/** From 0 to 100. */
export const DEFAULT_VOLUME = 100;

/**
 * Gives the gain from 0 to 1 for a slider position from 0 to 100 (design 6.8). The gain is the
 * square of the slider position, so that the loudness changes evenly along the slider.
 */
export function volumeGain(volume: number, muted: boolean): number {
  if (muted) {
    return 0;
  }
  const share = clamp01(volume / 100);
  return share * share;
}
