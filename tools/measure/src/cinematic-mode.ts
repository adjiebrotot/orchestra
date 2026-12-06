import type { Page } from '@playwright/test';

const CINEMATIC_TOGGLE = '.bar .camera[aria-pressed="true"]';

/**
 * The site of an older commit can start in Cinematic mode, so the key comes only when the toggle is
 * off. Thus a compare of two commits renders the same mode (design 2.5). It throws when the toggle
 * is not on 2 s after the key.
 */
export async function startCinematic(page: Page): Promise<void> {
  if ((await page.locator(CINEMATIC_TOGGLE).count()) > 0) {
    return;
  }
  await page.keyboard.press('c');
  await page.waitForSelector(CINEMATIC_TOGGLE, { state: 'attached', timeout: 2000 });
}
