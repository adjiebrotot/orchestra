/**
 * The in-repo stub of `document.modelContext` (WebMCP, design 12.9). `tools/measure/src/agent-check.ts` adds
 * it to a page as an init script, before the scripts of the page run. It follows the draft of 13
 * November 2026 (S1 of design 12.2) for the parts that the check needs:
 *
 * - `registerTool(tool, { signal })` checks the name, refuses a second tool of the same name, keeps
 *   the input schema as JSON text, and removes the tool at an abort of the signal.
 * - `getTools()` gives a copy of each tool with its schema parsed again.
 * - `executeTool(tool, input)` sends the input through JSON, runs `execute()`, and gives its result
 *   as a JSON string. A rejection gives an `OperationError` with no message.
 *
 * A stub gives the check no dependency. The polyfills (S9) stay out, because the round cannot pin
 * them to a date of the draft.
 */
export const MODEL_CONTEXT_STUB = `(() => {
  const NAME = /^[A-Za-z0-9_.-]{1,128}$/;
  const tools = new Map();
  const modelContext = {
    async registerTool(tool, options = {}) {
      if (typeof tool.name !== 'string' || !NAME.test(tool.name) || !tool.description) {
        throw new DOMException('The tool has no valid name or description.', 'InvalidStateError');
      }
      if (tools.has(tool.name)) {
        throw new DOMException('A tool with this name exists.', 'InvalidStateError');
      }
      const signal = options.signal;
      if (signal && signal.aborted) {
        return undefined;
      }
      const entry = {
        tool,
        schema: JSON.stringify(tool.inputSchema ?? { type: 'object', properties: {} }),
      };
      tools.set(tool.name, entry);
      signal?.addEventListener('abort', () => {
        if (tools.get(tool.name) === entry) {
          tools.delete(tool.name);
        }
      });
      return undefined;
    },
    async getTools() {
      return [...tools.values()].map(({ tool, schema }) => ({
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: JSON.parse(schema),
        annotations: { ...(tool.annotations ?? {}) },
        window,
        origin: location.origin,
      }));
    },
    async executeTool(registered, input = {}) {
      const entry = tools.get(registered.name);
      if (!entry) {
        throw new DOMException('', 'OperationError');
      }
      const parsed = JSON.parse(JSON.stringify(input));
      let result;
      try {
        result = await entry.tool.execute(parsed, { signal: new AbortController().signal });
      } catch (error) {
        console.warn('A tool rejected.', error);
        throw new DOMException('', 'OperationError');
      }
      return JSON.stringify(result);
    },
  };
  Object.defineProperty(Document.prototype, 'modelContext', {
    configurable: true,
    get() {
      return modelContext;
    },
  });
})();`;
