// The few web globals that the pure core uses. Each runtime of the project (the browser, the
// audio worklet, Node, and the server) has them, but the ES2023 lib does not declare them. Only
// packages/core/tsconfig.json reads this file. The root tsconfig.json gets the full types from
// the DOM lib, and the two declarations cannot be in one program.

/** The options of {@link TextDecoder}. */
interface TextDecoderOptions {
  /** True to throw on bytes that are not valid in the encoding. */
  fatal?: boolean;
}

/** Decodes bytes into text. */
declare class TextDecoder {
  constructor(label?: string, options?: TextDecoderOptions);
  decode(input?: Uint8Array): string;
}

/** Encodes text into UTF-8 bytes. */
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

/** Decodes a Base64 text into a text with one character for each byte. */
declare function atob(data: string): string;

/** Encodes a text with one character for each byte into Base64. */
declare function btoa(data: string): string;
