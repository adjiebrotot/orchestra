/**
 * Runs one trial of a hand rig (design 4.4, "Hand rig") on a copy of its `.blend`, and shows the
 * result in the app. The stages:
 *
 * 1. Copy the base into `scratch/trials/<animal>/<tag>.blend`. The base is the `.blend` of the
 *    animal (`assets/models/<animal>/tripo-hand/<animal>.blend`), an earlier trial
 *    (`--base <tag>`), the `.blend` of a commit (`--base <ref>`), or a file
 *    (`--base <file.blend>`). The tool never writes the `.blend` of the animal in a trial.
 * 2. Run the step on the copy in headless Blender (`tools/rig/blender/rig_trial.py`, which gives the
 *    contract of a step). `-` runs no step.
 * 3. Export `<tag>.rig.glb` and `<tag>.rig.json` beside the copy (`tools/rig/blender/export_rig.py`).
 * 4. Render the close views of the role with the GLB file into `reports/trials/<animal>/<tag>/`
 *    (`tools/rig/src/close-views.ts --glb`). The tool skips the `pnpm build` of `pnpm close-views`,
 *    because a close view with `--glb` builds a site of its own and does not read `dist/`.
 * 5. With `--probes`, run `pnpm fold-probe --glb` and `pnpm pose-depth --glb` at the same time as
 *    the views, and print one line for each. The probes are short: the fold probe takes a play
 *    step of 1 s, and the sweep takes every 4th sample of the first demo with the role. `--demo`
 *    gives the demos of both probes. `--full` gives each probe its own default.
 * 6. With `--pair <tag>`, write `pair-<tag>.png`: for each moment, the views of the other trial in
 *    a row, and the views of this trial in the row below. `--crop` crops each cell.
 *
 * The tool writes the record of the trial as `scratch/trials/<animal>/<tag>.json`. `--apply <tag>`
 * runs the steps of a trial on the `.blend` of the animal: each step of the chain of bases, in
 * order, with the same arguments. It refuses when the `.blend` or a step file changed after the
 * trial. Then it exports the rig, and keeps the result only when the GLB file is the same as the
 * GLB file of the trial. Else it puts the `.blend`, the GLB file, and the summary of before back,
 * and stops with the exit code 1.
 *
 * Usage: pnpm rig-trial <animal> <role> <tag> <step.py|-> [--base <tag|ref|file.blend>]
 *   [--moments <list>] [--views <list>] [--scale <n>] [--elevation <deg>] [--probes fold,depth]
 *   [--demo <id,...>] [--full] [--pair <tag> [--crop <x0,y0,x1,y1>]] [-- <step args>...]
 * Usage: pnpm rig-trial <animal> --apply <tag>
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { ROOT, sha256 } from '@pawchestra/site/ref-tree.ts';

const BLENDER = process.env['BLENDER'] ?? 'blender';

const VALUE_OPTIONS: ReadonlySet<string> = new Set([
  '--base',
  '--moments',
  '--views',
  '--scale',
  '--elevation',
  '--probes',
  '--pair',
  '--crop',
  '--demo',
]);

type ProbeName = 'fold' | 'depth';

const PROBES: readonly ProbeName[] = ['fold', 'depth'];

const USAGE = [
  'Usage: pnpm rig-trial <animal> <role> <tag> <step.py|-> [--base <tag|ref|file.blend>]',
  '  [--moments <list>] [--views <list>] [--scale <n>] [--elevation <deg>] [--probes fold,depth]',
  '  [--demo <id,...>] [--full] [--pair <tag> [--crop <x0,y0,x1,y1>]] [-- <step args>...]',
  '   or: pnpm rig-trial <animal> --apply <tag>',
].join('\n');

type BaseKind = 'rig' | 'trial' | 'ref' | 'file';

interface TrialBase {
  readonly kind: BaseKind;
  readonly name: string;
  readonly sha256: string;
}

interface BaseFile {
  readonly base: TrialBase;
  readonly bytes: Buffer;
}

interface TrialCells {
  readonly moments: readonly string[];
  readonly views: readonly string[];
  readonly files: ReadonlyMap<string, string>;
}

interface TrialRecord {
  readonly animal: string;
  readonly role: string;
  readonly tag: string;
  readonly base: TrialBase;
  readonly step: string | null;
  readonly stepSha256: string | null;
  readonly args: readonly string[];
  readonly glbSha256: string;
}

interface TrialArgs {
  readonly animal: string;
  readonly role: string;
  readonly tag: string;
  readonly step: string | null;
  readonly stepArgs: readonly string[];
  readonly options: ReadonlyMap<string, string>;
  readonly probes: readonly ProbeName[];
  readonly full: boolean;
}

interface Ended {
  readonly code: number | null;
  readonly seconds: number;
  readonly text: string;
}

function trialDir(animal: string): string {
  return join(ROOT, 'scratch', 'trials', animal);
}

function rigDir(animal: string): string {
  return join('assets', 'models', animal, 'tripo-hand');
}

function rigBlend(animal: string): string {
  return join(ROOT, rigDir(animal), `${animal}.blend`);
}

function shown(path: string): string {
  return relative(ROOT, path);
}

function fileSha256(path: string): string {
  return sha256(readFileSync(path));
}

function stop(text: string): never {
  console.error(`rig-trial: ${text}`);
  process.exit(1);
}

function report(stage: string, seconds: number, text: string): void {
  console.log(`${stage.padEnd(7)} ${seconds.toFixed(1).padStart(6)} s  ${text}`);
}

function runLogged(command: string, args: readonly string[], log: string | null): Promise<Ended> {
  const start = performance.now();
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    const parts: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => parts.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => parts.push(chunk));
    const end = (code: number | null): void => {
      const text = Buffer.concat(parts).toString('utf8');
      if (log) {
        writeFileSync(log, text);
      }
      done({ code, seconds: (performance.now() - start) / 1000, text });
    };
    child.on('error', (error) => {
      parts.push(Buffer.from(`${error.message}\n`));
      end(null);
    });
    child.on('close', end);
  });
}

function linesOf(text: string, prefixes: readonly string[]): string[] {
  return text.split('\n').filter((line) => prefixes.some((prefix) => line.startsWith(prefix)));
}

function blender(script: string, args: readonly string[], log: string): Promise<Ended> {
  const path = join(import.meta.dirname, '..', 'blender', script);
  return runLogged(
    BLENDER,
    ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path, '--', ...args],
    log,
  );
}

/** Reads the command line of a trial. */
function trialArgs(argv: readonly string[]): TrialArgs {
  const split = argv.indexOf('--');
  const own = split >= 0 ? argv.slice(0, split) : [...argv];
  const stepArgs = split >= 0 ? argv.slice(split + 1) : [];
  const words: string[] = [];
  const options = new Map<string, string>();
  let full = false;
  for (let i = 0; i < own.length; i += 1) {
    const word = own[i] ?? '';
    if (word === '--full') {
      full = true;
    } else if (VALUE_OPTIONS.has(word)) {
      const value = own[i + 1];
      if (value === undefined || value.startsWith('--')) {
        stop(`The option ${word} has no value.\n${USAGE}`);
      }
      options.set(word, value);
      i += 1;
    } else if (word.startsWith('--')) {
      stop(`The option ${word} is unknown.\n${USAGE}`);
    } else {
      words.push(word);
    }
  }
  const [animal, role, tag, step] = words;
  if (!animal || !role || !tag || !step || words.length !== 4) {
    stop(USAGE);
  }
  // The tag names a folder that the trial deletes and writes again, so it cannot be "." or "..".
  if (!/^\w[\w.-]*$/.test(tag)) {
    stop(
      `The tag ${tag} must start with a letter or a digit, then have only those, ".", "_", and "-".`,
    );
  }
  if (!/^\w[\w-]*$/.test(animal) || !existsSync(rigBlend(animal))) {
    stop(`The animal ${animal} has no hand rig ${shown(rigBlend(animal))}.`);
  }
  if (step !== '-' && !existsSync(resolve(step))) {
    stop(`The step ${step} does not exist.`);
  }
  const probes = (options.get('--probes') ?? '').split(',').filter((name) => name !== '');
  const unknown = probes.find((name) => !PROBES.some((probe) => probe === name));
  if (unknown) {
    stop(`The probe ${unknown} is unknown. The probes are ${PROBES.join(', ')}.`);
  }
  if (options.has('--crop') && !options.has('--pair')) {
    stop('The option --crop needs --pair.');
  }
  return {
    animal,
    role,
    tag,
    step: step === '-' ? null : resolve(step),
    stepArgs,
    options,
    probes: PROBES.filter((probe) => probes.includes(probe)),
    full,
  };
}

function baseOf(args: TrialArgs): BaseFile {
  const name = args.options.get('--base');
  if (name === undefined) {
    const bytes = readFileSync(rigBlend(args.animal));
    return {
      base: { kind: 'rig', name: shown(rigBlend(args.animal)), sha256: sha256(bytes) },
      bytes,
    };
  }
  if (name === args.tag) {
    stop(`The trial ${args.tag} cannot be its own base.`);
  }
  const trial = join(trialDir(args.animal), `${name}.blend`);
  if (existsSync(trial) && existsSync(join(trialDir(args.animal), `${name}.json`))) {
    const bytes = readFileSync(trial);
    return { base: { kind: 'trial', name, sha256: sha256(bytes) }, bytes };
  }
  if (name.endsWith('.blend')) {
    if (!existsSync(resolve(name))) {
      stop(`The base ${name} does not exist.`);
    }
    const bytes = readFileSync(resolve(name));
    return { base: { kind: 'file', name: shown(resolve(name)), sha256: sha256(bytes) }, bytes };
  }
  try {
    const commit = execFileSync('git', ['rev-parse', '--verify', '--quiet', `${name}^{commit}`], {
      cwd: ROOT,
      encoding: 'utf8',
    }).trim();
    const path = `${rigDir(args.animal)}/${args.animal}.blend`;
    const bytes = execFileSync('git', ['show', `${commit}:${path}`], {
      cwd: ROOT,
      maxBuffer: 1 << 30,
    });
    return { base: { kind: 'ref', name: commit.slice(0, 12), sha256: sha256(bytes) }, bytes };
  } catch {
    return stop(`The base ${name} is no trial, no .blend file, and no commit with the hand rig.`);
  }
}

function readRecord(animal: string, tag: string): TrialRecord {
  const path = join(trialDir(animal), `${tag}.json`);
  if (!existsSync(path)) {
    stop(`The trial ${tag} has no record ${shown(path)}.`);
  }
  // SAFETY: the tool writes each record from a TrialRecord (runTrial()).
  return JSON.parse(readFileSync(path, 'utf8')) as TrialRecord;
}

async function firstDemo(role: string): Promise<string> {
  const { findSweep } = await import('./fold-probe.ts');
  const { roleDemos } = await import('./pose-depth.ts');
  const sweep = findSweep(role);
  const [demo] = sweep ? await roleDemos([], [], sweep) : [];
  return demo ? demo.id : stop(`The role ${role} has no sweep or no demo.`);
}

async function probeCommand(probe: ProbeName, args: TrialArgs, glb: string): Promise<string[]> {
  const given = args.options.get('--demo')?.split(',') ?? [];
  if (probe === 'fold') {
    return ['tools/rig/src/fold-probe.ts', args.role, '--glb', glb, '--faces', '8']
      .concat(given.flatMap((id) => ['--demo', id]))
      .concat(args.full ? [] : ['--step', '1']);
  }
  const demos = given.length > 0 || args.full ? given : [await firstDemo(args.role)];
  return ['tools/rig/src/pose-depth.ts', args.role, '--glb', glb]
    .concat(demos.flatMap((id) => ['--demo', id]))
    .concat(args.full ? [] : ['--every', '4']);
}

function foldSummary(text: string): string {
  const rows = new Map<string, string[]>();
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    const set = cells[1];
    if (set && ['rest', 'play', 'lift', 'all'].includes(set) && !rows.has(set)) {
      rows.set(set, cells);
    }
  }
  const all = rows.get('all');
  if (!all) {
    return 'no table';
  }
  const sets = ['rest', 'play', 'lift'].map((set) => `${set} ${rows.get(set)?.[4] ?? '?'}`);
  return `all ${all[4]} (${all[3]} of ${all[2]} samples), ${sets.join(', ')}`;
}

function depthSummary(text: string, animal: string): string {
  let own = false;
  let rows = 0;
  let over = 0;
  let deepest = { depth: -1, text: '' };
  for (const line of text.split('\n')) {
    const player = /^ {2}\S+ \S+ \d+ \(([\w-]+),/.exec(line);
    if (player) {
      own = (player[1] ?? '').replace(/-/g, '_').startsWith(animal.replace(/-/g, '_'));
      continue;
    }
    const row = /^ {4}(\w+): (.+?): ([\d.]+) cm .*limit [\d.]+ cm( OVER)?/.exec(line);
    if (!own || !row) {
      continue;
    }
    rows += 1;
    over += row[4] ? 1 : 0;
    const depth = Number(row[3]);
    if (depth > deepest.depth) {
      deepest = { depth, text: `${row[1]}: ${row[2]}` };
    }
  }
  if (rows === 0) {
    return `no row of a player of the ${animal}`;
  }
  return `${over} of ${rows} rows over the limit, deepest ${deepest.depth.toFixed(1)} cm (${deepest.text})`;
}

function probeSummary(probe: ProbeName, text: string, animal: string): string {
  return probe === 'fold' ? foldSummary(text) : depthSummary(text, animal);
}

function cellsOf(dir: string, role: string, args: TrialArgs): TrialCells {
  const pattern = new RegExp(`^${role.replace(/[-.]/g, '\\$&')}-(.+)-(az-?\\d+|[a-z]+)\\.png$`);
  const found = readdirSync(dir)
    .flatMap((name) => {
      const match = pattern.exec(name);
      return match?.[1] && match[2] && !name.endsWith('-views.png') && !name.startsWith('pair-')
        ? [{ moment: match[1], view: match[2], path: join(dir, name) }]
        : [];
    })
    .toSorted((a, b) => statSync(a.path).mtimeMs - statSync(b.path).mtimeMs);
  const files = new Map(found.map((cell) => [`${cell.moment}|${cell.view}`, cell.path]));
  const asView = (name: string): string => (/^-?\d+$/.test(name) ? `az${name}` : name);
  const moments = args.options.get('--moments')?.split(',') ?? [
    ...new Set(found.map((c) => c.moment)),
  ];
  const views = args.options.get('--views')?.split(',').map(asView) ?? [
    ...new Set(found.map((c) => c.view)),
  ];
  return { moments, views, files };
}

async function writePair(args: TrialArgs, other: string, out: string): Promise<void> {
  const own = join(ROOT, 'reports', 'trials', args.animal, args.tag);
  const theirs = join(ROOT, 'reports', 'trials', args.animal, other);
  if (!existsSync(theirs)) {
    stop(`The trial ${other} has no views in ${shown(theirs)}.`);
  }
  const mine = cellsOf(own, args.role, args);
  const them = cellsOf(theirs, args.role, args);
  const rows: { label: string; cells: (string | null)[] }[] = [];
  for (const moment of mine.moments) {
    for (const [tag, cells] of [
      [other, them],
      [args.tag, mine],
    ] as const) {
      const files = mine.views.map((view) => cells.files.get(`${moment}|${view}`) ?? null);
      rows.push({ label: `${tag} ${moment}`, cells: files });
    }
  }
  const crop = (args.options.get('--crop') ?? '0,0,1,1').split(',').map(Number);
  if (crop.length !== 4 || crop.some((v) => !(v >= 0 && v <= 1))) {
    stop('The option --crop takes x0,y0,x1,y1 as shares of a cell from 0 to 1.');
  }

  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const sources = rows.map((row) =>
      row.cells.map((file) =>
        file ? `data:image/png;base64,${readFileSync(file).toString('base64')}` : null,
      ),
    );
    const dataUrl = await page.evaluate(
      async ({ images, labels, views, box }) => {
        const loaded = await Promise.all(
          images.map((row) =>
            Promise.all(
              row.map(async (source) => {
                if (!source) {
                  return null;
                }
                const image = new Image();
                image.src = source;
                await image.decode();
                return image;
              }),
            ),
          ),
        );
        const first = loaded.flat().find((image) => image);
        if (!first) {
          throw new Error('The pair has no cell.');
        }
        const [x0 = 0, y0 = 0, x1 = 1, y1 = 1] = box;
        const sw = (x1 - x0) * first.naturalWidth;
        const sh = (y1 - y0) * first.naturalHeight;
        const width = Math.round(sw);
        const height = Math.round(sh);
        const gap = 6;
        const canvas = document.createElement('canvas');
        canvas.width = views.length * width + (views.length - 1) * gap;
        canvas.height = loaded.length * height + (loaded.length / 2 - 1) * gap * 3;
        const context = canvas.getContext('2d');
        if (!context) {
          throw new Error('The canvas has no 2D context.');
        }
        context.fillStyle = '#1b1b1f';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.font = '15px sans-serif';
        for (const [r, row] of loaded.entries()) {
          const y = r * height + Math.floor(r / 2) * gap * 3;
          for (const [c, image] of row.entries()) {
            const x = c * (width + gap);
            if (image) {
              const sx = x0 * image.naturalWidth;
              const sy = y0 * image.naturalHeight;
              context.drawImage(image, sx, sy, sw, sh, x, y, width, height);
            }
            const text = `${labels[r] ?? ''} ${views[c] ?? ''}${image ? '' : ' (none)'}`;
            context.fillStyle = 'rgba(0, 0, 0, 0.7)';
            context.fillRect(x, y, context.measureText(text).width + 12, 24);
            context.fillStyle = r % 2 === 0 ? '#9fd3ff' : '#ffe14d';
            context.fillText(text, x + 6, y + 17);
          }
        }
        return canvas.toDataURL('image/png');
      },
      {
        images: sources,
        labels: rows.map((row) => row.label),
        views: mine.views,
        box: crop,
      },
    );
    writeFileSync(out, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
  } finally {
    await browser.close();
  }
}

async function runTrial(args: TrialArgs): Promise<void> {
  const dir = trialDir(args.animal);
  const blend = join(dir, `${args.tag}.blend`);
  const glb = join(dir, `${args.tag}.rig.glb`);
  const views = join(ROOT, 'reports', 'trials', args.animal, args.tag);
  const start = performance.now();
  mkdirSync(dir, { recursive: true });
  // A failed trial leaves no record, so that no later trial or apply reads an old one.
  rmSync(join(dir, `${args.tag}.json`), { force: true });

  let time = performance.now();
  const { base, bytes } = baseOf(args);
  writeFileSync(blend, bytes);
  report('copy', (performance.now() - time) / 1000, `${base.kind} ${base.name} -> ${shown(blend)}`);

  if (args.step) {
    const step = await blender(
      'rig_trial.py',
      [blend, args.step, ...args.stepArgs],
      join(dir, `${args.tag}.step.log`),
    );
    for (const line of linesOf(step.text, ['step: ', 'rig_trial: error'])) {
      console.log(`  ${line}`);
    }
    if (step.code !== 0) {
      stop(`The step failed. Log: ${shown(join(dir, `${args.tag}.step.log`))}`);
    }
    report('step', step.seconds, `${shown(args.step)} ${args.stepArgs.join(' ')}`);
  }

  const exported = await blender(
    'export_rig.py',
    [args.animal, '--blend', blend, '--out', glb],
    join(dir, `${args.tag}.export.log`),
  );
  if (exported.code !== 0) {
    console.log(linesOf(exported.text, ['export_rig: error']).join('\n'));
    stop(`The export failed. Log: ${shown(join(dir, `${args.tag}.export.log`))}`);
  }
  report('export', exported.seconds, `${shown(glb)}, ${shown(glb.replace(/\.glb$/, '.json'))}`);

  rmSync(views, { recursive: true, force: true });
  mkdirSync(views, { recursive: true });
  const viewArgs = [args.role, views, '--glb', glb];
  for (const name of ['--moments', '--views', '--scale', '--elevation']) {
    const value = args.options.get(name);
    if (value !== undefined) {
      viewArgs.push(name, value);
    }
  }
  // The views and the probes run at the same time. A failure stops the tool after each child
  // ends, so that no child keeps running.
  let failed = '';
  const jobs: Promise<void>[] = [
    runLogged('node', ['tools/rig/src/close-views.ts', ...viewArgs], join(views, 'views.log')).then(
      (ended) => {
        if (ended.code === 0) {
          report('views', ended.seconds, `${shown(views)}/`);
        } else {
          failed = `The close views failed. Log: ${shown(join(views, 'views.log'))}`;
        }
      },
    ),
  ];
  for (const probe of args.probes) {
    const command = await probeCommand(probe, args, glb);
    const log = join(views, `${probe}.log`);
    jobs.push(
      runLogged('node', command, log).then((ended) => {
        const text = ended.code === 0 ? probeSummary(probe, ended.text, args.animal) : 'failed';
        report(probe, ended.seconds, `${text} (${shown(log)})`);
      }),
    );
  }
  await Promise.all(jobs);
  if (failed) {
    stop(failed);
  }

  const other = args.options.get('--pair');
  if (other !== undefined) {
    time = performance.now();
    const out = join(views, `pair-${other}.png`);
    await writePair(args, other, out);
    report('pair', (performance.now() - time) / 1000, shown(out));
    for (const probe of args.probes) {
      const log = join(ROOT, 'reports', 'trials', args.animal, other, `${probe}.log`);
      if (existsSync(log)) {
        const text = probeSummary(probe, readFileSync(log, 'utf8'), args.animal);
        console.log(`        ${probe} of ${other}: ${text}`);
      }
    }
  }

  const record: TrialRecord = {
    animal: args.animal,
    role: args.role,
    tag: args.tag,
    base,
    step: args.step ? shown(args.step) : null,
    stepSha256: args.step ? fileSha256(args.step) : null,
    args: args.stepArgs,
    glbSha256: fileSha256(glb),
  };
  writeFileSync(join(dir, `${args.tag}.json`), `${JSON.stringify(record, null, 1)}\n`);
  report(
    'total',
    (performance.now() - start) / 1000,
    `apply: pnpm rig-trial ${args.animal} --apply ${args.tag}`,
  );
}

function chainOf(animal: string, tag: string): TrialRecord[] {
  const chain: TrialRecord[] = [];
  let record = readRecord(animal, tag);
  for (;;) {
    if (chain.some((seen) => seen.tag === record.tag)) {
      stop(`The bases of the trial ${tag} make a loop.`);
    }
    chain.unshift(record);
    if (record.base.kind === 'rig') {
      return chain;
    }
    if (record.base.kind !== 'trial') {
      stop(
        `The trial ${record.tag} starts from the ${record.base.kind} ${record.base.name}, and not from ${shown(rigBlend(animal))}. Only a trial on the hand rig can apply.`,
      );
    }
    record = readRecord(animal, record.base.name);
  }
}

async function applyTrial(animal: string, tag: string): Promise<void> {
  const chain = chainOf(animal, tag);
  const blend = rigBlend(animal);
  const [first] = chain;
  if (!first || fileSha256(blend) !== first.base.sha256) {
    stop(`${shown(blend)} changed after the trial ${first?.tag ?? tag}. Run the trials again.`);
  }
  for (const record of chain) {
    if (record.step && fileSha256(join(ROOT, record.step)) !== record.stepSha256) {
      stop(`The step ${record.step} changed after the trial ${record.tag}. Run the trials again.`);
    }
  }
  const glb = join(ROOT, rigDir(animal), `${animal}.rig.glb`);
  const summary = glb.replace(/\.glb$/, '.json');
  const keep = join(trialDir(animal), 'apply-backup');
  mkdirSync(keep, { recursive: true });
  const files = [blend, glb, summary].filter((file) => existsSync(file));
  for (const file of files) {
    copyFileSync(file, join(keep, relative(join(ROOT, rigDir(animal)), file)));
  }
  const putBack = (why: string): never => {
    for (const file of files) {
      copyFileSync(join(keep, relative(join(ROOT, rigDir(animal)), file)), file);
    }
    return stop(`${why} The .blend, the GLB file, and the summary of before are back.`);
  };

  for (const record of chain) {
    if (!record.step) {
      continue;
    }
    const log = join(trialDir(animal), `${tag}.apply.log`);
    const step = await blender(
      'rig_trial.py',
      [blend, join(ROOT, record.step), ...record.args],
      log,
    );
    if (step.code !== 0) {
      putBack(`The step of ${record.tag} failed. Log: ${shown(log)}.`);
    }
    report('step', step.seconds, `${record.tag}: ${record.step} ${record.args.join(' ')}`);
  }
  const exported = await blender(
    'export_rig.py',
    [animal, '--blend', blend, '--out', glb],
    join(trialDir(animal), `${tag}.apply.log`),
  );
  if (exported.code !== 0) {
    putBack('The export failed.');
  }
  const last = chain[chain.length - 1];
  if (!last || fileSha256(glb) !== last.glbSha256) {
    putBack(`The GLB file differs from the GLB file of the trial ${tag}.`);
  }
  report('export', exported.seconds, `${shown(glb)}: the same bytes as the trial ${tag}`);
  console.log(`Next: pnpm body-module ${animal}, and add each call to the rows of the README.md:`);
  for (const record of chain.filter((r) => r.step)) {
    console.log(`  ${record.step} ${record.args.join(' ')}`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--apply');
  if (at >= 0) {
    const [animal] = argv;
    const tag = argv[at + 1];
    if (!animal || !tag || argv.length !== 3 || at !== 1 || !/^\w[\w-]*$/.test(animal)) {
      stop(USAGE);
    }
    await applyTrial(animal, tag);
    return;
  }
  await runTrial(trialArgs(argv));
}

if (import.meta.main) {
  await main();
}
