/**
 * The types of the parts of `document.modelContext` that the page uses (WebMCP, design 12.2). The
 * draft of 13 November 2026 gives them. They replace a types package, so the page gets no new
 * dependency (design 7.3).
 */

/** A value of JSON, as the browser gives an input and reads a result. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** An object of JSON: the input of a tool. */
export type JsonObject = { readonly [key: string]: JsonValue };

/** The JSON Schema of one property of an input (design 12.4). */
export interface PropertySchema {
  readonly type: 'string' | 'integer' | 'number' | 'boolean' | 'array';
  /** The text that the agent reads, at most 150 characters (design 12.2). */
  readonly description: string;
  readonly enum?: readonly (string | number)[];
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  /** The schema of each item of an array: an integer from its minimum. */
  readonly items?: { readonly type: 'integer'; readonly minimum: number };
  readonly maxItems?: number;
}

/** The JSON Schema of the input of a tool: an object with no other property (design 12.4). */
export interface InputSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, PropertySchema>>;
  readonly required: readonly string[];
  readonly additionalProperties: false;
}

/** The advice of a tool for the agent (S1 of design 12.2). */
export interface ToolAnnotations {
  /** True if the tool changes nothing. */
  readonly readOnlyHint?: boolean;
  /** True if the result can hold a text of a different person, such as a title of a file. */
  readonly untrustedContentHint?: boolean;
  /** True if the act has an effect outside the page that the user cannot undo at once. */
  readonly consequentialHint?: boolean;
}

/** The result of a tool, which the browser sends as JSON. */
export type ToolOutput = { readonly ok: boolean };

/** One tool of the page for `registerTool()`. */
export interface ModelContextTool {
  /** The name: 1 to 128 characters of ASCII letters, digits, `_`, `-`, and `.`. */
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: InputSchema;
  readonly annotations: ToolAnnotations;
  /**
   * Runs the tool. The browser parses the input from JSON, and sends the result as JSON.
   *
   * @param input The input of the agent. The browser does not check it against the schema.
   * @returns The result. A rejection gives the agent only an `OperationError`.
   */
  readonly execute: (input: JsonObject) => Promise<ToolOutput>;
}

/** The options of `registerTool()`. */
export interface RegisterToolOptions {
  /** An abort of the signal removes the tool. */
  readonly signal: AbortSignal;
}

/** The part of `document.modelContext` that the page uses. */
export interface ModelContext {
  /**
   * Registers a tool. A second tool with the same name, or a name that the browser refuses,
   * rejects the promise.
   *
   * @param tool The tool.
   * @param options The signal that removes it.
   */
  registerTool(tool: ModelContextTool, options: RegisterToolOptions): Promise<undefined>;
}

declare global {
  interface Document {
    /** The tools of the page for an agent (WebMCP), only in a browser that has the API. */
    readonly modelContext?: ModelContext;
  }
}
