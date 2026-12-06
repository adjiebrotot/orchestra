export interface SfzRegion {
  readonly sample: string;
  readonly lokey: number;
  readonly hikey: number;
  readonly pitchKeycenter: number;
  readonly lovel: number;
  readonly hivel: number;
  readonly volume: number;
  readonly tune: number;
  readonly offset: number;
  readonly seqPosition: number;
  readonly lorand: number;
  readonly trigger: string;
  readonly locc64: number;
  readonly hicc64: number;
  readonly ampegAttack: number;
  readonly ampegRelease: number;
}

const SCOPES = ['control', 'global', 'master', 'group'] as const;

type SfzHeader = (typeof SCOPES)[number] | 'region';

const NOTE_LETTERS: ReadonlyMap<string, number> = new Map([
  ['c', 0],
  ['d', 2],
  ['e', 4],
  ['f', 5],
  ['g', 7],
  ['a', 9],
  ['b', 11],
]);

/** As in the SFZ format, `c4` is 60. */
export function noteNumber(value: string): number {
  if (/^-?\d+$/.test(value)) {
    return Number(value);
  }
  const match = /^([a-g])([#b]?)(-?\d+)$/i.exec(value);
  const letter = match?.[1];
  const semitone = letter === undefined ? undefined : NOTE_LETTERS.get(letter.toLowerCase());
  if (!match || semitone === undefined) {
    throw new Error(`"${value}" is not a key.`);
  }
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return (Number(match[3]) + 1) * 12 + semitone + accidental;
}

function isHeader(value: string): value is SfzHeader {
  return value === 'region' || SCOPES.some((scope) => scope === value);
}

function lineOpcodes(line: string): [string, string][] {
  const matches = [...line.matchAll(/(?:^|\s)(\w+)=/g)];
  return matches.map((match, index) => {
    const valueStart = match.index + match[0].length;
    const end = matches[index + 1]?.index ?? line.length;
    return [match[1] ?? '', line.slice(valueStart, end).trim()];
  });
}

function numberOf(opcodes: ReadonlyMap<string, string>, name: string, fallback: number): number {
  const value = opcodes.get(name);
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`The opcode ${name}=${value} is not a number.`);
  }
  return parsed;
}

function keyOf(opcodes: ReadonlyMap<string, string>, name: string): number | undefined {
  const value = opcodes.get(name);
  return value === undefined ? undefined : noteNumber(value);
}

function regionOf(opcodes: ReadonlyMap<string, string>): SfzRegion {
  const sample = opcodes.get('sample');
  if (!sample) {
    throw new Error('A region has no sample.');
  }
  const path = `${opcodes.get('default_path') ?? ''}${sample}`.replaceAll('\\', '/');
  const key = keyOf(opcodes, 'key');
  const lokey = keyOf(opcodes, 'lokey') ?? key ?? 0;
  const hikey = keyOf(opcodes, 'hikey') ?? key ?? 127;
  let lovel = numberOf(opcodes, 'lovel', 0);
  let hivel = numberOf(opcodes, 'hivel', 127);
  if (opcodes.has('xfout_lovel') || opcodes.has('xfout_hivel')) {
    const middle =
      (numberOf(opcodes, 'xfout_lovel', 0) + numberOf(opcodes, 'xfout_hivel', 127)) / 2;
    hivel = Math.min(hivel, Math.floor(middle));
  }
  if (opcodes.has('xfin_lovel') || opcodes.has('xfin_hivel')) {
    const middle = (numberOf(opcodes, 'xfin_lovel', 0) + numberOf(opcodes, 'xfin_hivel', 127)) / 2;
    lovel = Math.max(lovel, Math.floor(middle) + 1);
  }
  return {
    sample: path.replace(/^\.\//, ''),
    lokey,
    hikey,
    pitchKeycenter: keyOf(opcodes, 'pitch_keycenter') ?? key ?? 60,
    lovel,
    hivel,
    volume: numberOf(opcodes, 'volume', 0),
    tune: numberOf(opcodes, 'tune', 0),
    offset: numberOf(opcodes, 'offset', 0),
    seqPosition: numberOf(opcodes, 'seq_position', 1),
    lorand: numberOf(opcodes, 'lorand', 0),
    trigger: opcodes.get('trigger') ?? 'attack',
    locc64: numberOf(opcodes, 'locc64', 0),
    hicc64: numberOf(opcodes, 'hicc64', 127),
    ampegAttack: numberOf(opcodes, 'ampeg_attack', 0),
    ampegRelease: numberOf(opcodes, 'ampeg_release', 0),
  };
}

/**
 * A region inherits the opcodes of the headers before it. The parser reads only the opcodes of
 * {@link SfzRegion}.
 */
export function parseSfz(text: string): SfzRegion[] {
  const scopes = new Map<SfzHeader, ReadonlyMap<string, string>>();
  const result: SfzRegion[] = [];
  let header: SfzHeader | undefined;
  let opcodes = new Map<string, string>();
  const close = (): void => {
    if (header === 'region') {
      const merged = new Map<string, string>();
      for (const scope of SCOPES) {
        for (const [name, value] of scopes.get(scope) ?? []) {
          merged.set(name, value);
        }
      }
      for (const [name, value] of opcodes) {
        merged.set(name, value);
      }
      result.push(regionOf(merged));
    } else if (header) {
      scopes.set(header, opcodes);
    }
  };
  for (const rawLine of text.replaceAll('\r', '').split('\n')) {
    const line = rawLine.replace(/\/\/.*$/, '');
    for (const part of line.split(/(<\w+>)/)) {
      const name = /^<(\w+)>$/.exec(part)?.[1];
      if (name === undefined) {
        for (const [opcode, value] of lineOpcodes(part)) {
          opcodes.set(opcode, value);
        }
        continue;
      }
      close();
      header = isHeader(name) ? name : undefined;
      opcodes = new Map();
      if (header && header !== 'region') {
        for (const inner of SCOPES.slice(SCOPES.indexOf(header) + 1)) {
          scopes.delete(inner);
        }
      }
    }
  }
  close();
  return result;
}
