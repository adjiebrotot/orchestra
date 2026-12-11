/**
 * Rounds down with a 1 ms tolerance so a tempo-rounded file does not drop a second: K. 315 ends
 * at 254.9998 s and shows as 4:15 (design 8.2).
 */
export function wholeSeconds(durationSec: number): number {
  return Math.floor(durationSec + 0.001);
}

export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
}

function counted(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

/** Gives spoken time for a screen reader (design 2.8). */
export function spokenTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  if (minutes === 0) {
    return counted(rest, 'second');
  }
  return rest === 0
    ? counted(minutes, 'minute')
    : `${counted(minutes, 'minute')} ${counted(rest, 'second')}`;
}

export function seekValueText(current: number, length: number): string {
  return `${spokenTime(current)} of ${spokenTime(length)}`;
}

/** Formats `data-song-time` for the smoke test on the built site (design 9.3). */
export function songTimeValue(songTime: number): string {
  return songTime.toFixed(1);
}
