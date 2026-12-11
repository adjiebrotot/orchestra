export interface MediaChangeSource {
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

export interface PixelRatioSource {
  readonly devicePixelRatio: number;
  matchMedia(query: string): MediaChangeSource;
}

/**
 * Calls `onChange` each time `source.devicePixelRatio` changes, for example after a browser zoom
 * or a move to a display with another pixel density. Returns a function that stops the watch.
 */
export function watchPixelRatio(source: PixelRatioSource, onChange: () => void): () => void {
  let query = source.matchMedia(`(resolution: ${source.devicePixelRatio}dppx)`);
  const listener = (): void => {
    query.removeEventListener('change', listener);
    query = source.matchMedia(`(resolution: ${source.devicePixelRatio}dppx)`);
    query.addEventListener('change', listener);
    onChange();
  };
  query.addEventListener('change', listener);
  return () => {
    query.removeEventListener('change', listener);
  };
}
