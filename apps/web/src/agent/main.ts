import { ACCOUNTS } from '../app/accounts.ts';
import type { AgentControls } from '../app/agent-controls.ts';
import { SESSION_EVENT } from '@pawchestra/core/contract/api.ts';
import type { Me, SessionChange } from '@pawchestra/core/contract/api.ts';
import { AgentContext } from './context.ts';
import type { AgentLoaders } from './context.ts';
import { AGENT_TEXTS, AgentIndicator } from './indicator.ts';
import { checkInput } from './input.ts';
import { NO_CALLS, allowCall } from './limits.ts';
import type { CallWindow } from './limits.ts';
import type { ModelContext, ToolOutput } from './model-context.ts';
import { playerTools } from './player-tools.ts';
import type { ToolRun } from './player-tools.ts';
import { registerGroup } from './register.ts';
import type { ToolCall } from './register.ts';
import { failure } from './result.ts';
import { toolSpecs } from './specs.ts';
import type { ToolGroup, ToolSpec } from './specs.ts';

const ME_PATH = '/api/me';

/** The agent tools of one page (design 12.6). */
class AgentTools {
  readonly #modelContext: ModelContext;
  readonly #context: AgentContext;
  readonly #specs: readonly ToolSpec[];
  readonly #groups = new Map<ToolGroup, AbortController>();
  #calls: CallWindow = NO_CALLS;
  #stopped = false;
  #session: Promise<void> | null = null;
  /** A session check that finishes after a session event of the library panel is stale. */
  #sessionEvents = 0;

  constructor(modelContext: ModelContext, controls: AgentControls, loaders: AgentLoaders) {
    this.#modelContext = modelContext;
    const indicator = new AgentIndicator(controls.tools, controls.firstScreen, () => {
      this.#stop();
    });
    this.#context = new AgentContext(controls, indicator, loaders, ACCOUNTS);
    const { demoIds, speeds, maxFileBytes } = controls.tools;
    this.#specs = toolSpecs({ demoIds, speeds, maxFileBytes });
  }

  start(): void {
    this.#register('player', playerTools(this.#context)).catch(reportError);
    if (ACCOUNTS) {
      document.addEventListener(SESSION_EVENT, (event) => {
        // SAFETY: the library panel dispatches this event with a `SessionChange` (design 12.6).
        const { signedIn } = (event as CustomEvent<SessionChange>).detail;
        this.#sessionEvents++;
        this.#setSignedIn(signedIn);
      });
    }
  }

  async #register(group: ToolGroup, runs: ReadonlyMap<string, ToolRun>): Promise<void> {
    if (this.#stopped || this.#groups.has(group)) {
      return;
    }
    const specs = this.#specs.filter((spec) => spec.group === group);
    const controller = await registerGroup(this.#modelContext, specs, runs, this.#call);
    if (!controller) {
      return;
    }
    if (this.#stopped || this.#groups.has(group)) {
      controller.abort();
      return;
    }
    this.#groups.set(group, controller);
  }

  #unregister(group: ToolGroup): void {
    this.#groups.get(group)?.abort();
    this.#groups.delete(group);
  }

  #stop(): void {
    this.#stopped = true;
    this.#unregister('player');
    this.#unregister('library');
    this.#context.indicator.remove();
  }

  /** A thrown error gives a result, because a rejection hides its message (design 12.2, 12.6). */
  readonly #call: ToolCall = async (spec, run, input) => {
    try {
      const counted = allowCall(this.#calls, performance.now(), spec.kind);
      this.#calls = counted.window;
      if (counted.retryAfterSec !== null) {
        const message = `Too many calls. Wait ${counted.retryAfterSec} seconds.`;
        return {
          ok: false,
          error: { code: 'rate', message, retryAfterSec: counted.retryAfterSec },
        };
      }
      const checked = checkInput(spec.inputSchema, input);
      if (!checked.ok) {
        return failure('invalid', checked.message);
      }
      this.#context.indicator.show(spec.act === 'read' ? AGENT_TEXTS.read : AGENT_TEXTS.control);
      this.#session ??= this.#checkSession();
      await this.#session;
      const result: ToolOutput = await run(checked.values);
      return result;
    } catch (error) {
      console.error(error);
      return failure('server', 'The page failed during the call. Try again.');
    }
  };

  /** Runs at the first call so a visitor with no agent makes no request (design 12.6). */
  async #checkSession(): Promise<void> {
    if (!ACCOUNTS || this.#sessionEvents > 0) {
      return;
    }
    const me = await fetch(ME_PATH, { credentials: 'same-origin' })
      .then(async (answer) => {
        if (!answer.ok) {
          return null;
        }
        // SAFETY: the route `/api/me` answers with the body of `Me` (design 10.6).
        return (await answer.json()) as Me;
      })
      .catch(() => null);
    if (!me || this.#sessionEvents > 0) {
      return;
    }
    this.#setSignedIn(Boolean(me.user));
  }

  #setSignedIn(signedIn: boolean): void {
    this.#context.library = signedIn ? 'signed-in' : 'signed-out';
    if (!signedIn) {
      this.#unregister('library');
      return;
    }
    if (this.#groups.has('library')) {
      return;
    }
    this.#context.loaders
      .libraryTools()
      .then(async ({ libraryTools }) => {
        const runs = libraryTools(this.#context, () => {
          this.#setSignedIn(false);
        });
        await this.#register('library', runs);
      })
      .catch(reportError);
  }
}

/** Starts the agent tools of WebMCP in a browser with `document.modelContext` (design 12.6). */
export function startAgentTools(controls: AgentControls, loaders: AgentLoaders): void {
  const modelContext = document.modelContext;
  if (modelContext) {
    new AgentTools(modelContext, controls, loaders).start();
  }
}
