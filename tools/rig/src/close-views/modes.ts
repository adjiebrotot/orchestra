import { join } from 'node:path';

import { setHolds } from '../hold-sets.ts';
import { CLOSE_ROLES, ROLE_VIEWS, castRoleOf } from './roles.ts';
import { modeLine, namedItem, onceEach, zoomOf } from './options.ts';
import { closeViewsArgs, roleName } from './role-args.ts';
import type { CloseViewsArgs } from './role-args.ts';
import { GALLERY_ENTRY } from './site.ts';
import type { SiteVariant } from './site.ts';
import { lineupArgs } from './lineup.ts';
import type { LineupArgs } from './lineup.ts';
import { speciesArgs } from './species.ts';
import type { SpeciesArgs } from './species.ts';
import { playArgs } from './play-args.ts';
import type { PlayArgs } from './play-args.ts';
import { partsArgs } from './parts.ts';
import type { PartsArgs } from './parts.ts';

/**
 * The parts of these roles render on a site of their own, because a scale such as
 * `fox-red.violinScale` also changes a player of the cast. The build of `--base` keeps the scale of
 * its commit, as for one recast role.
 *
 * @returns The variant, or `null` when no recast role of the batch has a scaled instrument.
 */
export async function batchVariant(parts: readonly SingleMode[]): Promise<SiteVariant | null> {
  const names = parts.flatMap((part) =>
    part.kind === 'role' && part.args.recast ? [roleName(part.args)] : [],
  );
  if (names.length === 0) {
    return null;
  }
  const holds = (await import('../recast-scale.ts')).recastChanges(names, '');
  if (!holds) {
    return null;
  }
  const applied = setHolds(holds);
  applied.undo();
  console.log(`The recast roles of the batch take the hold changes ${applied.text}.`);
  return { body: null, holds: [holds], entry: GALLERY_ENTRY };
}

export type SingleMode =
  | {
      readonly kind: 'role';
      readonly args: CloseViewsArgs;
    }
  | {
      readonly kind: 'lineup';
      readonly args: LineupArgs;
    }
  | {
      readonly kind: 'species';
      readonly args: SpeciesArgs;
    }
  | {
      readonly kind: 'play';
      readonly args: PlayArgs;
    }
  | {
      readonly kind: 'parts';
      readonly args: PartsArgs;
    };

interface BatchArgs {
  readonly parts: readonly SingleMode[];
  readonly out: string;
  readonly url: string | null;
  readonly base: string | null;
}

export type CloseMode =
  | SingleMode
  | {
      readonly kind: 'batch';
      readonly args: BatchArgs;
    };

const DEFAULT_BATCH_MOMENTS: readonly string[] = ['play', 'rest'];

function partMode(args: readonly string[]): SingleMode {
  const mode = closeModeArgs(args);
  if (!mode || mode.kind === 'batch') {
    throw new Error(`The part "${args.join(' ')}" of the batch is not a command line of a mode.`);
  }
  return mode;
}

/**
 * Reads the command line of the mode `batch`:
 * `batch <dir> [--species <species,...>] [--moments <moment,...>] [--views <view,...>] [--zoom <n>]... [--elevation <deg>] [--role <role | <role>@<species>>]... [--lineup] [--camera <camera>]... [--demo <id>] [--time <s>] [--url <url>] [--base <ref>]`.
 * Each part is the command line of a single mode with the folder of the part in `<dir>`, and
 * the reader of that mode reads it:
 *
 * - `--species`: the mode `species` at each zoom of `--zoom` (1 by default) and at each moment of
 *   `--moments` ({@link DEFAULT_BATCH_MOMENTS} by default), at the views of `--views`, and with
 *   `--elevation`, into `species-<moment>/` at the zoom 1 and `species-<moment>-zoom<n>/` at
 *   another zoom.
 * - `--role`: the close view of each role, into `<role>/`. A recast role `<role>@<species>`
 *   renders on a site of its own with the scale of its size rule ({@link batchVariant}).
 * - `--lineup`: the lineup of the species of `--species`, into `lineup/`.
 * - `--camera`: the mode `play` at each camera, with `--demo` and `--time`, into `play/`.
 *
 * `--url` and `--base` go to each part.
 */
function batchArgs(args: readonly string[]): BatchArgs | null {
  if (args[0] !== 'batch') {
    return null;
  }
  const line = modeLine(
    args.slice(1),
    [
      '--species',
      '--moments',
      '--views',
      '--zoom',
      '--elevation',
      '--role',
      '--camera',
      '--demo',
      '--time',
      '--url',
      '--base',
    ],
    ['--role', '--camera', '--zoom'],
    ['--lineup'],
  );
  const [out, ...extra] = line.words;
  if (!out || extra.length > 0) {
    throw new Error(
      'The mode batch takes one output directory, such as: batch scratch/views --species cat,rabbit --base main',
    );
  }
  const one = (name: string): string | null => line.options.get(name)?.[0] ?? null;
  const url = one('--url');
  const base = one('--base');
  const shared = [
    ...(url === null ? [] : ['--url', url]),
    ...(base === null ? [] : ['--base', base]),
  ];

  const parts: SingleMode[] = [];
  const species = one('--species');
  const views = one('--views');
  const moments = one('--moments');
  const zooms = line.options.get('--zoom') ?? [];
  const elevation = one('--elevation');
  const speciesOnly = [views, moments, elevation].some((value) => value !== null);
  if (species === null && (speciesOnly || zooms.length > 0 || line.flags.has('--lineup'))) {
    throw new Error(
      'The options --moments, --views, --zoom, --elevation, and --lineup need --species.',
    );
  }
  if (species !== null) {
    const cameraOptions = [
      ...(views === null ? [] : ['--views', views]),
      ...(elevation === null ? [] : ['--elevation', elevation]),
    ];
    const zoomNames = onceEach(
      (zooms.length > 0 ? zooms : ['1']).map((text) => String(zoomOf(text))),
      'zoom',
    );
    const momentNames = onceEach(moments?.split(',') ?? DEFAULT_BATCH_MOMENTS, 'moment');
    for (const zoom of zoomNames) {
      for (const moment of momentNames) {
        const dir = join(out, `species-${moment}${zoom === '1' ? '' : `-zoom${zoom}`}`);
        const options = ['--moment', moment, '--zoom', zoom, ...cameraOptions, ...shared];
        parts.push(partMode(['species', species, dir, ...options]));
      }
    }
  }

  const roles = CLOSE_ROLES.map((name) => ({ name }));
  for (const name of onceEach(line.options.get('--role') ?? [], 'role')) {
    const role = castRoleOf(name)?.recast ? name : namedItem(name, roles, 'role').name;
    parts.push(partMode([role, join(out, role), ...shared]));
  }

  if (species !== null && line.flags.has('--lineup')) {
    parts.push(partMode(['lineup', species, join(out, 'lineup'), ...shared]));
  }

  const cameras = line.options.get('--camera') ?? [];
  const demo = one('--demo');
  const time = one('--time');
  if (cameras.length === 0 && (demo !== null || time !== null)) {
    throw new Error('The options --demo and --time need --camera.');
  }
  if (cameras.length > 0) {
    const cameraOptions = cameras.flatMap((camera) => ['--camera', camera]);
    const demoOption = demo === null ? [] : ['--demo', demo];
    const timeOption = time === null ? [] : ['--time', time];
    const dir = join(out, 'play');
    parts.push(partMode(['play', dir, ...cameraOptions, ...demoOption, ...timeOption, ...shared]));
  }

  if (parts.length === 0) {
    throw new Error('The mode batch takes at least one of --species, --role, and --camera.');
  }
  return { parts, out, url, base };
}

const AUDIT_VIEWS: readonly string[] = ['back', '150', '-150', 'front', 'left', 'right'];

const AUDIT_ELEVATIONS: readonly number[] = [20, 40];

const AUDIT_BOX = '0.05,0.2,0.9,0.55';

const AUDIT_CROP = 2;

/**
 * Reads the command line of the mode `audit`: `audit <dir> [--roles <role,...>] [--url <url>]
 * [--base <ref>]`. It is a batch of the lineups of the roles (all roles with no `--roles`): each
 * moment of each role, from each view of {@link AUDIT_VIEWS}, at each height of
 * {@link AUDIT_ELEVATIONS}, as crops of {@link AUDIT_BOX} at {@link AUDIT_CROP} times, the commit
 * of `--base` above the working tree. Each role and height writes its cells into
 * `<dir>/<role>/e<height>/` and one sheet of all its moments as `<dir>/<role>-e<height>.png`.
 * Both trees build one time for all roles.
 */
function auditArgs(args: readonly string[]): BatchArgs | null {
  if (args[0] !== 'audit') {
    return null;
  }
  const line = modeLine(args.slice(1), ['--roles', '--url', '--base']);
  const [out, ...extra] = line.words;
  if (!out || extra.length > 0) {
    throw new Error(
      'The mode audit takes one output directory, such as: audit scratch/audit --roles conductor,harpist --base main',
    );
  }
  const one = (name: string): string | null => line.options.get(name)?.[0] ?? null;
  const url = one('--url');
  const base = one('--base');
  const shared = [
    ...(url === null ? [] : ['--url', url]),
    ...(base === null ? [] : ['--base', base]),
  ];
  const roleItems = CLOSE_ROLES.map((name) => ({ name }));
  const roles = onceEach(one('--roles')?.split(',') ?? CLOSE_ROLES, 'role').map(
    (name) => namedItem(name, roleItems, 'role').name,
  );

  const parts = roles.flatMap((role) =>
    AUDIT_ELEVATIONS.map((height): SingleMode => {
      const moments = ROLE_VIEWS[role].moments.map((moment) => moment.name).join(',');
      const mode = partMode([
        role,
        join(out, role, `e${height}`),
        '--lineup',
        '--moments',
        moments,
        '--views',
        AUDIT_VIEWS.join(','),
        '--elevation',
        String(height),
        '--crop',
        String(AUDIT_CROP),
        '--box',
        AUDIT_BOX,
        ...shared,
      ]);
      if (mode.kind !== 'role' || !mode.args.lineup) {
        throw new Error(`The audit part of ${role} is no lineup.`);
      }
      const lineup = { ...mode.args.lineup, sheet: join(out, `${role}-e${height}`) };
      return { kind: 'role', args: { ...mode.args, lineup } };
    }),
  );
  return { parts, out, url, base };
}

export function closeModeArgs(args: readonly string[]): CloseMode | null {
  const batch = batchArgs(args) ?? auditArgs(args);
  if (batch) {
    return { kind: 'batch', args: batch };
  }
  const parts = partsArgs(args);
  if (parts) {
    return { kind: 'parts', args: parts };
  }
  const species = speciesArgs(args);
  if (species) {
    return { kind: 'species', args: species };
  }
  const play = playArgs(args);
  if (play) {
    return { kind: 'play', args: play };
  }
  const lineup = lineupArgs(args);
  if (lineup) {
    return { kind: 'lineup', args: lineup };
  }
  const role = closeViewsArgs(args);
  return role ? { kind: 'role', args: role } : null;
}
