import type { Page } from '@playwright/test';

export const SCENE_ONLY = `
  .title, .bar, .drawer, .message, .first-screen { visibility: hidden !important; }`;

export interface FrameOnPage {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export async function frameOf(page: Page): Promise<FrameOnPage> {
  const text = (await page.getAttribute('#stage', 'data-frame')) ?? '';
  const [x = NaN, y = NaN, scale = NaN] = text.split(' ').map(Number);
  return { x, y, scale };
}

/** The frame stays the same for 500 ms, after the glide of the first screen (design 2.8). */
export async function stillFrame(page: Page): Promise<FrameOnPage> {
  let last = await frameOf(page);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(500);
    const now = await frameOf(page);
    if (now.x === last.x && now.y === last.y && now.scale === last.scale) {
      return now;
    }
    last = now;
  }
  return last;
}
