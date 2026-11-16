import type { InputSchema, JsonValue, PropertySchema } from './model-context.ts';

/** The checked values of an input, by the name of the property, in one map for each type. */
export interface InputValues {
  readonly texts: ReadonlyMap<string, string>;
  /** The values of the properties of the types `number` and `integer`. */
  readonly numbers: ReadonlyMap<string, number>;
  readonly flags: ReadonlyMap<string, boolean>;
  /** The values of the properties of the type `array`: lists of integers. */
  readonly lists: ReadonlyMap<string, readonly number[]>;
}

/** The result of {@link checkInput}: the values, or the message of the first fault. */
export type InputCheck =
  | { readonly ok: true; readonly values: InputValues }
  | { readonly ok: false; readonly message: string };

/** The kind of a value of JSON. */
type JsonKind = 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';

/**
 * Gives the kind of a value of JSON.
 *
 * @param value The value.
 * @returns The kind.
 */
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

/**
 * Tells if a value of JSON is a text.
 *
 * @param value The value.
 * @returns True for a text.
 */
function isText(value: JsonValue): value is string {
  return jsonKind(value) === 'string';
}

/**
 * Tells if a value of JSON is a finite number.
 *
 * @param value The value.
 * @returns True for a finite number.
 */
function isNumber(value: JsonValue): value is number {
  return jsonKind(value) === 'number' && Number.isFinite(value);
}

/**
 * Tells if a value of JSON is a boolean.
 *
 * @param value The value.
 * @returns True for `true` or `false`.
 */
function isBoolean(value: JsonValue): value is boolean {
  return jsonKind(value) === 'boolean';
}

/**
 * Tells if a value of JSON is a list of integers.
 *
 * @param value The value.
 * @returns True for an array whose items are integers.
 */
function isIntegerList(value: JsonValue): value is readonly number[] {
  return Array.isArray(value) && value.every((item) => Number.isInteger(item));
}

/**
 * Tells if a value of JSON is an object.
 *
 * @param value The value.
 * @returns True for an object that is no array.
 */
function isObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return jsonKind(value) === 'object';
}

/** The checked values while {@link checkInput} reads them. */
interface ValueMaps {
  readonly texts: Map<string, string>;
  readonly numbers: Map<string, number>;
  readonly flags: Map<string, boolean>;
  readonly lists: Map<string, readonly number[]>;
}

/**
 * Checks one value against the schema of its property, and adds it to its map.
 *
 * @param name The name of the property.
 * @param schema The schema.
 * @param value The value.
 * @param maps The maps of the checked values.
 * @returns The message of its fault, or `null`.
 */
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
 * Checks the input of a tool against its schema (design 12.4), because the browser does not check
 * it (design 12.2). The check reads no clock and no DOM.
 *
 * @param schema The schema of the input.
 * @param input The input of the agent, parsed from JSON.
 * @returns The values, or the message of the first fault, which names the field.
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
