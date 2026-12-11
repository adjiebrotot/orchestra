// The types of `document.modelContext` from the WebMCP draft of 13 November 2026 (design 12.2,
// 7.3). They replace a types package, so the page gets no new dependency.

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type JsonObject = { readonly [key: string]: JsonValue };

export interface PropertySchema {
  readonly type: 'string' | 'integer' | 'number' | 'boolean' | 'array';
  /** At most 150 characters (design 12.2). */
  readonly description: string;
  readonly enum?: readonly (string | number)[];
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly items?: { readonly type: 'integer'; readonly minimum: number };
  readonly maxItems?: number;
}

export interface InputSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, PropertySchema>>;
  readonly required: readonly string[];
  readonly additionalProperties: false;
}

/** S1 of design 12.2. */
export interface ToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly untrustedContentHint?: boolean;
  readonly consequentialHint?: boolean;
}

export type ToolOutput = { readonly ok: boolean };

interface ModelContextTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: InputSchema;
  readonly annotations: ToolAnnotations;
  /** The browser does not check `input`, and a rejection gives only an `OperationError`. */
  readonly execute: (input: JsonObject) => Promise<ToolOutput>;
}

interface RegisterToolOptions {
  readonly signal: AbortSignal;
}

export interface ModelContext {
  registerTool(tool: ModelContextTool, options: RegisterToolOptions): Promise<undefined>;
}

declare global {
  interface Document {
    readonly modelContext?: ModelContext;
  }
}
