import type { QualityTier } from '@pawchestra/render/quality.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import type { SectionSize } from '@pawchestra/core/score/types.ts';

/** The value of the setting "Quality" (design 2.6). */
export type QualitySetting = 'auto' | 'studio' | 'high' | 'medium' | 'low';

const SETTING_OF_TIER = {
  studio: 'studio',
  high: 'high',
  medium: 'medium',
  'medium-125': 'medium',
  'medium-100': 'medium',
  low: 'low',
} as const satisfies Readonly<Record<QualityTier, QualitySetting>>;

export interface SettingOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export const SCENE_OPTIONS = [
  { value: 'hall', label: 'Concert hall' },
  { value: 'wood-hall', label: 'Wood hall' },
  { value: 'christmas-town', label: 'Town' },
  { value: 'sunny-island', label: 'Island' },
] as const satisfies readonly SettingOption<SceneId>[];

export const SECTION_SIZE_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'one-per-part', label: 'One per part' },
  { value: 'full', label: 'Full' },
] as const satisfies readonly SettingOption<SectionSize>[];

export const QUALITY_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'studio', label: 'Studio' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
] as const satisfies readonly SettingOption<QualitySetting>[];

export type FrameRateSetting = 'auto' | '60' | '30';

export const FRAME_RATE_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: '60', label: '60 fps' },
  { value: '30', label: '30 fps' },
] as const satisfies readonly SettingOption<FrameRateSetting>[];

export type NoteLightsSetting = 'off' | 'on';

export type SheetSetting = 'off' | 'on';

export type NotesSetting = 'off' | 'note-lights' | 'sheet';

export const NOTES_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'note-lights', label: 'Note lights' },
  { value: 'sheet', label: 'Sheet music' },
] as const satisfies readonly SettingOption<NotesSetting>[];

export function notesSetting(noteLights: NoteLightsSetting, sheet: SheetSetting): NotesSetting {
  if (sheet === 'on') {
    return 'sheet';
  }
  return noteLights === 'on' ? 'note-lights' : 'off';
}

export type WireframeSetting = 'off' | 'on';

export const WIREFRAME_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
] as const satisfies readonly SettingOption<WireframeSetting>[];

/** The help line below each setting (design 2.8). */
export const SETTING_HELP = {
  scene:
    'The place around the stage. Wood hall puts it in a modern hall of curved maple shells. Town puts it in the Christmas market of an old Nordic town, under a great lit tree. Island puts it on the beach of a tropical island on a sunny day.',
  notes:
    'Note lights show the notes of each instrument as lights at the bottom of the page. Sheet music shows the score above the bar. The keys N and S also turn them on and off.',
  sectionSize:
    'The number of animals in the strings and the choir. Auto gives full sections to an orchestral file.',
  quality:
    'A lower quality makes the motion smoother on a slow device. Auto lowers the quality when the frames are slow. Studio is for a 4K screen and a fast graphics card.',
  frameRate:
    'Auto draws a frame at each refresh of the display. A cap of 60 or 30 fps uses less power.',
  wireframe: 'Shows each mesh as a wireframe with the bone armature of each animal.',
  noPig: 'A bear plays the horns in place of the pig.',
} as const;

/** Allows early frames from display jitter under a frame-rate cap. */
const CAP_TOLERANCE = 0.1;

/**
 * Returns the next reference timestamp in milliseconds when a frame should draw, or `null` to
 * skip (design 2.6). Advances by `interval` so the mean rate stays at the cap on any refresh rate.
 */
export function frameDue(
  nowMs: number,
  lastMs: number | null,
  setting: FrameRateSetting,
): number | null {
  if (setting === 'auto' || lastMs === null) {
    return nowMs;
  }
  const interval = 1000 / Number(setting);
  const elapsed = nowMs - lastMs;
  if (elapsed < interval * (1 - CAP_TOLERANCE)) {
    return null;
  }
  // After a long stop of the frames, for example in a hidden tab, the count starts again.
  return elapsed < 2 * interval ? lastMs + interval : nowMs;
}

export const FPS_WINDOW_MS = 1000;

/** Gives the frame rate in frames per second for timestamps in milliseconds (design 2.8). */
export function measuredFrameRate(times: readonly number[]): number | null {
  const last = times.at(-1);
  if (last === undefined) {
    return null;
  }
  const recent = times.filter((time) => time > last - FPS_WINDOW_MS);
  const first = recent[0];
  if (first === undefined || recent.length < 2 || last === first) {
    return null;
  }
  return ((recent.length - 1) * 1000) / (last - first);
}

export interface AutoLabels {
  readonly sectionSize: string;
  readonly quality: string;
}

export function autoLabels(orchestral: boolean | null, tier: QualityTier): AutoLabels {
  const label = <T extends string>(options: readonly SettingOption<T>[], value: T): string =>
    `Auto (${options.find((option) => option.value === value)?.label ?? value})`;
  return {
    sectionSize:
      orchestral === null
        ? 'Auto'
        : label(SECTION_SIZE_OPTIONS, orchestral ? 'full' : 'one-per-part'),
    quality: label(QUALITY_OPTIONS, SETTING_OF_TIER[tier]),
  };
}

/** Slow threshold above the display interval: 18 ms at 60 Hz, 9 ms at 120 Hz (design 2.6). */
const SLOW_SHARE = 1.08;

const TIER_WINDOW_SEC = 2;

/** Trims each end so a few long frames, such as a scene build, do not drop the tier. */
const TRIM_SHARE = 0.05;

/** Steady capped frame intervals in seconds that a lower tier cannot speed up (design 2.6). */
const CAPPED_FRAME_SECS = [1 / 50, 1 / 30] as const;

const CAPPED_SPREAD = 0.2;

const CAPPED_SHARE = 0.9;

/** A 60 Hz display (16.7 ms) lies in the 50 Hz band (16 to 24 ms), but 17% from 20 ms. */
const CAPPED_MEAN_SPREAD = 0.1;

const DISPLAY_60_SEC = 1 / 60;

/** The browser gives no refresh rate, so the tier infers fast displays from frame intervals. */
const FAST_DISPLAY_RATES = [240, 165, 144, 120] as const;

const RATE_BAND = 0.06;

const RATE_SHARE = 0.15;

export interface TierWatch {
  readonly tier: QualityTier;
  /** In wall seconds, or `null` for no window. */
  readonly windowStart: number | null;
  /** In wall seconds. */
  readonly lastFrame: number;
  /** In seconds; {@link followFrame} appends in place. */
  readonly intervals: number[];
}

export function watchTier(tier: QualityTier): TierWatch {
  return { tier, windowStart: null, lastFrame: 0, intervals: [] };
}

/** Medium lowers the pixel ratio first and drops post effects only at low (design 2.6). */
const LOWER_TIER = {
  studio: 'high',
  high: 'medium',
  medium: 'medium-125',
  'medium-125': 'medium-100',
  'medium-100': 'low',
  low: 'low',
} as const satisfies Readonly<Record<QualityTier, QualityTier>>;

function displayInterval(kept: readonly number[]): number {
  for (const rate of FAST_DISPLAY_RATES) {
    const interval = 1 / rate;
    const inBand = kept.filter((value) => Math.abs(value - interval) <= RATE_BAND * interval);
    if (inBand.length >= RATE_SHARE * kept.length) {
      return interval;
    }
  }
  return DISPLAY_60_SEC;
}

/** Tells if a window of intervals in seconds is slow (design 2.6). */
export function slowWindow(intervals: readonly number[]): boolean {
  const trim = Math.floor(intervals.length * TRIM_SHARE);
  const kept = intervals.toSorted((a, b) => a - b).slice(trim, intervals.length - trim);
  const mean = kept.reduce((sum, interval) => sum + interval, 0) / kept.length;
  if (mean <= SLOW_SHARE * displayInterval(kept)) {
    return false;
  }

  const capped = CAPPED_FRAME_SECS.some((cap) => {
    const inBand = kept.filter((interval) => Math.abs(interval - cap) <= CAPPED_SPREAD * cap);
    const bandMean = inBand.reduce((sum, interval) => sum + interval, 0) / inBand.length;
    const steady =
      inBand.length >= CAPPED_SHARE * kept.length &&
      Math.abs(bandMean - cap) <= CAPPED_MEAN_SPREAD * cap;
    return steady && mean <= cap * SLOW_SHARE;
  });
  return !capped;
}

/**
 * Follows frames at `wallTime` in seconds for the automatic tier (design 2.6). The tier only goes
 * down, and `intervals` is mutated in place to avoid copying each frame.
 */
export function followFrame(watch: TierWatch, wallTime: number, measuring: boolean): TierWatch {
  if (!measuring) {
    return watch.windowStart === null ? watch : watchTier(watch.tier);
  }
  if (watch.windowStart === null) {
    return { tier: watch.tier, windowStart: wallTime, lastFrame: wallTime, intervals: [] };
  }
  const intervals = watch.intervals;
  intervals.push(wallTime - watch.lastFrame);
  if (wallTime - watch.windowStart < TIER_WINDOW_SEC) {
    return { tier: watch.tier, windowStart: watch.windowStart, lastFrame: wallTime, intervals };
  }
  const tier = slowWindow(intervals) ? LOWER_TIER[watch.tier] : watch.tier;
  return { tier, windowStart: wallTime, lastFrame: wallTime, intervals: [] };
}

export function renderTier(setting: QualitySetting, watch: TierWatch): QualityTier {
  return setting === 'auto' ? watch.tier : setting;
}

/**
 * Gives the tier of a still image (design 2.5, capture). A still has no frame time to keep, so a
 * device that starts at the high tier (`start`) draws it at the studio tier. Another device can lose
 * the WebGL context with the memory of that tier, and a manual setting below High stays.
 */
export function stillTier(
  setting: QualitySetting,
  watch: TierWatch,
  start: QualityTier,
): QualityTier {
  const best = start === 'high' && (setting === 'auto' || setting === 'high');
  return best ? 'studio' : renderTier(setting, watch);
}
