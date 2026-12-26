/** The bytes that stay in memory before they become a part of the file on the disk. */
const PART_BYTES = 32 * 2 ** 20;

/**
 * A file that a muxer writes in pieces from the start to the end (design 2.5, render). A 4K film
 * can hold more than one gigabyte, and an `ArrayBuffer` of that size can fail. The pieces thus
 * become `Blob` parts, which the browser can keep on the disk.
 *
 * The first {@link PART_BYTES} stay in memory until the end, because the muxer writes the index of
 * the film there at the end.
 */
export class FileParts {
  readonly #head = new Uint8Array(PART_BYTES);
  readonly #blobs: Blob[] = [];
  #tail: Uint8Array<ArrayBuffer>[] = [];
  #tailBytes = 0;
  #size = 0;

  /**
   * Writes a piece of the file.
   *
   * @throws Error if a piece after the first part does not follow the last one.
   */
  write(data: Uint8Array, position: number): void {
    const inHead = Math.max(0, Math.min(data.length, PART_BYTES - position));
    if (inHead > 0) {
      this.#head.set(data.subarray(0, inHead), position);
    }
    if (inHead < data.length) {
      const start = position + inHead;
      if (start !== Math.max(PART_BYTES, this.#size)) {
        throw new Error('The film file has a gap.');
      }
      const rest = data.slice(inHead);
      this.#tail.push(rest);
      this.#tailBytes += rest.length;
      if (this.#tailBytes >= PART_BYTES) {
        this.#flush();
      }
    }
    this.#size = Math.max(this.#size, position + data.length);
  }

  blob(type: string): Blob {
    this.#flush();
    const head = this.#head.subarray(0, Math.min(PART_BYTES, this.#size));
    return new Blob([head, ...this.#blobs], { type });
  }

  #flush(): void {
    if (this.#tail.length > 0) {
      this.#blobs.push(new Blob(this.#tail));
      this.#tail = [];
      this.#tailBytes = 0;
    }
  }
}
