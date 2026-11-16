import type { JsonObject, ModelContext, ToolOutput } from './model-context.ts';
import type { ToolRun } from './player-tools.ts';
import type { ToolSpec } from './specs.ts';

/**
 * Calls a tool for the browser: the wrapper of design 12.6 checks the rate and the input, shows
 * the chip, runs the tool, and gives a result also for a thrown error.
 */
export type ToolCall = (spec: ToolSpec, run: ToolRun, input: JsonObject) => Promise<ToolOutput>;

/**
 * Registers the tools of one group with one `AbortController` (design 12.6). A tool that the
 * browser refuses aborts the group, with one warning in the console, because a half group lets an
 * agent start a task that it cannot end.
 *
 * @param context The `document.modelContext` of the page.
 * @param specs The tools of the group.
 * @param runs The function of each tool by its name.
 * @param call The wrapper of each call.
 * @returns The controller whose abort removes the group, or `null` after a refusal.
 */
export async function registerGroup(
  context: ModelContext,
  specs: readonly ToolSpec[],
  runs: ReadonlyMap<string, ToolRun>,
  call: ToolCall,
): Promise<AbortController | null> {
  const controller = new AbortController();
  const registered = specs.map(async (spec) => {
    const run = runs.get(spec.name);
    if (!run) {
      throw new Error(`The tool ${spec.name} has no function.`);
    }
    await context.registerTool(
      {
        name: spec.name,
        title: spec.title,
        description: spec.description,
        inputSchema: spec.inputSchema,
        annotations: spec.annotations,
        execute: async (input) => call(spec, run, input),
      },
      { signal: controller.signal },
    );
  });
  const results = await Promise.allSettled(registered);
  const refused = results.find((result) => result.status === 'rejected');
  if (refused) {
    controller.abort();
    console.warn(
      'The browser refused an agent tool, so the page removed its group.',
      refused.reason,
    );
    return null;
  }
  return controller;
}
