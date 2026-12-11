import type { InputSchema, JsonValue, PropertySchema } from './model-context.ts';

export interface InputValues {
  readonly texts: ReadonlyMap<string, string>;
  readonly numbers: ReadonlyMap<string, number>;
  readonly flags: ReadonlyMap<string, boolean>;
  readonly lists: ReadonlyMap<string, readonly number[]>;
}

type InputCheck =
  | { readonly ok: true; readonly values: InputValues }
  | { readonly ok: false; readonly message: string };

type JsonKind = 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';

function jsonKind(value: JsonValue): JsonKind {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the input of a tool is an I/O boundary.
  const kind = typeof value;
  return kind === 'string' || kind === 'number' || kind === 'boolean' ? kind : 'object';
}

function isText(value: JsonValue): value is string {
  return jsonKind(value) === 'string';
}

function isNumber(value: JsonValue): value is number {
  return jsonKind(value) === 'number' && Number.isFinite(value);
}

function isBoolean(value: JsonValue): value is boolean {
  return jsonKind(value) === 'boolean';
}

function isIntegerList(value: JsonValue): value is readonly number[] {
  return Array.isArray(value) && value.every((item) => Number.isInteger(item));
}

function isObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return jsonKind(value) === 'object';
}

interface ValueMaps {
  readonly texts: Map<string, string>;
  readonly numbers: Map<string, number>;
  readonly flags: Map<string, boolean>;
  readonly lists: Map<string, readonly number[]>;
}

function checkValue(
  name: string,
  schema: PropertySchema,
  value: JsonValue,
  maps: ValueMaps,
): string | null {
  const field = `The field ${name}`;
  if (schema.type === 'boolean') {
    if (!isBoolean(value)) {
      return `${field} must be true or false.`;
    }
    maps.flags.set(name, value);
    return null;
  }
  if (schema.type === 'array') {
    const least = schema.items?.minimum ?? 0;
    const most = schema.maxItems ?? Infinity;
    if (!isIntegerList(value) || value.some((item) => item < least) || value.length > most) {
      return `${field} must be a list of at most ${most} integers from ${least}.`;
    }
    maps.lists.set(name, value);
    return null;
  }
  if (schema.type === 'string') {
    if (!isText(value)) {
      return `${field} must be a text.`;
    }
    const least = schema.minLength ?? 0;
    const most = schema.maxLength ?? Infinity;
    if (value.length < least || value.length > most) {
      return `${field} must have ${least} to ${most} characters.`;
    }
    if (schema.enum && !schema.enum.includes(value)) {
      return `${field} must be one of: ${schema.enum.join(', ')}.`;
    }
    maps.texts.set(name, value);
    return null;
  }

  const integer = schema.type === 'integer';
  if (!isNumber(value) || (integer && !Number.isInteger(value))) {
    return `${field} must be ${integer ? 'an integer' : 'a number'}.`;
  }
  const least = schema.minimum ?? -Infinity;
  const most = schema.maximum ?? Infinity;
  if (value < least || value > most) {
    return `${field} must be from ${least} to ${most}.`;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    return `${field} must be one of: ${schema.enum.join(', ')}.`;
  }
  maps.numbers.set(name, value);
  return null;
}

/**
 * Checks the input of a tool against its schema, because the browser does not check it (design
 * 12.2, 12.4).
 */
export function checkInput(schema: InputSchema, input: JsonValue): InputCheck {
  if (!isObject(input)) {
    return { ok: false, message: 'The input must be a JSON object.' };
  }

  const maps: ValueMaps = {
    texts: new Map(),
    numbers: new Map(),
    flags: new Map(),
    lists: new Map(),
  };
  for (const [name, value] of Object.entries(input)) {
    const property = schema.properties[name];
    if (!property) {
      return { ok: false, message: `The field ${name} is not an input of this tool.` };
    }
    const message = checkValue(name, property, value, maps);
    if (message !== null) {
      return { ok: false, message };
    }
  }
  const given = new Set(Object.keys(input));
  const missing = schema.required.find((name) => !given.has(name));
  if (missing !== undefined) {
    return { ok: false, message: `The field ${missing} is required.` };
  }
  return { ok: true, values: maps };
}
