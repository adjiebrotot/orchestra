import type { QualityTier } from '@pawchestra/render/quality.ts';
import {
  FPS_WINDOW_MS,
  followFrame,
  frameDue,
  measuredFrameRate,
  renderTier,
  stillTier,
  watchTier,
} from './settings.ts';
import type { FrameRateSetting, QualitySetting, TierWatch } from './settings.ts';

const FPS_COUNTER_SEC = 0.5;

/** Tracks the frame-rate cap, the FPS counter, and the automatic quality tier (design 2.6, 2.8). */
export class FramePace {
  #lastDrawMs: number | null = null;
  /** In milliseconds. */
  readonly #drawTimes: number[] = [];
  /** In wall seconds. */
  #counterAt = 0;
  #watch: TierWatch;

  readonly #start: QualityTier;

  constructor(tier: QualityTier) {
    this.#start = tier;
    this.#watch = watchTier(tier);
  }

  get autoTier(): QualityTier {
    return this.#watch.tier;
  }

  get frameRate(): number | null {
    return measuredFrameRate(this.#drawTimes);
  }

  renderTier(setting: QualitySetting): QualityTier {
    return renderTier(setting, this.#watch);
  }

  stillTier(setting: QualitySetting): QualityTier {
    return stillTier(setting, this.#watch, this.#start);
  }

  /** `nowMs` is in milliseconds. */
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

  /** `wallTime` is in seconds. */
  followTier(wallTime: number, measuring: boolean): boolean {
    const before = this.#watch.tier;
    this.#watch = followFrame(this.#watch, wallTime, measuring);
    return this.#watch.tier !== before;
  }

  restartTier(): void {
    this.#watch = watchTier(this.#watch.tier);
  }

  /** `wallTime` is in seconds. */
  counterDue(wallTime: number): boolean {
    if (wallTime - this.#counterAt < FPS_COUNTER_SEC) {
      return false;
    }
    this.#counterAt = wallTime;
    return true;
  }
}
