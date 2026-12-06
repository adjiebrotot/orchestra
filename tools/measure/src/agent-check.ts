// Usage: pnpm agent-check [--url <page>] [--out <dir>] [--size-base <ref>]
//
// Runs the "done" steps of round 7 (design 12.9) against the page of `pnpm dev`, which must run
// with the dev sign-in and no secret, for example:
//   BETTER_AUTH_URL=http://localhost:5197 PAWCHESTRA_PORT=8797 PAWCHESTRA_DB_DIR=memory pnpm dev
// The check opens the page in headless Chromium, as tools/measure/src/smoke.ts does. Each step except the
// first adds MODEL_CONTEXT_STUB of tools/measure/src/agent-stub.ts as an init script, and calls the tools
// through it. --url gives the page (default http://localhost:5197/), --out the folder of the
// screenshots (default reports/<date>-agent/), and --size-base a commit for `pnpm size --base`,
// which builds both trees. The script prints one line for each check and exits with 1 after a
// failure.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';

import { FIRST_PLAY } from '@pawchestra/web/app/dev-hook.ts';
import { MODEL_CONTEXT_STUB } from './agent-stub.ts';
import { chromiumArgs } from './chromium-args.ts';
import { webRoot } from '@pawchestra/site/dev-server.ts';
import { optionValue } from '@pawchestra/site/ref-tree.ts';

/** The budgets of Chrome for a tool (design 12.2). */
const BUDGETS = { name: 30, description: 500, parameter: 150 } as const;

/** The largest growth of the first download, in bytes after gzip (design 12.6). */
const SIZE_GROWTH_BYTES = 1024;

/** The number of tools of the player group and of both groups (design 12.4). */
const TOOL_COUNTS = { player: 12, all: 16 } as const;

/** The root of the repository. */
const ROOT = join(import.meta.dirname, '..', '..', '..');

/** The result of one check. */
interface Check {
  readonly name: string;
  readonly pass: boolean;
  /** The values that the check saw. */
  readonly detail: string;
}

/** One tool of `getTools()`, with the parts that the check reads. */
interface ListedTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly properties?: Readonly<Record<string, { readonly description?: string }>>;
  };
}

/** A result of a tool, parsed from its JSON string. The check reads its fields by name. */
type CallResult = Readonly<Record<string, JsonValue>>;

/** A value of JSON. */
type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** The checks of the run, in order. */
const checks: Check[] = [];

/**
 * Records one check, and prints its line.
 *
 * @param name The name of the check.
 * @param pass True if the check passed.
 * @param detail The values that the check saw.
 */
function record(name: string, pass: boolean, detail: string): void {
  checks.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
}

/**
 * The helpers of the check in the page, an init script after the stub. They give each result as
 * JSON text, so the check reads no object of the page.
 */
const CHECK_HELPERS = `(() => {
  const find = async (name) => (await document.modelContext.getTools()).find((tool) => tool.name === name);
  window.agentCheck = {
    async tools() {
      const tools = document.modelContext ? await document.modelContext.getTools() : [];
      return JSON.stringify(tools.map(({ window: _window, ...tool }) => tool));
    },
    async call(name, input) {
      const tool = await find(name);
      return tool ? document.modelContext.executeTool(tool, JSON.parse(input)) : '{"missing":true}';
    },
    start(name, input) {
      window.agentCheck.waiting = window.agentCheck.call(name, input);
    },
    async pending() {
      return window.agentCheck.waiting;
    },
  };
})();`;

/**
 * The autoplay rule of a browser for the check of a play that waits for a gesture (design 12.5):
 * an audio context stays suspended until the first user activation of the page. The Chromium of
 * Playwright starts each audio context also with the flag `--autoplay-policy`, so the check adds
 * the rule with `navigator.userActivation`, as an init script.
 */
const AUTOPLAY_RULE = `(() => {
  const Native = window.AudioContext;
  const active = () => navigator.userActivation.hasBeenActive;
  window.AudioContext = class extends Native {
    constructor(...options) {
      super(...options);
      if (!active()) {
        super.suspend();
      }
    }
    resume() {
      return active() ? super.resume() : new Promise(() => {});
    }
  };
})();`;

/** Runs a script in a page, and gives its text result. */
type Runner = (expression: string) => Promise<string>;

/**
 * The runners of the pages whose calls must not count as a user gesture. Each `page.evaluate()` of
 * Playwright counts as one, and a gesture lets the page start its audio.
 */
const quietRunners = new WeakMap<Page, Runner>();

/**
 * Runs a script in a page as an agent does: with no user gesture for a page of
 * {@link quietRunners}.
 *
 * @param page The page.
 * @param expression The script, whose value is a promise of a text.
 * @returns The text.
 */
async function runText(page: Page, expression: string): Promise<string> {
  const quiet = quietRunners.get(page);
  return quiet ? quiet(expression) : page.evaluate<string>(expression);
}

/**
 * Makes the runner of a page with no user gesture: `Runtime.evaluate` of the DevTools protocol
 * with `userGesture: false`.
 *
 * @param context The context of the page.
 * @param page The page.
 */
async function makeQuiet(context: BrowserContext, page: Page): Promise<void> {
  const session = await context.newCDPSession(page);
  quietRunners.set(page, async (expression) => {
    const answer = await session.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: false,
    });
    return String(answer.result.value ?? '');
  });
}

/**
 * Tells if a value of JSON is an object or an array, whose fields the check can read.
 *
 * @param value The value.
 * @returns True for an object or an array.
 */
function hasFields(value: JsonValue | undefined): value is CallResult | readonly JsonValue[] {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- a result of a tool is an I/O boundary.
  return value !== null && typeof value === 'object';
}

/**
 * Reads a field of a result by its path.
 *
 * @param value The result.
 * @param path The keys and the indexes, such as `state.piece.title`.
 * @returns The value, or `undefined` for a missing field.
 */
function field(value: JsonValue | undefined, path: string): JsonValue | undefined {
  let current = value;
  for (const key of path.split('.')) {
    if (!hasFields(current)) {
      return undefined;
    }
    // SAFETY: hasFields() proved an object, and a value that is no array is a record of JSON.
    current = Array.isArray(current) ? current[Number(key)] : (current as CallResult)[key];
  }
  return current;
}

/**
 * Parses the JSON text of a result.
 *
 * @param text The text.
 * @returns The result.
 */
function parseResult(text: string | undefined): CallResult {
  // SAFETY: the stub gives the JSON text of the result of a tool, which is an object.
  return JSON.parse(text ?? '{}') as CallResult;
}

/**
 * Gives the tools that the page registered.
 *
 * @param page The page.
 * @returns The tools.
 */
async function listTools(page: Page): Promise<ListedTool[]> {
  const text = await runText(page, 'window.agentCheck ? window.agentCheck.tools() : "[]"');
  // SAFETY: `getTools()` gives the tools of the draft (design 12.2) as JSON.
  return JSON.parse(text) as ListedTool[];
}

/**
 * Waits until the page registered a number of tools.
 *
 * @param page The page.
 * @param count The number.
 * @param timeoutMs The longest wait.
 * @returns The tools at the end of the wait.
 */
async function waitForTools(page: Page, count: number, timeoutMs = 60_000): Promise<ListedTool[]> {
  const end = Date.now() + timeoutMs;
  let tools = await listTools(page);
  while (tools.length !== count && Date.now() < end) {
    await page.waitForTimeout(200);
    tools = await listTools(page);
  }
  return tools;
}

/**
 * Calls a tool through the stub, as an agent does.
 *
 * @param page The page.
 * @param name The name of the tool.
 * @param input The input.
 * @returns The result, or `{ missing: true }` when the page has no such tool.
 */
async function callTool(page: Page, name: string, input: CallResult = {}): Promise<CallResult> {
  const args = `${JSON.stringify(name)}, ${JSON.stringify(JSON.stringify(input))}`;
  return parseResult(await runText(page, `window.agentCheck.call(${args})`));
}

/**
 * Starts a call of a tool that waits for the user, such as a dialog. `pendingResult()` gives its
 * result.
 *
 * @param page The page.
 * @param name The name of the tool.
 * @param input The input.
 */
async function startTool(page: Page, name: string, input: CallResult): Promise<void> {
  const args = `${JSON.stringify(name)}, ${JSON.stringify(JSON.stringify(input))}`;
  await page.evaluate(`window.agentCheck.start(${args})`);
}

/**
 * Gives the result of the call of {@link startTool}.
 *
 * @param page The page.
 * @returns The result.
 */
async function pendingResult(page: Page): Promise<CallResult> {
  return parseResult(await page.evaluate<string>('window.agentCheck.pending()'));
}

/**
 * Polls the state of the player until a test passes.
 *
 * @param page The page.
 * @param test The test of the result of `get_state`.
 * @param timeoutMs The longest wait.
 * @returns The last result of `get_state`.
 */
async function waitForState(
  page: Page,
  test: (state: CallResult) => boolean,
  timeoutMs = 60_000,
): Promise<CallResult> {
  const end = Date.now() + timeoutMs;
  let state = await callTool(page, 'get_state');
  while (!test(state) && Date.now() < end) {
    await page.waitForTimeout(500);
    state = await callTool(page, 'get_state');
  }
  return state;
}

/**
 * Opens the page in a new context, with the stub or with no stub, and waits for its first piece.
 *
 * @param browser The browser.
 * @param url The page.
 * @param stub True to add the stub of `document.modelContext`.
 * @param blockAutoplay True to add the autoplay rule of a browser ({@link AUTOPLAY_RULE}).
 * @returns The context, the page, and the URL of each request of the page.
 */
async function openPage(
  browser: Browser,
  url: string,
  stub: boolean,
  blockAutoplay = false,
): Promise<{ context: BrowserContext; page: Page; requests: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  if (blockAutoplay) {
    await context.addInitScript(AUTOPLAY_RULE);
  }
  if (stub) {
    await context.addInitScript(MODEL_CONTEXT_STUB);
    await context.addInitScript(CHECK_HELPERS);
  }
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(request.url());
  });
  page.on('pageerror', (error) => {
    console.log(`  page error: ${error.message}`);
  });
  if (blockAutoplay) {
    await makeQuiet(context, page);
  }
  await page.goto(url);
  if (blockAutoplay) {
    // `waitForSelector()` counts as a user gesture, so the quiet page polls by itself.
    const end = Date.now() + 60_000;
    while (!(await runText(page, `document.querySelector('#stage[data-demo]') ? 'y' : ''`))) {
      if (Date.now() > end) {
        throw new Error('The page showed no piece in 60 s.');
      }
      await page.waitForTimeout(200);
    }
  } else {
    await page.waitForSelector('#stage[data-demo]', { timeout: 60_000 });
  }
  return { context, page, requests };
}

/**
 * Step 1 with no stub: the page asks for no file of the chunk `agent` (design 12.9).
 *
 * @param browser The browser.
 * @param url The page.
 */
async function checkNoWebmcp(browser: Browser, url: string): Promise<void> {
  const { context, page, requests } = await openPage(browser, url, false);
  await page.waitForTimeout(3000);
  const agentFiles = requests.filter((request) =>
    /\/src\/agent\/|\/assets\/(main|player-tools|score-text|library-tools)-/u.test(request),
  );
  const hasApi = await page.evaluate(() => 'modelContext' in document);
  record(
    '1. no WebMCP, no agent file',
    !hasApi && agentFiles.length === 0,
    `${agentFiles.length} agent files of ${requests.length} requests`,
  );
  await context.close();
}

/**
 * Step 1 for the size: builds the tree and the base, and compares the first downloads.
 *
 * @param base The base commit.
 */
function checkSize(base: string): void {
  let output: string;
  try {
    execFileSync('pnpm', ['-s', 'build'], { cwd: ROOT, stdio: 'ignore' });
    output = execFileSync('node', ['tools/measure/src/size.ts', '--base', base], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const first = (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '';
    record('1. first download grows by at most 1 kB', false, `the size tool failed: ${first}`);
    return;
  }
  const line = output.split('\n').find((text) => text.includes('difference')) ?? '';
  const change = Number(line.replace(/[^\d-]/gu, '').replace(/^-$/u, '0') || '0');
  record('1. first download grows by at most 1 kB', change <= SIZE_GROWTH_BYTES, line.trim());
}

/**
 * Checks the budgets of Chrome for each tool (design 12.2).
 *
 * @param tools The tools.
 * @returns The faults.
 */
function budgetFaults(tools: readonly ListedTool[]): string[] {
  const faults: string[] = [];
  for (const tool of tools) {
    if (tool.name.length > BUDGETS.name) {
      faults.push(`${tool.name}: name`);
    }
    if (tool.description.length > BUDGETS.description) {
      faults.push(`${tool.name}: description`);
    }
    for (const [key, property] of Object.entries(tool.inputSchema.properties ?? {})) {
      if ((property.description ?? '').length > BUDGETS.parameter || !property.description) {
        faults.push(`${tool.name}.${key}: description`);
      }
    }
  }
  return faults;
}

/**
 * Steps 1 to 4 with the stub (design 12.9): the player tools, the score text, the MIDI files, the
 * playback, the view, the seats, the chip, and "Stop the agent".
 *
 * @param browser The browser with the autoplay flag.
 * @param url The page.
 * @param out The folder of the screenshots.
 */
async function checkPlayer(browser: Browser, url: string, out: string): Promise<void> {
  const { context, page, requests } = await openPage(browser, url, true);
  const tools = await waitForTools(page, TOOL_COUNTS.player);
  const faults = budgetFaults(tools);
  record(
    '1. stub gives the 12 player tools',
    tools.length === TOOL_COUNTS.player,
    tools.map((tool) => tool.name).join(' '),
  );
  record(
    '1. each tool inside the budgets of Chrome',
    faults.length === 0,
    faults.join(', ') || 'no fault',
  );

  const guide = await callTool(page, 'get_score_guide', { topic: 'example' });
  const example = String(field(guide, 'text') ?? '');
  const played = await callTool(page, 'play_abc', { text: example });
  record(
    '2. play_abc plays the guide example',
    played['ok'] === true,
    String(field(played, 'state.transport.status')),
  );
  const state = await waitForState(page, (s) => field(s, 'state.piece.title') === 'Morning Walk');
  record(
    '2. get_state gives "Morning Walk"',
    field(state, 'state.piece.title') === 'Morning Walk',
    `${String(field(state, 'state.piece.title'))}, score ${String(field(state, 'state.piece.score'))}`,
  );
  const seats = await callTool(page, 'list_seats');
  const seatList = field(seats, 'seats');
  const seatCount = Array.isArray(seatList) ? seatList.length : 0;
  record(
    '2. list_seats gives the seats of three voices',
    seatCount === 3,
    JSON.stringify(seatList),
  );
  const lines = example.split('\n');
  const shortLine = lines.findIndex((line) => line.includes('a4 g2'));
  lines[shortLine] = (lines[shortLine] ?? '').replace('a4 g2', 'a4');
  const short = await callTool(page, 'play_abc', { text: lines.join('\n') });
  const problems = field(short, 'error.problems');
  const lineOfBar = Array.isArray(problems)
    ? problems.map((problem) => field(problem, 'line'))
    : [];
  const after = await callTool(page, 'get_state');
  record(
    '2. a short bar gives the code score with its line',
    field(short, 'error.code') === 'score' && lineOfBar.includes(shortLine + 1),
    `code ${String(field(short, 'error.code'))}, lines ${lineOfBar.join(' ')}, expected ${shortLine + 1}`,
  );
  record(
    '2. the stage keeps the piece',
    field(after, 'state.piece.title') === 'Morning Walk',
    String(field(after, 'state.piece.title')),
  );

  const demoFile = readFileSync(join(webRoot(ROOT), 'public', 'demos', 'mozart-k525.mid'));
  const base64 = await callTool(page, 'play_midi', {
    base64: demoFile.toString('base64'),
    fileName: 'k525.mid',
  });
  record(
    '3. play_midi plays base64',
    base64['ok'] === true,
    `${String(field(base64, 'state.piece.title'))}, ${String(field(base64, 'state.piece.source'))}`,
  );
  const fromUrl = await callTool(page, 'play_midi', { url: '/demos/bach-bwv1048.mid' });
  record(
    '3. play_midi plays a URL of the dev server',
    fromUrl['ok'] === true,
    String(field(fromUrl, 'state.piece.title') ?? JSON.stringify(fromUrl)),
  );
  const before = requests.length;
  const refused = await callTool(page, 'play_midi', { url: 'http://example.com/song.mid' });
  const asked = requests.slice(before).filter((request) => request.includes('example.com'));
  record(
    '3. an http: URL of another host gives fetch with no request',
    field(refused, 'error.code') === 'fetch' && asked.length === 0,
    `${String(field(refused, 'error.code'))}, ${asked.length} requests`,
  );

  await waitForState(page, (s) => field(s, 'state.transport.status') !== 'loading');
  const start = await page.evaluate(() => window.pawchestra?.songTime ?? 0);
  const playing = await callTool(page, 'set_playback', { playing: true });
  await page.waitForTimeout(4000);
  const later = await page.evaluate(() => window.pawchestra?.songTime ?? 0);
  record(
    '4. set_playback plays, and the song time grows',
    playing['ok'] === true && later > start + 1,
    `${start.toFixed(2)} s to ${later.toFixed(2)} s`,
  );
  const seek = await callTool(page, 'set_playback', { positionSec: 20, speed: 1.25, volume: 60 });
  const position = Number(field(seek, 'state.transport.positionSec'));
  record(
    '4. a seek and the speed show in get_state',
    Math.abs(position - 20) < 1 &&
      field(seek, 'state.transport.speed') === 1.25 &&
      field(seek, 'state.transport.volume') === 60,
    `position ${position}, speed ${String(field(seek, 'state.transport.speed'))}, volume ${String(field(seek, 'state.transport.volume'))}`,
  );
  const view = await callTool(page, 'set_view', { camera: 'cinematic', strip: 'note-lights' });
  const hookMode = await page.evaluate(() => window.pawchestra?.cameraMode);
  record(
    '4. set_view shows in get_state and in the dev hook',
    field(view, 'state.view.camera') === 'cinematic' &&
      field(view, 'state.view.strip') === 'note-lights' &&
      hookMode === 'cinematic',
    `${String(field(view, 'state.view.camera'))}, ${String(field(view, 'state.view.strip'))}, hook ${String(hookMode)}`,
  );
  const flags = await callTool(page, 'set_seats', { mute: [0], solo: [] });
  const listed = await callTool(page, 'list_seats');
  record(
    '4. set_seats shows in list_seats',
    JSON.stringify(field(flags, 'muted')) === '[0]' &&
      field(listed, 'seats.0.muted') === true &&
      field(listed, 'seats.0.audible') === false,
    `muted ${JSON.stringify(field(flags, 'muted'))}, seat 0 audible ${String(field(listed, 'seats.0.audible'))}`,
  );
  const text = await callTool(page, 'get_score_text', { fromBar: 1, toBar: 8 });
  record(
    '4. get_score_text gives a page of the score',
    field(text, 'text') !== undefined,
    `origin ${String(field(text, 'origin'))}, bars ${JSON.stringify(field(text, 'bars'))}, next ${String(field(text, 'nextBar'))}`,
  );

  const download = page.waitForEvent('download', { timeout: 10_000 });
  const saved = await callTool(page, 'download_midi');
  const fileName = (await download).suggestedFilename();
  record(
    '4. download_midi saves the MIDI file',
    saved['ok'] === true && fileName.endsWith('.mid'),
    fileName,
  );

  await callTool(page, 'set_view', { camera: 'free' });
  const chip = await page.locator('.agent-chip').textContent();
  await page.screenshot({ path: join(out, '1-chip.png') });
  record(
    '4. the chip shows the text of the act',
    (chip ?? '').includes('An agent controls the player.'),
    chip ?? '',
  );
  await page.locator('.agent-stop').click();
  const stopped = await listTools(page);
  const stopText = await page.locator('.agent-chip').textContent();
  await page.screenshot({ path: join(out, '2-stopped.png') });
  record(
    '4. "Stop the agent" removes each tool',
    stopped.length === 0,
    `${stopped.length} tools, chip "${stopText ?? ''}"`,
  );
  await context.close();
}

/**
 * Step 5 (design 12.9): with autoplay blocked, `play_demo` gives `needs-user-gesture`, and one
 * click on the play button plays.
 *
 * @param url The page.
 * @param out The folder of the screenshots.
 */
async function checkGesture(url: string, out: string): Promise<void> {
  const args = chromiumArgs(process.platform).filter((arg) => !arg.startsWith('--autoplay-policy'));
  const browser = await chromium.launch({ args });
  try {
    const { page } = await openPage(browser, url, true, true);
    await waitForTools(page, TOOL_COUNTS.player);
    const result = await callTool(page, 'play_demo', { id: 'boulanger-matin' });
    const status = field(result, 'state.transport.status');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(out, '3-needs-gesture.png') });
    record(
      '5. play_demo gives needs-user-gesture',
      status === 'needs-user-gesture' && result['hint'] !== undefined,
      `${String(status)}, hint "${String(result['hint'] ?? '')}"`,
    );
    await page.locator(FIRST_PLAY).click();
    const state = await waitForState(page, (s) => field(s, 'state.transport.status') === 'playing');
    record(
      '5. one click on the play button plays',
      field(state, 'state.transport.status') === 'playing',
      String(field(state, 'state.transport.status')),
    );
  } finally {
    await browser.close();
  }
}

/**
 * Step 6 (design 12.9): the library tools after the dev sign-in, a save of a score, the dialog of
 * a change to public, the public link in a page with no session, and the sign-out.
 *
 * @param browser The browser with the autoplay flag.
 * @param url The page.
 * @param out The folder of the screenshots.
 */
async function checkLibrary(browser: Browser, url: string, out: string): Promise<void> {
  const { context, page } = await openPage(browser, url, true);
  await waitForTools(page, TOOL_COUNTS.player);
  const signedOut = await callTool(page, 'get_state');
  const before = await listTools(page);
  record(
    '6. signed out, no library tool',
    before.length === TOOL_COUNTS.player && field(signedOut, 'state.library') === 'signed-out',
    `${before.length} tools, library ${String(field(signedOut, 'state.library'))}`,
  );

  await page.goto(new URL('/#library', url).href);
  await page.waitForSelector('#stage[data-demo]', { timeout: 60_000 });
  await waitForTools(page, TOOL_COUNTS.player);
  await callTool(page, 'get_state');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Dev sign-in: Fox' }).click();
  const signedIn = await waitForTools(page, TOOL_COUNTS.all, 20_000);
  record(
    '6. after "Dev sign-in: Fox", the library tools show',
    signedIn.length === TOOL_COUNTS.all,
    signedIn
      .map((tool) => tool.name)
      .slice(TOOL_COUNTS.player)
      .join(' '),
  );

  const guide = await callTool(page, 'get_score_guide', { topic: 'example' });
  await callTool(page, 'play_abc', { text: String(field(guide, 'text') ?? ''), play: false });
  const saved = await callTool(page, 'save_piece', {});
  const id = String(field(saved, 'piece.id') ?? '');
  const listed = await callTool(page, 'list_my_pieces');
  const pieces = field(listed, 'pieces');
  const row = Array.isArray(pieces) ? pieces.find((piece) => field(piece, 'id') === id) : undefined;
  record(
    '6. save_piece makes a piece of the kind score',
    saved['ok'] === true && field(row, 'kind') === 'score',
    `${id}, kind ${String(field(row, 'kind'))}`,
  );

  await callTool(page, 'play_demo', { id: 'mozart-k191', play: false });
  const opened = await callTool(page, 'open_piece', { piece: id, play: false });
  record(
    '6. open_piece shows the piece of the library',
    field(opened, 'state.piece.source') === 'library' &&
      field(opened, 'state.piece.score') === 'text',
    `${String(field(opened, 'state.piece.source'))}, score ${String(field(opened, 'state.piece.score'))}`,
  );

  await startTool(page, 'set_piece_visibility', { id, visibility: 'public' });
  const dialog = page.locator('dialog.agent-share[open]');
  await dialog.waitFor({ timeout: 10_000 });
  // The dialog fades in.
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, '4-share-dialog.png') });
  record(
    '6. set_piece_visibility public opens the dialog',
    await dialog.isVisible(),
    (await dialog.locator('p').first().textContent()) ?? '',
  );
  await dialog.locator('input[type="checkbox"]').check();
  await dialog.getByRole('button', { name: 'Make public' }).click();
  const visibility = await pendingResult(page);
  const link = String(field(visibility, 'piece.link') ?? '');
  record(
    '6. after "Make public", the piece is public',
    field(visibility, 'piece.visibility') === 'public',
    link,
  );

  const guest = await openPage(browser, link, false);
  await guest.page.locator(FIRST_PLAY).click();
  await guest.page.waitForTimeout(6000);
  const guestTime = await guest.page.evaluate(() => window.pawchestra?.songTime ?? 0);
  const guestTitle = await guest.page.title();
  await guest.page.screenshot({ path: join(out, '5-public-link.png') });
  record(
    '6. the link plays in a page with no session',
    guestTime > 0.5 && guestTitle.includes('Morning Walk'),
    `${guestTitle}, song time ${guestTime.toFixed(2)} s`,
  );
  await guest.context.close();

  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  const after = await waitForTools(page, TOOL_COUNTS.player, 20_000);
  record(
    '6. after "Sign out", the library tools go',
    after.length === TOOL_COUNTS.player,
    `${after.length} tools`,
  );
  await context.close();
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const url = optionValue(args, '--url') ?? 'http://localhost:5197/';
  const date = new Date().toISOString().slice(0, 10);
  const out = optionValue(args, '--out') ?? join(ROOT, 'reports', `${date}-agent`);
  const sizeBase = optionValue(args, '--size-base');
  mkdirSync(out, { recursive: true });

  const browser = await chromium.launch({ args: chromiumArgs(process.platform) });
  try {
    await checkNoWebmcp(browser, url);
    if (sizeBase) {
      checkSize(sizeBase);
    } else {
      console.log('SKIP  1. first download: give --size-base <ref> to build and compare.');
    }
    await checkPlayer(browser, url, out);
    await checkGesture(url, out);
    await checkLibrary(browser, url, out);
  } finally {
    await browser.close();
  }

  const failed = checks.filter((check) => !check.pass);
  console.log(
    `${checks.length - failed.length} of ${checks.length} checks passed. Screenshots: ${out}`,
  );
  process.exitCode = failed.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  await main();
}
