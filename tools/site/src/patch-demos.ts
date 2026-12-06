// Writes the demo files of the site into apps/web/public/demos/ (design 8.3): each demo input after
// the checks and the program changes of `patchedDemos()` of `packages/core/src/test-demos.ts`.
// Usage: node tools/site/src/patch-demos.ts (`pnpm prepare-site` runs it)
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { patchedDemos } from '@pawchestra/core/test-demos.ts';

import { webRoot } from './dev-server.ts';

async function main(): Promise<void> {
  const out = join(webRoot(join(import.meta.dirname, '..', '..', '..')), 'public', 'demos');
  const demos = await patchedDemos();
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  for (const demo of demos) {
    await writeFile(join(out, demo.file), demo.bytes);
  }
  console.log(`Wrote ${demos.length} demo files to apps/web/public/demos/.`);
}

await main();
