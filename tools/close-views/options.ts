/**
 * The shared options of the modes of the close views: the parse of a mode line and its values.
 */
import type { CloseMoment, LineAim, RoleViews } from './roles.ts';

/** The command line of a mode after its name: its words and the values of its options. */
interface ModeLine {
  /** The arguments that are not options or values of options, in their order. */
  readonly words: readonly string[];
  /** The values of each option that the command line gives, in their order. */
  readonly options: ReadonlyMap<string, readonly string[]>;
  /** The options with no value that the command line gives. */
  readonly flags: ReadonlySet<string>;
}

/**
 * Splits the command line of a mode into its words and its options. Each option takes one value,
 * and a flag takes none. A value can start with one `-`, such as the drag `-120,40,3`, but not
 * with `--`.
 *
 * @param args The arguments after the name of the mode.
 * @param known The options of the mode with a value, such as `--url`.
 * @param repeated The options of the mode that can come more than one time.
 * @param flags The options of the mode with no value, such as `--lineup`.
 * @returns The words, the options, and the flags.
 * @throws Error for an option that the mode does not know, an option with no value, or an option
 *   or a flag that comes two times and cannot repeat.
 */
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
 * Finds a moment of a role by its name. A name `lift<n>` or `lower<n>` that the role does not have,
 * with `<n>` from 0 to 100, gives the share n / 100 of that move at the time of the moves of the
 * role ({@link halfMoves}), so that `--moments` shows a whole move in steps.
 *
 * @param role The close view of the role.
 * @param name The name of the moment.
 * @returns The moment.
 * @throws Error if the role has no moment of the name and the name is no share of a move of the
 *   role.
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

/**
 * Gives the item of a list that has a name.
 *
 * @param name The name from the command line.
 * @param items The items, each with its name.
 * @param kind The kind of the items in the message, such as `view`.
 * @returns The item.
 * @throws Error that lists the names of the items, for a name that no item has.
 */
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

/**
 * The largest elevation of `--elevation`, in degrees: the gallery limits the elevation of a close
 * view to 0° to 89° (`closeView()` of `apps/web/src/gallery/items.ts`).
 */
const MAX_ELEVATION = 89;

/**
 * Reads the zoom of `--zoom`.
 *
 * @param value The text of the option, or `undefined` with no option.
 * @returns The zoom: 1 with no option.
 * @throws Error if the zoom is not a number of 1 or more.
 */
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
 * Reads the point of `--aim`: the x and the z of the vertical line of a line camera, and the
 * height of the point that it looks at, in meters, such as `0.36,-0.1,1.2` for the left wrist of
 * the conductor.
 *
 * @param value The text of the option, or `undefined` with no option.
 * @returns The point, or `null` with no option.
 * @throws Error if the text is not three numbers.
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

/**
 * Reads the elevation of `--elevation`.
 *
 * @param value The text of the option, or `undefined` with no option.
 * @returns The elevation in degrees, or `null` with no option.
 * @throws Error if the elevation is not a number from 0 to {@link MAX_ELEVATION}.
 */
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

/**
 * Checks that each name of a list comes one time, because two parts with one name write the same
 * files.
 *
 * @param names The names.
 * @param kind The kind of the names in the message, such as `moment`.
 * @returns The names.
 * @throws Error for a name that comes two times.
 */
export function onceEach(names: readonly string[], kind: string): readonly string[] {
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) {
    throw new Error(`The ${kind} "${twice}" comes two times.`);
  }
  return names;
}
