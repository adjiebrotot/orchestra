import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Picks the items of shard `shard` (from 1 to `shards`) of a slow sweep (design 9.3). A new item
 * joins a shard with no new test file.
 */
export function shardOf<T>(items: readonly T[], shard: number, shards: number): T[] {
  if (!Number.isInteger(shard) || shard < 1 || shard > shards) {
    throw new Error(`The shard ${shard} is not an integer from 1 to ${shards}.`);
  }
  return items.filter((_, i) => i % shards === shard - 1);
}

/**
 * Lists the faults of the shard files `<prefix>-<shard>.test.ts` in `dir`: a missing file, a file
 * that does not call a `...Shard(<shard>)` function with its own shard, or a shard above `shards`.
 */
export function shardFileFaults(dir: string, prefix: string, shards: number): string[] {
  const pattern = new RegExp(`^${prefix}-(\\d+)\\.test\\.ts$`);
  const files = new Map<number, string>();
  for (const name of readdirSync(dir)) {
    const match = pattern.exec(name);
    if (match) {
      files.set(Number(match[1]), name);
    }
  }

  const faults: string[] = [];
  for (let shard = 1; shard <= shards; shard++) {
    const name = files.get(shard);
    if (!name) {
      faults.push(`No file ${prefix}-${shard}.test.ts.`);
    } else if (!readFileSync(join(dir, name), 'utf8').includes(`Shard(${shard})`)) {
      faults.push(`${name} does not register the shard ${shard}.`);
    }
  }
  for (const [shard, name] of files) {
    if (shard > shards) {
      faults.push(`${name} is above the ${shards} shards.`);
    }
  }
  return faults;
}
