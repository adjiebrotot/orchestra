export const SHARE_TEXT = 'Share';

const LINK_COPIED_TEXT = 'The link is copied.';

const LINK_FAILED_TEXT = 'The link did not copy. Copy it from the address bar.';

type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Shares via the system sheet on touch devices, else copies to the clipboard (design 2.2). */
export async function shareLink(
  browser: Navigator,
  url: string,
  title: string,
  touch: boolean,
): Promise<ShareResult> {
  if (touch && 'share' in browser) {
    try {
      await browser.share({ title, url });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }
  try {
    await browser.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

export function shareStatusText(result: ShareResult): string {
  switch (result) {
    case 'copied':
      return LINK_COPIED_TEXT;
    case 'failed':
      return LINK_FAILED_TEXT;
    case 'shared':
    case 'cancelled':
      return '';
  }
}
