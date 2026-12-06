/** In milliseconds. */
export const TOOLTIP_DELAY_MS = 400;

export interface ControlKey {
  readonly text: string;
  /** In the syntax of `aria-keyshortcuts`. */
  readonly shortcuts: string;
}

/** The keys of the controls of the bar (design 2.4, 2.8). */
export const CONTROL_KEYS = {
  play: { text: 'Space', shortcuts: 'Space' },
  seek: { text: '← →, Home', shortcuts: 'ArrowLeft ArrowRight Home' },
  mute: { text: 'M', shortcuts: 'M' },
  volume: { text: '↑ ↓', shortcuts: 'ArrowUp ArrowDown' },
  camera: { text: 'C', shortcuts: 'C' },
  noteLights: { text: 'N', shortcuts: 'N' },
  sheet: { text: 'S', shortcuts: 'S' },
  fullScreen: { text: 'F', shortcuts: 'F' },
} as const satisfies Readonly<Record<string, ControlKey>>;

export function tooltipText(label: string, key: ControlKey | null): string {
  return key ? `${label} (${key.text})` : label;
}
