import type { CloseMoment, LineAim, RoleViews } from './roles.ts';

interface ModeLine {
  readonly words: readonly string[];
  readonly options: ReadonlyMap<string, readonly string[]>;
  readonly flags: ReadonlySet<string>;
}

/** A value can start with one `-`, such as the drag `-120,40,3`, but not with `--`. */
export function modeLine(
  args: readonly string[],
  known: readonly string[],
  repeated: readonly string[] = [],
  flags: readonly string[] = [],
): ModeLine {
  const words: string[] = [];
  const options = new Map<string, string[]>();
  const given = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (!arg.startsWith('--')) {
      words.push(arg);
      continue;
    }

    if (flags.includes(arg)) {
      if (given.has(arg)) {
        throw new Error(`The option ${arg} comes two times.`);
      }
      given.add(arg);
      continue;
    }
    if (!known.includes(arg)) {
      const names = [...known, ...flags].join(', ');
      throw new Error(`The option ${arg} is not known. The options are: ${names}.`);
    }
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`The option ${arg} has no value.`);
    }
    const values = options.get(arg) ?? [];
    if (values.length > 0 && !repeated.includes(arg)) {
      throw new Error(`The option ${arg} comes two times.`);
    }
    values.push(value);
    options.set(arg, values);
    i++;
  }
  return { words, options, flags: given };
}

/**
 * A name `lift<n>` or `lower<n>` that the role does not have, with `<n>` from 0 to 100, gives the
 * share n / 100 of that move at the time of the moves of the role ({@link halfMoves}), so that
 * `--moments` shows a whole move in steps.
 */
export function roleMoment(role: RoleViews, name: string): CloseMoment {
  const own = role.moments.find((moment) => moment.name === name);
  const found = /^(lift|lower)(\d{1,3})$/.exec(name);
  const moves = role.moments.find((moment) => moment.move);
  const share = Number(found?.[2]);
  if (own || !found || !moves || share > 100) {
    return own ?? namedItem(name, role.moments, 'moment');
  }
  const kind = found[1] === 'lift' ? 'lift' : 'lower';
  return { name, time: moves.time, rest: false, move: { kind, share: share / 100 } };
}

export function namedItem<T extends { readonly name: string }>(
  name: string,
  items: readonly T[],
  kind: string,
): T {
  const item = items.find((candidate) => candidate.name === name);
  if (!item) {
    const names = items.map((candidate) => candidate.name).join(', ');
    throw new Error(`The ${kind} "${name}" is not known. The correct names are: ${names}.`);
  }
  return item;
}

const MAX_ELEVATION = 89;

export function zoomOf(value: string | undefined): number {
  if (value === undefined) {
    return 1;
  }
  const zoom = Number(value);
  if (!Number.isFinite(zoom) || zoom < 1) {
    throw new Error(
      `The option --zoom takes a number of 1 or more, such as 3, and not "${value}".`,
    );
  }
  return zoom;
}

/**
 * The x and the z of the vertical line of a line camera, and the height of the point that it looks
 * at, in meters, such as `0.36,-0.1,1.2` for the left wrist of the conductor.
 */
export function aimOf(value: string | undefined): LineAim | null {
  if (value === undefined) {
    return null;
  }
  const numbers = value.split(',').map(Number);
  const [x, z, target] = numbers;
  if (
    numbers.length !== 3 ||
    x === undefined ||
    z === undefined ||
    target === undefined ||
    !numbers.every(Number.isFinite)
  ) {
    throw new Error(
      `The option --aim takes the x, the z, and the height in meters, such as 0.36,-0.1,1.2, and not "${value}".`,
    );
  }
  return { x, z, target };
}

export function elevationOf(value: string | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  const elevation = Number(value);
  if (!Number.isFinite(elevation) || elevation < 0 || elevation > MAX_ELEVATION) {
    throw new Error(
      `The option --elevation takes a number of degrees from 0 to ${MAX_ELEVATION}, and not "${value}".`,
    );
  }
  return elevation;
}

/** Two parts with one name write the same files. */
export function onceEach(names: readonly string[], kind: string): readonly string[] {
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) {
    throw new Error(`The ${kind} "${twice}" comes two times.`);
  }
  return names;
}
