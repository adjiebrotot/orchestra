const CONTROL_CHARS = /\p{Cc}/gu;

/** Cleans a text of a user (design 10.8). `maxChars` is in code points. */
export function cleanText(text: string, maxChars: number): string {
  const clean = text.replaceAll(CONTROL_CHARS, '').trim();
  return Array.from(clean).slice(0, maxChars).join('').trim();
}
