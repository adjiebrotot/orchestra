/**
 * Runs a probe on the body that the export makes from another GLB file (`--glb <file>`), with no
 * edit of `ANIMALS` and no written module in `src/` (`docs/agents/rigging.md`, "The asset chain").
 * The pure core keeps no state: the probe runs in a child process on a copy of `src/` that holds
 * the module of the file, as `pnpm body-probe --base` runs the probe of a commit.
 */
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, symlinkSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';

import { SPECIES, isSpeciesId } from '@pawchestra/core/models/species.ts';
import type { SpeciesId, SpeciesParams } from '@pawchestra/core/models/species.ts';
import { isBodyName } from '@pawchestra/core/models/body.ts';
import type { BodyName } from '@pawchestra/core/models/body.ts';
import type { Body } from '@pawchestra/core/models/body-format.ts';
import { ROOT, linkModules, toolPath } from '@pawchestra/site/ref-tree.ts';
import { trackChild, trackFolder } from '@pawchestra/site/stop-cleanup.ts';
import { ANIMALS, glbBody, bodyModule, bodyUvsModule } from './body-module.ts';
import type { AnimalEntry } from './body-module.ts';

const COPIED = ['packages', 'apps', 'package.json', 'pnpm-workspace.yaml'] as const;

const NOT_COPIED: ReadonlySet<string> = new Set([
  join(ROOT, 'apps', 'web', 'public', 'sf'),
  join(ROOT, 'apps', 'web', 'public', 'demos'),
  join(ROOT, 'apps', 'web', 'perf'),
  join(ROOT, 'apps', 'server', '.data'),
]);

const LINKED = ['demos'] as const;

const BLENDER_SCRIPTS = join(import.meta.dirname, '..', 'blender');

export function copiedTool(source: string): boolean {
  const name = basename(source);
  if (name === 'node_modules') {
    return false;
  }
  if (dirname(source) === BLENDER_SCRIPTS) {
    return name.endsWith('.py');
  }
  return extname(name) === '' || name.endsWith('.ts') || name === 'package.json';
}

interface GlbArgs {
  readonly glb: string | null;
  readonly rest: readonly string[];
}

export function takeGlb(args: readonly string[], cwd: string = process.cwd()): GlbArgs {
  const at = args.indexOf('--glb');
  if (at < 0) {
    return { glb: null, rest: args };
  }

  const file = args[at + 1];
  if (file === undefined || file.startsWith('--')) {
    throw new Error('The option --glb takes a GLB file.');
  }
  const rest = args.filter((_, i) => i !== at && i !== at + 1);
  if (rest.includes('--glb')) {
    throw new Error('The option --glb comes more than one time.');
  }
  return { glb: resolve(cwd, file), rest };
}

function isBody(body: string | undefined): body is BodyName {
  return body !== undefined && isBodyName(body);
}

export function speciesAnimal(species: SpeciesId): string | null {
  const params: SpeciesParams = SPECIES[species];
  return isBody(params.body) ? params.body : null;
}

export function handRigPath(animal: string, glb: string): string {
  return join(dirname(glb), `${animal}.blend`);
}

export function handRigOf(animal: string, glb: string): string | null {
  const blend = handRigPath(animal, glb);
  return existsSync(join(ROOT, blend)) ? blend : null;
}

export function animalSpecies(animal: string): SpeciesId[] {
  return Object.keys(SPECIES).filter(
    (id): id is SpeciesId => isSpeciesId(id) && speciesAnimal(id) === animal,
  );
}

function glbSettings(animal: string, file: string): AnimalEntry {
  const known = ANIMALS.get(animal);
  if (!known) {
    throw new Error(
      `ANIMALS of tools/rig/src/body-module.ts has no animal ${animal}. The animals are: ${[...ANIMALS.keys()].join(', ')}.`,
    );
  }
  return { ...known, glb: relative(ROOT, file) };
}

interface GlbModule {
  readonly body: Body;
  readonly text: string;
  readonly uvsText: string | null;
}

export function glbModule(
  animal: string,
  file: string,
  bytes: Uint8Array,
  settings: AnimalEntry = glbSettings(animal, file),
): GlbModule {
  const { body, uvPoints } = glbBody(bytes, settings.glb ?? '', settings);
  return {
    body,
    text: bodyModule(animal, settings.constant, body),
    uvsText: uvPoints === null ? null : bodyUvsModule(animal, settings.constant, uvPoints),
  };
}

/**
 * The copy holds `packages/`, `apps/` with no ignored folder of {@link NOT_COPIED}, `package.json`,
 * and the scripts of `tools/` ({@link copiedTool}), with a link to `demos/` and the installed
 * packages of `linkModules()`, so that an import of a package name, such as `@pawchestra/core`,
 * goes to the package of the copy. The copy is also an empty git repository, as the probe tree of
 * `withProbeTree()` of `tools/site/src/ref-tree.ts` is, so that a git command of a tool works
 * there, such as `probeCacheDir()`. The caches and the times that a tool writes there go away with
 * the folder. The folder goes away at the end, also after a failure. After a stop (INT or TERM),
 * `tools/site/src/stop-cleanup.ts` stops the children of {@link runTool} first, then removes the
 * folder.
 */
export async function withGlbBody<T>(
  animal: string,
  file: string,
  work: (dir: string) => Promise<T>,
  parent: string = tmpdir(),
  settings: AnimalEntry = glbSettings(animal, file),
): Promise<T> {
  const { text, uvsText } = glbModule(animal, file, new Uint8Array(await readFile(file)), settings);
  const dir = mkdtempSync(join(parent, 'glb-swap-'));
  const release = trackFolder(dir);
  try {
    for (const path of COPIED) {
      cpSync(join(ROOT, path), join(dir, path), {
        recursive: true,
        filter: (source) => !NOT_COPIED.has(source) && basename(source) !== 'node_modules',
      });
    }
    cpSync(join(ROOT, 'tools'), join(dir, 'tools'), { recursive: true, filter: copiedTool });
    for (const path of LINKED) {
      symlinkSync(join(ROOT, path), join(dir, path), 'dir');
    }
    linkModules(dir);
    execFileSync('git', ['init', '--quiet'], { cwd: dir, stdio: 'ignore' });
    await writeFile(join(dir, 'packages', 'core', 'src', 'models', 'bodies', `${animal}.ts`), text);
    if (uvsText !== null) {
      await writeFile(
        join(dir, 'packages', 'core', 'src', 'models', 'bodies', `${animal}-uvs.ts`),
        uvsText,
      );
    }
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
    release();
  }
}

/**
 * A probe with a cache by tree gives `PROBE_NO_CACHE=1` (`tools/site/src/ref-tree.ts`), because the
 * empty git repository of the copy has no index to key on.
 */
export function runTool(
  dir: string,
  script: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  return new Promise((done, fail) => {
    const child = trackChild(
      spawn(process.execPath, [join(dir, toolPath(dir, script)), ...args], {
        stdio: 'inherit',
        env,
      }),
    );
    child.on('error', fail);
    child.on('close', (code) => done(code ?? 1));
  });
}
