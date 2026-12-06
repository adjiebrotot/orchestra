/**
 * The command line of the role mode of the close views, with the lineup and the crop boxes.
 */
import { resolve } from 'node:path';

import { GALLERY_PROBES } from '@pawchestra/web/gallery/items.ts';
import type { GalleryProbe } from '@pawchestra/web/gallery/items.ts';
import type { Recast } from '@pawchestra/core/pose/test-scene.ts';
import { optionValue } from '@pawchestra/site/ref-tree.ts';
import { CLOSE_ROLES, ROLE_VIEWS, castRoleOf, headViews, roleOf } from './roles.ts';
import type { CloseMoment, CloseRole, CloseViewAngle, LineAim, RoleViews } from './roles.ts';
import { aimOf, elevationOf, roleMoment, zoomOf } from './options.ts';

/**
 * Gives the close view of the role of a command line: the view of {@link ROLE_VIEWS}, with the
 * species and the recast of a recast role.
 *
 * @param args The role and its recast.
 * @returns The view.
 */
export function viewsOf(args: Pick<CloseViewsArgs, 'role' | 'recast'>): RoleViews {
  const own = ROLE_VIEWS[args.role];
  return args.recast ? { ...own, species: args.recast.species, recast: args.recast } : own;
}

/**
 * Gives the name of the role of a command line in the file names: the role, or the recast role.
 *
 * @param args The role and its recast.
 * @returns The name, such as `violinist@wolf`.
 */
export function roleName(args: Pick<CloseViewsArgs, 'role' | 'recast'>): string {
  return args.recast ? `${args.role}@${args.recast.species}` : args.role;
}

/** The command line of the close views. */
export interface CloseViewsArgs {
  /** The role. */
  readonly role: CloseRole;
  /** The recast of a recast role `<role>@<species>` ({@link castRoleOf}), or `null`. */
  readonly recast: Recast | null;
  /** The output directory. */
  readonly out: string;
  /** The URL of a running site of the working tree, or `null` for the built site. */
  readonly url: string | null;
  /** The commit, the branch, or the tag to compare with the working tree, or `null`. */
  readonly base: string | null;
  /** The zoom of the camera of `--zoom`, 1 or more, or `null` for the zoom of the role. */
  readonly zoom: number | null;
  /**
   * The angle of the camera above the floor of all views (`--elevation`), in degrees, or `null`
   * for the elevation of each view of the role.
   */
  readonly elevation: number | null;
  /**
   * The point of `--aim` at which a line camera looks ({@link aimOf}), or `null` for the point of
   * the role.
   */
  readonly aim: LineAim | null;
  /** The factor of the size of each cell (`--scale`): 1 gives {@link CELL}. */
  readonly scale: number;
  /**
   * The cells of `--pairs`, as `<moment>-<view>`, whose base and tree pair the tool writes, or
   * `null` for none ({@link pairCells}).
   */
  readonly pairs: readonly string[] | null;
  /** The box of `--crop` of each pair, or `null` for the whole cell ({@link cropOf}). */
  readonly crop: CropBox | null;
  /**
   * The GLB file of `--glb`, as an absolute path: the species of the role takes the body
   * that the export makes from the file (`tools/rig/src/glb-swap.ts`). `null` keeps the body of the tree.
   */
  readonly glb: string | null;
  /** The hold changes of `--set` (`setHolds()` of `tools/rig/src/hold-sets.ts`), or `null` for none. */
  readonly holds: string | null;
  /**
   * The probes of `--probe` ({@link probesOf}), one grid each, or `null` for the grid with no
   * probe.
   */
  readonly probes: readonly GalleryProbe[] | null;
  /** The target of `--target`: `head` for the face crops ({@link headViews}), or `null`. */
  readonly target: 'head' | null;
  /** The views of `--views` ({@link viewList}), or `null` for the views of the role. */
  readonly views: readonly CloseViewAngle[] | null;
  /** The names of the moments of `--moments`, or `null` for the moments of the role. */
  readonly moments: readonly string[] | null;
  /**
   * The lineup of `--lineup` ({@link writeLineups}), or `null` for none: the rows of the commit, the
   * working tree, and each role of `--with`, one image for each moment.
   */
  readonly lineup: RoleLineup | null;
  /**
   * The box of each cell of `--sheet` ({@link cropOf}), {@link WHOLE_CELL} with no `--box`, or
   * `null` for no sheet. A sheet is one image for each view, with the commit of `--base` above
   * the working tree at each moment ({@link writeSheets}).
   */
  readonly sheet: CropBox | null;
}

/** The lineup of the close views of a role (`--lineup`). */
export interface RoleLineup {
  /** The other roles of `--with`, one row each, from the working tree. */
  readonly roles: readonly CloseRole[];
  /** The factor of `--crop <n>`: 1 for the whole cells, or 2 or 3 for crops of the box at n times. */
  readonly crop: number;
  /** The box of the crops of `--box`, as shares of the cell ({@link cropOf}). */
  readonly box: CropBox;
  /**
   * The path of one sheet of the crops of all moments, with no extension (the mode `audit`), or
   * `null` for none. The sheet needs a crop factor above 1.
   */
  readonly sheet?: string | null;
}

/** The views of the lineup with no `--views`: the front, the back, and each side. */
const LINEUP_VIEWS: readonly string[] = ['front', 'back', 'left', 'right'];

/** The box of the crops of the lineup with no `--box`: the arms and the upper body at zoom 1.5. */
const LINEUP_BOX: CropBox = { x: 0.1, y: 0.25, width: 0.8, height: 0.5 };

/** The box of the whole cell: a cell of `--sheet` with no `--box`, or a pair with no `--crop`. */
export const WHOLE_CELL: CropBox = { x: 0, y: 0, width: 1, height: 1 };

/** The views that each role has by name in `--views`, with their turns of the camera. */
const NAMED_VIEWS: readonly CloseViewAngle[] = [
  { name: 'front', azimuth: 0 },
  { name: 'back', azimuth: 180 },
  { name: 'left', azimuth: -90 },
  { name: 'right', azimuth: 90 },
];

/**
 * Reads the views of `--views <view,...>`: a view of the role or of {@link NAMED_VIEWS} by its
 * name, or a turn of the camera in degrees, such as `35` or `-35`, which takes the name `az35`.
 *
 * @param role The views of the role.
 * @param value The text of the option.
 * @returns The views, in their order.
 * @throws Error for an unknown name or a view that comes two times.
 */
function viewList(role: RoleViews, value: string): CloseViewAngle[] {
  const views = value.split(',').map((name): CloseViewAngle => {
    const own = [...role.views, ...NAMED_VIEWS].find((view) => view.name === name);
    if (own) {
      return own;
    }
    const azimuth = Number(name);
    if (name.trim() === '' || !Number.isInteger(azimuth) || Math.abs(azimuth) > 180) {
      throw new Error(
        `The option --views takes the views ${[...new Set([...role.views, ...NAMED_VIEWS].map((view) => view.name))].join(', ')} or a whole turn in degrees from -180 to 180, such as 35, and not "${name}".`,
      );
    }
    return { name: `az${azimuth}`, azimuth };
  });
  const names = views.map((view) => view.name);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) {
    throw new Error(`The view "${twice}" comes two times in --views.`);
  }
  return views;
}

/**
 * Gives the moments of the lineup with no `--moments`: the first moment of the role and its rest.
 *
 * @param role The close view of the role.
 * @returns The names of the moments.
 */
function lineupMoments(role: RoleViews): string[] {
  const [first] = role.moments;
  const rest = role.moments.find((moment) => moment.rest);
  return [first, rest].flatMap((moment, i, all) =>
    moment && all.indexOf(moment) === i ? [moment.name] : [],
  );
}

/**
 * Gives the moment of another role of the lineup for a moment of the role: the moment of the same
 * name, else the rest for a rest and the first moment for each other moment.
 *
 * @param role The other role.
 * @param moment The moment of the role.
 * @returns The moment of the other role.
 */
export function partnerMoment(role: RoleViews, moment: CloseMoment): CloseMoment {
  const same = role.moments.find((own) => own.name === moment.name);
  const rest = role.moments.find((own) => own.rest);
  const [first] = role.moments;
  const found = same ?? (moment.rest ? rest : first) ?? first;
  if (!found) {
    throw new Error('The role has no moment.');
  }
  return found;
}

/**
 * Reads the probes of `--probe <probe,...>`, such as `colors,normals`: each a probe of the
 * gallery query `probe` (design 7.1), one time each.
 *
 * @param value The text of the option.
 * @returns The probes, in their order.
 * @throws Error that lists the probes, for an unknown probe or a probe that comes two times.
 */
function probesOf(value: string): GalleryProbe[] {
  const probes = value
    .split(',')
    .flatMap((name) => GALLERY_PROBES.filter((probe) => probe === name));
  if (probes.length !== value.split(',').length || new Set(probes).size !== probes.length) {
    throw new Error(
      `The option --probe takes the probes ${GALLERY_PROBES.join(', ')}, each one time, separated by commas, and not "${value}".`,
    );
  }
  return probes;
}

/**
 * A box of a cell, as shares of the width and the height of the cell, from its top left corner:
 * the same box at each `--scale`.
 */
export interface CropBox {
  /** The left side, from 0 to 1. */
  readonly x: number;
  /** The top side, from 0 to 1. */
  readonly y: number;
  /** The width, above 0. The box ends at 1 or before. */
  readonly width: number;
  /** The height, above 0. The box ends at 1 or before. */
  readonly height: number;
}

/**
 * Reads the box of `--crop <x>,<y>,<w>,<h>`: shares of the cell from its top left corner, such as
 * `0.25,0.2,0.5,0.45`.
 *
 * @param value The text of the option.
 * @returns The box.
 * @throws Error if the text has not four numbers, or if the box is not inside the cell.
 */
function cropOf(value: string): CropBox {
  const parts = value.split(',').map((part) => (part.trim() === '' ? Number.NaN : Number(part)));
  const [x = Number.NaN, y = Number.NaN, width = Number.NaN, height = Number.NaN] = parts;
  const inside =
    parts.length === 4 &&
    parts.every((part) => Number.isFinite(part)) &&
    x >= 0 &&
    y >= 0 &&
    width > 0 &&
    height > 0 &&
    x + width <= 1 &&
    y + height <= 1;
  if (!inside) {
    throw new Error(
      `The option --crop takes <x>,<y>,<w>,<h> as shares of the cell inside 0 to 1, such as 0.25,0.2,0.5,0.45, and not "${value}".`,
    );
  }
  return { x, y, width, height };
}

/**
 * Chooses the cells of `--pairs` of a role: a name of a view (`front`) takes the cell of the view
 * at each moment, and a name `<moment>-<view>` takes one cell.
 *
 * @param role The views and the moments of the role.
 * @param names The names of `--pairs`.
 * @returns The cells, as `<moment>-<view>`, in the order of the grid.
 * @throws Error if a name names no view and no cell of the role.
 */
function pairCells(role: RoleViews, names: readonly string[]): string[] {
  const cells = role.moments.flatMap((moment) =>
    role.views.map((view) => ({ cell: `${moment.name}-${view.name}`, view: view.name })),
  );
  const unknown = names.filter(
    (name) => !cells.some(({ cell, view }) => name === cell || name === view),
  );
  if (unknown.length > 0) {
    throw new Error(
      `The option --pairs names no view or cell of the role: ${unknown.join(', ')}. The views are ${role.views.map((view) => view.name).join(', ')}, and a cell is <moment>-<view>, such as ${cells[0]?.cell ?? 'play-front'}.`,
    );
  }
  return cells
    .filter(({ cell, view }) => names.includes(cell) || names.includes(view))
    .map(({ cell }) => cell);
}

/** The largest factor of the cell size of `--scale`: the grid of a role stays below 16,384 px. */
const MAX_SCALE = 3;

/**
 * Reads the factor of the cell size of `--scale`.
 *
 * @param value The text of the option, or `null` with no option.
 * @returns The factor: 1 with no option.
 * @throws Error if the factor is not a number above 0 and at most {@link MAX_SCALE}.
 */
function scaleOf(value: string | null): number {
  if (value === null) {
    return 1;
  }
  const scale = Number(value);
  if (!Number.isFinite(scale) || scale <= 0 || scale > MAX_SCALE) {
    throw new Error(
      `The option --scale takes a number above 0 and at most ${MAX_SCALE}, such as 2, and not "${value}".`,
    );
  }
  return scale;
}

/**
 * Reads the command line of the close views: `<role> <dir> [--target head] [--views <view|deg,...>]
 * [--moments <moment,...>] [--zoom <n>] [--elevation <deg>] [--aim <x>,<z>,<height>] [--scale <n>]
 * [--probe <probe,...>] [--url <url>] [--glb <file>] [--set <changes>] [--lineup [--with
 * <role,...>] [--crop <n>] [--box <x>,<y>,<w>,<h>]] [--base <ref> [--pairs <view|cell,...> [--crop
 * <x>,<y>,<w>,<h>]] [--sheet [--box <x>,<y>,<w>,<h>]]]`. `--aim` points the camera at a part,
 * such as a wrist of the conductor ({@link aimOf}). With `--lineup`, the views are
 * {@link LINEUP_VIEWS} and the moments {@link lineupMoments} unless `--views` and `--moments`
 * give others. `--sheet` gives one sheet for each view ({@link writeSheets}), with the cells of
 * `--scale` cut to the box of `--box`. A moment `lift<n>` or `lower<n>` gives the share n / 100 of
 * that move ({@link roleMoment}), such as `lift30`.
 *
 * @param args The arguments after the script.
 * @returns The command line, or `null` when it is not correct.
 * @throws Error if a target, a zoom, an elevation, a scale, a probe, a pair, a view, a moment, a
 *   role of `--with`, or a crop does not fit, if `--pairs` or `--sheet` comes with no `--base`,
 *   `--crop` with no `--pairs` or `--lineup`, `--with` or a factor of `--crop` with no
 *   `--lineup`, or `--box` with no `--lineup` or `--sheet`, if `--lineup` comes with `--probe`,
 *   `--target`, `--pairs`, or `--sheet`, if `--set` comes more than one time, or if `--glb` or
 *   `--set` comes with `--url`.
 */
export function closeViewsArgs(args: readonly string[]): CloseViewsArgs | null {
  const cast = castRoleOf(args[0]);
  const role = cast?.role;
  const out = args[1];
  const url = optionValue(args, '--url');
  const base = optionValue(args, '--base');
  const zoom = optionValue(args, '--zoom');
  const elevation = optionValue(args, '--elevation');
  const aim = optionValue(args, '--aim');
  const scale = optionValue(args, '--scale');
  const pairs = optionValue(args, '--pairs');
  const crop = optionValue(args, '--crop');
  const glb = optionValue(args, '--glb');
  const holds = optionValue(args, '--set');
  const probe = optionValue(args, '--probe');
  const target = optionValue(args, '--target');
  const views = optionValue(args, '--views');
  const moments = optionValue(args, '--moments');
  const withRoles = optionValue(args, '--with');
  const box = optionValue(args, '--box');
  const lineup = args.includes('--lineup');
  const sheet = args.includes('--sheet');
  const given = [url, base, zoom, elevation, scale, pairs, crop, glb, holds, probe, target];
  if (
    !role ||
    !out ||
    out.startsWith('--') ||
    [...given, views, moments, withRoles, box].includes(undefined)
  ) {
    return null;
  }
  const factor = crop !== null && crop !== undefined && /^\d$/.test(crop) ? Number(crop) : null;
  if (!lineup && (withRoles || factor !== null)) {
    throw new Error('The options --with and --crop <n> need --lineup.');
  }
  if (!lineup && !sheet && box) {
    throw new Error('The option --box needs --lineup or --sheet.');
  }
  if (lineup && (probe || target || pairs || sheet)) {
    throw new Error('The option --lineup takes no --probe, --target, --pairs, or --sheet.');
  }
  if (sheet && !base) {
    throw new Error(
      'The option --sheet needs --base, because the top row of each sheet is the base.',
    );
  }
  if (factor !== null && (factor < 1 || factor > MAX_SCALE)) {
    throw new Error(`The option --crop of --lineup takes 1 to ${MAX_SCALE}, and not "${crop}".`);
  }
  if (lineup && crop !== null && factor === null) {
    throw new Error(`The option --crop of --lineup takes a factor, such as 2, and not "${crop}".`);
  }
  const ownViews = viewsOf({ role, recast: cast.recast });
  const momentNames = moments
    ? moments.split(',').map((name) => roleMoment(ownViews, name).name)
    : null;
  const partners = (withRoles?.split(',') ?? []).map((name) => {
    const other = roleOf(name);
    if (!other) {
      throw new Error(
        `The option --with takes the roles ${CLOSE_ROLES.join(', ')}, and not "${name}".`,
      );
    }
    return other;
  });
  if (target !== null && target !== 'head') {
    throw new Error(`The option --target takes head, and not "${target}".`);
  }
  if (args.filter((arg) => arg === '--set').length > 1) {
    throw new Error('The option --set comes more than one time. The close views show one variant.');
  }
  if ((glb || holds) && url) {
    throw new Error('The options --glb and --set build a site of their own, so --url does not go.');
  }
  if (pairs && !base) {
    throw new Error('The option --pairs needs --base, because each pair holds the base cell.');
  }
  if (crop && !pairs && !lineup) {
    throw new Error('The option --crop needs --pairs or --lineup.');
  }
  return {
    role,
    recast: cast.recast,
    out,
    url: url ?? null,
    base: base ?? null,
    zoom: zoom ? zoomOf(zoom) : null,
    elevation: elevationOf(elevation ?? undefined),
    aim: aimOf(aim ?? undefined),
    scale: scaleOf(scale ?? null),
    pairs: pairs ? pairCells(target ? headViews(ownViews) : ownViews, pairs.split(',')) : null,
    crop: crop && !lineup ? cropOf(crop) : null,
    glb: glb ? resolve(glb) : null,
    holds: holds ?? null,
    probes: probe ? probesOf(probe) : null,
    target: target ?? null,
    views: views
      ? viewList(ownViews, views)
      : lineup
        ? viewList(ownViews, LINEUP_VIEWS.join(','))
        : null,
    moments: momentNames ?? (lineup ? lineupMoments(ownViews) : null),
    lineup: lineup
      ? { roles: partners, crop: factor ?? 1, box: box ? cropOf(box) : LINEUP_BOX }
      : null,
    sheet: sheet ? (box ? cropOf(box) : WHOLE_CELL) : null,
  };
}
