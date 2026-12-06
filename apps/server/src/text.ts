/** The control characters, such as a line break or a tab. */
const CONTROL_CHARS = /\p{Cc}/gu;

/**
 * Cleans a text of a user, such as a title or a public name (design 10.8). The text loses its
 * control characters and its outer spaces, and keeps at most its limit of characters.
 *
 * @param text The text of the user.
 * @param maxChars The limit, in code points.
 * @returns The clean text, which can be empty.
 */
export function cleanText(text: string, maxChars: number): string {
  const clean = text.replaceAll(CONTROL_CHARS, '').trim();
  return Array.from(clean).slice(0, maxChars).join('').trim();
}
