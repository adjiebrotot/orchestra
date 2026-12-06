/**
 * The modes of the close views: the union of the modes, the args of the modes `batch` and
 * `audit`, the parse of each mode, and the variant site of a batch.
 */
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
 * Gives the variant of the recast roles `<role>@<species>` of a batch: the scale of the size rule
 * of each recast role (`recastChanges()` of `tools/rig/src/recast-scale.ts`), as the close view of one
 * recast role takes it ({@link siteVariant}). The parts of these roles render on a site of their
 * own, because a scale such as `fox-red.violinScale` also changes a player of the cast. The build
 * of `--base` keeps the scale of its commit, as for one recast role.
 *
 * @param parts The parts of the batch.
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

/**
 * The command line of one mode of the tool that renders images: a role, a lineup, a view, play
 * frames, or the body parts of roles.
 */
export type SingleMode =
  | {
      /** The close view of a role. */
      readonly kind: 'role';
      /** The command line of the role. */
      readonly args: CloseViewsArgs;
    }
  | {
      /** A lineup of species. */
      readonly kind: 'lineup';
      /** The command line of the lineup. */
      readonly args: LineupArgs;
    }
  | {
      /** Species alone on their supports, at named views. */
      readonly kind: 'species';
      /** The command line of the mode. */
      readonly args: SpeciesArgs;
    }
  | {
      /** Play frames of a demo at named cameras. */
      readonly kind: 'play';
      /** The command line of the mode. */
      readonly args: PlayArgs;
    }
  | {
      /** Close-ups of the body parts of roles. */
      readonly kind: 'parts';
      /** The command line of the mode. */
      readonly args: PartsArgs;
    };

/** The command line of the mode `batch`: single modes that share one build of each tree. */
interface BatchArgs {
  /** The single modes, in their order, each with its own folder under the output directory. */
  readonly parts: readonly SingleMode[];
  /** The output directory. */
  readonly out: string;
  /** The URL of a running site of the working tree, or `null` for the built site. */
  readonly url: string | null;
  /** The commit, the branch, or the tag to compare with the working tree, or `null`. */
  readonly base: string | null;
}

/** The command line of the tool: one single mode, or a batch of single modes. */
export type CloseMode =
  | SingleMode
  | {
      /** Single modes that share one build of each tree. */
      readonly kind: 'batch';
      /** The command line of the batch. */
      readonly args: BatchArgs;
    };

/** The moments of the species of a batch with no `--moments`: the playing pose and the rest pose. */
const DEFAULT_BATCH_MOMENTS: readonly string[] = ['play', 'rest'];

/**
 * Reads the command line of one part of a batch with the reader of its single mode.
 *
 * @param args The command line of the single mode, such as `species cat dir/species-play`.
 * @returns The single mode.
 * @throws Error that lists the correct names, from the reader of the mode, and an error when no
 *   single mode matches.
 */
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
 *
 * @param args The arguments after the script.
 * @returns The command line, or `null` when the first argument is not `batch`.
 * @throws Error that lists the correct names, for an unknown species, view, moment, role, demo,
 *   or camera, and an error for a wrong option, a name or a zoom that comes two times, an option
 *   with no part, a batch with no part, or a missing word.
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

/** The views of the mode `audit`: the back and 30° to each side of it first, then the four sides. */
const AUDIT_VIEWS: readonly string[] = ['back', '150', '-150', 'front', 'left', 'right'];

/**
 * The camera heights of the mode `audit`, in degrees above the floor: a dent at the root of the
 * arm shows best from above.
 */
const AUDIT_ELEVATIONS: readonly number[] = [20, 40];

/** The box of the crops of the mode `audit`: the arms, the shoulders, and the upper trunk. */
const AUDIT_BOX = '0.05,0.2,0.9,0.55';

/** The crop factor of the mode `audit`. */
const AUDIT_CROP = 2;

/**
 * Reads the command line of the mode `audit`: `audit <dir> [--roles <role,...>] [--url <url>]
 * [--base <ref>]`. It is a batch of the lineups of the roles (all roles with no `--roles`): each
 * moment of each role, from each view of {@link AUDIT_VIEWS}, at each height of
 * {@link AUDIT_ELEVATIONS}, as crops of {@link AUDIT_BOX} at {@link AUDIT_CROP} times, the commit
 * of `--base` above the working tree. Each role and height writes its cells into
 * `<dir>/<role>/e<height>/` and one sheet of all its moments as `<dir>/<role>-e<height>.png`.
 * Both trees build one time for all roles.
 *
 * @param args The arguments after the script.
 * @returns The batch, or `null` when the first argument is not `audit`.
 * @throws Error that lists the roles, for an unknown role, and an error for a wrong option or a
 *   missing word.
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

/**
 * Reads the command line of one mode of the tool, or of a batch of modes.
 *
 * @param args The arguments after the script, with no {@link CHECK_FLAG}.
 * @returns The mode, or `null` when no mode matches.
 * @throws Error that lists the correct names, for a wrong value of the mode `species`, `play`,
 *   `batch`, `audit`, or `parts`.
 */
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
