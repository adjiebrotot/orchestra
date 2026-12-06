/** The two lines of the title at the top left of the page (design 2.8). */
export interface TitleLines {
  readonly title: string;
  /** The second line: the composer of a demo, the name of a file of the user, or '' for none. */
  readonly composer: string;
}

/**
 * Gives the title lines of a file of the user (design 8.2). With no usable `sequenceName` (`''`),
 * the title is the file name with no extension and the second line is empty, so that the page does
 * not show the name two times.
 */
export function fileTitle(sequenceName: string, fileName: string): TitleLines {
  if (sequenceName) {
    return { title: sequenceName, composer: fileName };
  }
  const stem = fileName.replace(/\.[^.]*$/u, '');
  return { title: stem || fileName, composer: '' };
}
