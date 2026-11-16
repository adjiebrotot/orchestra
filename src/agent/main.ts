import type { AgentControls } from '../app/agent-controls.ts';
import type { Me } from '../library/api.ts';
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

/** True in a build with the server of the accounts (`vite.config.ts`, design 10.1). */
declare const PAWCHESTRA_ACCOUNTS: boolean;

/** The paths of the session routes whose request can change the user of the session (10.7). */
const SESSION_PATHS: ReadonlySet<string> = new Set(['/api/dev/sign-in', '/api/auth/sign-out']);

/** The path of the user of the session (design 10.6). */
const ME_PATH = '/api/me';

/**
 * The agent tools of one page (design 12.6): the groups, the calls, and the session that the
 * library group follows.
 */
class AgentTools {
  readonly #modelContext: ModelContext;
  readonly #context: AgentContext;
  readonly #specs: readonly ToolSpec[];
  readonly #groups = new Map<ToolGroup, AbortController>();
  #calls: CallWindow = NO_CALLS;
  #stopped = false;
  /** The first check of the session, at the first call (design 12.6), or `null` before it. */
  #session: Promise<void> | null = null;
  /** The requests of `/api/me` of this module whose entries the watch of the session skips. */
  #ownChecks = 0;
  #recheck: ReturnType<typeof setTimeout> | undefined;

  /**
   * Creates the tools and the hidden chip.
   *
   * @param modelContext The `document.modelContext` of the page.
   * @param controls The facade of the app.
   * @param loaders The loads of the lazy parts.
   */
  constructor(modelContext: ModelContext, controls: AgentControls, loaders: AgentLoaders) {
    this.#modelContext = modelContext;
    const indicator = new AgentIndicator(controls.tools, controls.firstScreen, () => {
      this.#stop();
    });
    this.#context = new AgentContext(controls, indicator, loaders, PAWCHESTRA_ACCOUNTS);
    const { demoIds, speeds, maxFileBytes } = controls.tools;
    this.#specs = toolSpecs({ demoIds, speeds, maxFileBytes });
  }

  /** Registers the player group (design 12.6). */
  start(): void {
    this.#register('player', playerTools(this.#context)).catch(reportError);
  }

  /**
   * Registers the tools of a group.
   *
   * @param group The group.
   * @param runs The function of each tool.
   */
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

  /**
   * Removes the tools of a group.
   *
   * @param group The group.
   */
  #unregister(group: ToolGroup): void {
    this.#groups.get(group)?.abort();
    this.#groups.delete(group);
  }

  /** Removes each tool until the next load of the page: "Stop the agent" (design 12.5). */
  #stop(): void {
    this.#stopped = true;
    this.#unregister('player');
    this.#unregister('library');
    this.#context.indicator.remove();
  }

  /**
   * Calls a tool (design 12.6): it checks the rate and the input, shows the chip, and runs the
   * tool. A thrown error also gives a result, because a rejection hides its message (12.2).
   */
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
      this.#session ??= this.#followSession();
      await this.#session;
      const result: ToolOutput = await run(checked.values);
      return result;
    } catch (error) {
      console.error(error);
      return failure('server', 'The page failed during the call. Try again.');
    }
  };

  /**
   * Starts to follow the user of the session (design 12.6): one request of `/api/me` at the first
   * call, then one after each request of the page that can change the session. A visitor with no
   * agent makes no request.
   */
  async #followSession(): Promise<void> {
    if (!PAWCHESTRA_ACCOUNTS) {
      return;
    }
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const path = new URL(entry.name, location.href).pathname;
        if (path === ME_PATH && this.#ownChecks > 0) {
          this.#ownChecks--;
        } else if (path === ME_PATH || SESSION_PATHS.has(path)) {
          clearTimeout(this.#recheck);
          this.#recheck = setTimeout(() => {
            this.#checkSession().catch(reportError);
          }, 100);
        }
      }
    });
    observer.observe({ type: 'resource' });
    await this.#checkSession();
  }

  /** Reads the user of the session, and registers or removes the library group. */
  async #checkSession(): Promise<void> {
    this.#ownChecks++;
    const me = await fetch(ME_PATH, { credentials: 'same-origin' })
      .then(async (answer) => {
        if (!answer.ok) {
          return null;
        }
        // SAFETY: the route `/api/me` answers with the body of `Me` (design 10.6).
        return (await answer.json()) as Me;
      })
      .catch(() => null);
    if (!me) {
      return;
    }
    this.#setSignedIn(me.user !== null);
  }

  /**
   * Registers the library group at a sign-in, and removes it at a sign-out.
   *
   * @param signedIn True while a user is signed in.
   */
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

/**
 * Starts the agent tools of WebMCP (design 12.6): the chip, and the player group. The library
 * group follows the session from the first call. The page calls it only in a browser with
 * `document.modelContext`.
 *
 * @param controls The facade of the app.
 * @param loaders The loads of the lazy parts.
 */
export function startAgentTools(controls: AgentControls, loaders: AgentLoaders): void {
  const modelContext = document.modelContext;
  if (modelContext) {
    new AgentTools(modelContext, controls, loaders).start();
  }
}
