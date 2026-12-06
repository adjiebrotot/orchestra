import type { QualityTier } from '@pawchestra/render/quality.ts';
import {
  FPS_WINDOW_MS,
  followFrame,
  frameDue,
  measuredFrameRate,
  renderTier,
  watchTier,
} from './settings.ts';
import type { FrameRateSetting, QualitySetting, TierWatch } from './settings.ts';

/** The time between two updates of the frame rate counter of the settings, in seconds. */
const FPS_COUNTER_SEC = 0.5;

/**
 * The pace of the frames (design 2.6, 2.8): the cap of the setting "Frame rate", the times of the
 * drawn frames for the counter of the settings, and the automatic tier of the setting "Quality".
 */
export class FramePace {
  /** The time of the last drawn frame, in milliseconds, or `null` before the first. */
  #lastDrawMs: number | null = null;
  /** The times of the drawn frames of the last {@link FPS_WINDOW_MS}, in milliseconds. */
  readonly #drawTimes: number[] = [];
  /** The wall time of the last update of the frame rate counter, in seconds. */
  #counterAt = 0;
  /** The automatic tier, from the tier of the device at start (design 2.6). */
  #watch: TierWatch;

  /**
   * Starts the automatic tier at the tier of the device.
   *
   * @param tier The start tier, from `startTier()` of `scene/quality.ts`.
   */
  constructor(tier: QualityTier) {
    this.#watch = watchTier(tier);
  }

  /** The tier of the automatic quality (design 2.6). */
  get autoTier(): QualityTier {
    return this.#watch.tier;
  }

  /** The rate of the drawn frames for the counter of the settings, or `null` (design 2.8). */
  get frameRate(): number | null {
    return measuredFrameRate(this.#drawTimes);
  }

  /**
   * Gives the tier of the renderer for the setting "Quality" (design 2.6).
   *
   * @param setting The value of the setting.
   * @returns The tier.
   */
  renderTier(setting: QualitySetting): QualityTier {
    return renderTier(setting, this.#watch);
  }

  /**
   * Tells if a frame of the browser draws under the setting "Frame rate" (design 2.6), and keeps
   * the times of the drawn frames for the counter of the settings.
   *
   * @param nowMs The time of the frame of the browser, in milliseconds.
   * @param setting The value of the setting "Frame rate".
   * @returns True if the frame draws.
   */
  due(nowMs: number, setting: FrameRateSetting): boolean {
    const due = frameDue(nowMs, this.#lastDrawMs, setting);
    if (due === null) {
      return false;
    }
    this.#lastDrawMs = due;
    const times = this.#drawTimes;
    times.push(nowMs);
    while ((times[0] ?? nowMs) <= nowMs - FPS_WINDOW_MS) {
      times.shift();
    }
    return true;
  }

  /**
   * Measures a frame for the automatic tier, and drops the tier when the frames are slow (design
   * 2.6).
   *
   * @param wallTime The wall time of the frame, in seconds.
   * @param measuring True if the frame counts for the tier.
   * @returns True if the tier changed.
   */
  followTier(wallTime: number, measuring: boolean): boolean {
    const before = this.#watch.tier;
    this.#watch = followFrame(this.#watch, wallTime, measuring);
    return this.#watch.tier !== before;
  }

  /** Starts a new window of the automatic tier after a known stop of the frames (design 2.6). */
  restartTier(): void {
    this.#watch = watchTier(this.#watch.tier);
  }

  /**
   * Tells if the counter of the settings shows a new rate. It changes two times each second, so
   * that it stays readable.
   *
   * @param wallTime The wall time of the frame, in seconds.
   * @returns True if the counter shows the new rate now.
   */
  counterDue(wallTime: number): boolean {
    if (wallTime - this.#counterAt < FPS_COUNTER_SEC) {
      return false;
    }
    this.#counterAt = wallTime;
    return true;
  }
}
