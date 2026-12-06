# 12. Agent tools

This section adds tools that an AI agent calls in the browser of the user. The page registers
them with WebMCP. An agent then plays ABC notation text or a MIDI file on the stage, and controls
the player and the library.

Round 7 (12.9) built it. Where the code of sections 10 and 11 differs from a name of this
section, the code wins.

## 12.1 Scope

An **agent** is an AI model that acts for the user in the browser of the user. It is the
assistant of the browser, an extension, or a developer tool. A **tool** is a function of the page
that an agent calls in place of clicks on the UI.

An agent does these tasks for the user:

1. It writes music as a score text (11.2), or gives a MIDI file, and the orchestra plays it.
2. It selects a demo, and controls the playback, the view, and the mute and the solo of a seat.
3. It reads the state and the score text, to tell what plays or to change the music.
4. It saves the music into the library, makes it public, and gives the link or the MIDI file.

These rules limit the scope:

- **No WebMCP, no change.** A browser with no `document.modelContext` tests one property and
  loads no code of this section (12.6).
- **One path.** Each tool calls the function that a control of the UI calls. Thus the sound and
  the visuals come from one `Score`, and the UI shows each change of an agent.
- **The rights of the user.** A tool does only what the user can do in the UI. The server gets
  no new route. Only the start page has tools.

## 12.2 WebMCP

WebMCP is a browser API that gives the tools of a page to an agent. It is a Draft Community
Group Report of the W3C Web Machine Learning Community Group of 13 November 2026, and no W3C
standard (S1). These facts were read on 16 November 2026.

| Topic | Fact | Source |
|---|---|---|
| Entry | `document.modelContext`, in a secure context. The guides no longer use `navigator.modelContext`, the entry of the Intent to Experiment. | S1, S3, S6 |
| Tool | `registerTool(tool, { signal })` registers a tool and gives a promise, and an abort of `signal` removes it. A tool has `name`, `title`, `description`, `inputSchema`, `execute()`, and `annotations`. A name has 1 to 128 ASCII letters, digits, `_`, `-`, and `.`. A second tool of the same name rejects the promise. The annotations `readOnlyHint`, `untrustedContentHint`, and `consequentialHint` are advice for the agent. | S1, S5 |
| Caller | `getTools()` gives the registered tools, and `executeTool(tool, input)` runs one and gives its result as a JSON string. | S1 |
| Result | The browser sends the value of `execute()` as JSON. A rejection gives only an `OperationError` with no message. The browser does not check the input against the schema. | S1 |
| Not defined | The draft has no API by which a tool asks the user: `requestUserInteraction()` of an older Chrome guide is not in it. It has no form tools (only Chrome has the attribute `toolname`), and no manifest, `<meta>`, or link for discovery. | S1, S2, S3, S5 |
| Browsers | Chrome: an origin trial from M149 to M156, M157 as the planned release, and the flag `chrome://flags/#enable-webmcp-testing`. Edge: an origin trial from Edge 150. Firefox and Safari: no implementation. | S3, S6, S7 |
| Callers | The panel "WebMCP" of Chrome DevTools, `chrome-devtools-mcp` with `--categoryExperimentalWebmcp`, and on the status page Brave and the ChatGPT desktop app. | S7, S8 |
| Budgets | Chrome asks for at most 30 characters in a name, 500 in a description, 150 in a parameter description, and 1,500 in a result. | S5 |

- S1: the draft, `https://webmachinelearning.github.io/webmcp/`
- S2: the explainer, `https://github.com/webmachinelearning/webmcp`
- S3: the Chrome guides, `https://developer.chrome.com/docs/ai/webmcp`, with `/imperative-api`
  and `/declarative-api`. S4 is `/best-practices`, and S5 is `/secure-tools`.
- S6: the Intent to Experiment,
  `https://groups.google.com/a/chromium.org/g/blink-dev/c/gmYffo5WOE8`
- S7: `https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md`
- S8: `https://developer.chrome.com/docs/devtools/application/webmcp`
- S9: the polyfills `@w3c/webmcp-polyfill` (Apache-2.0,
  `https://github.com/w3c-oss/webmcp-polyfill`) and `@mcp-b/webmcp-polyfill` (MIT,
  `https://github.com/WebMCP-org/npm-packages`)

The facts give these decisions:

- **One entry.** The page uses `document.modelContext` only, because one shape keeps the module
  small.
- **Errors are results.** `execute()` never rejects, because a rejection hides its message.
- **The page checks each input and asks the user itself** (12.5), because the browser does
  neither.
- **Same origin.** No tool sets `exposedTo`, so only the origin of the page sees the tools (S1).

## 12.3 Results and state

```typescript
/** The result of each tool. `hint` is one sentence when the agent must act (12.5). */
type ToolResult<T> = ({ ok: true; hint?: string } & T) | { ok: false; error: ToolError };

interface ToolError {
  code: ToolErrorCode;
  /** One full sentence for the agent, with the next step. */
  message: string;
  problems?: Problem[];
  fileError?: FileError;
  retryAfterSec?: number;
}

/** The state of the player. It holds no data of the account. */
interface AgentState {
  piece: {
    source: 'demo' | 'device' | 'library';
    /** The id of the demo or of the piece of the library, or `null`. */
    id: string | null;
    title: string;
    composer: string;
    durationSec: number;
    /** `text` for a score text of an agent or of a `score` revision, else `from-midi`. */
    score: 'text' | 'from-midi';
    /** The link that opens the piece (2.2, 10.3), or `null` for a piece of the device. */
    link: string | null;
  } | null;
  transport: {
    status: 'loading' | 'needs-user-gesture' | 'paused' | 'playing' | 'ended';
    positionSec: number;
    speed: Speed;
    /** The position of the volume slider, from 0 to 100. */
    volume: number;
    muted: boolean;
  };
  view: { camera: CameraMode; strip: 'none' | 'note-lights' | 'sheet' };
  /** `off` in a build with no accounts (10.1). */
  library: 'off' | 'signed-out' | 'signed-in';
}
```

| `code` | Case |
|---|---|
| `invalid` | The input does not match its schema. `message` names the field. |
| `score` | The score text has problems. `problems` lists the first `AGENT_LIMITS.problems` (11.4). |
| `file` | The file rules of 3.3 refuse the bytes. `fileError` gives the reason. |
| `fetch` | The URL breaks a rule of 12.5, or the file did not load. |
| `no-piece`, `not-ready` | No piece shows on the stage, or its samples still load, so a seek cannot act (2.8). |
| `no-score` | The file is above `SCORE_LIMITS`, so it has no score text (11.3). |
| `busy` | The score editor holds a changed draft (11.7), or a later selection replaced this one. |
| `declined` | The user said no in a dialog, or gave no answer in `AGENT_LIMITS.confirmSeconds`. |
| `rate` | A rate limit of 12.5. `retryAfterSec` gives the wait. |
| `signed-out`, `not-found`, `limit`, `too-large`, `server` | The codes of 10.6. |

A tool that changes the piece, the playback, or the view gives the new `AgentState`, so the
agent needs no second call. A result has at most `AGENT_LIMITS.outputChars` characters. A longer
list or text comes in pages, and the result names the next page.

## 12.4 Tools

`toolSpecs()` of `agent/specs.ts` gives each tool: its name, its title, the description that the
agent reads, the input schema, the hints, its group, and its kind for the limits. The demo ids,
the speeds, and `MAX_FILE_BYTES` come as arguments, so that the chunk `agent` imports no module
of the first download (7.2). The **player** group is always
registered. The **library** group, the last four tools, is registered only while a user is signed
in (12.6).

Each tool can give `invalid` and `rate`. A tool that needs a piece can give `no-piece`. A tool
that replaces the piece can give `busy`, and a library tool can give the codes of 10.6.

| Tool | Description | Result | Own errors |
|---|---|---|---|
| `get_state` | Gets the state of the Pawchestra player: the piece with its link, the playback, the view, and the library status. | `state` | |
| `list_demos` | Lists the demo pieces with their ids, titles, composers, and lengths. | `demos`, `nextOffset` | |
| `play_demo` | Shows a demo piece, and the animal orchestra plays it. | `state` | `fetch` |
| `play_abc` | Plays music that you write as ABC notation text. Read get_score_guide first. A text with faults gives the faults with line and column, so correct it and call again. | `state` | `score` |
| `play_midi` | Plays a Standard MIDI File of format 0 or 1, from base64 text or from an https URL whose host permits CORS. Give one of base64 and url. | `state` | `file`, `fetch` |
| `set_playback` | Changes the playback: play or pause, the position in seconds, the speed (0.5 to 1.5), the volume (0 to 100), and the mute. Give only the values that change. | `state` | `not-ready` |
| `set_view` | Changes the view: the free or the cinematic camera, and the strip above the bar (note lights, sheet music, or none). | `state` | |
| `list_seats` | Lists the seats: the index, the instrument, the animals, and the mute and solo flags. | `seats`, `nextOffset` | |
| `set_seats` | Mutes seats or plays seats alone (solo). Each list replaces its flag for all seats: solo [2] plays only seat 2, and solo [] plays all. | `muted`, `soloed`, `audible` | |
| `get_score_text` | Gets the score of the piece as ABC notation text, for a range of bars. To change the music, send the changed full text to play_abc. | `origin`, `text`, `bars`, `nextBar` | `no-score` |
| `get_score_guide` | Gets the rules of the score text for play_abc: the header, the body, the instruments, and an example. Read all four before you write a score. | `topic`, `text` | |
| `download_midi` | Saves the piece as a MIDI file in the downloads of the user. | `fileName` | |
| `list_my_pieces` | Lists the music in the library of the user, with ids, titles, visibility, lengths, and links. | `pieces`, `nextOffset` | |
| `open_piece` | Shows a piece of the library and plays it. Give its id or its link. | `state` | |
| `save_piece` | Saves the piece into the library of the user as private music, and gives its id and its link. | `piece` | `declined`, `file` |
| `set_piece_visibility` | Makes a piece of the library private or public. For public, the user must confirm in a dialog of the page. | `piece` | `declined` |

```typescript
/** The input of each tool. `get_state` and `download_midi` take no input. */
interface ToolInputs {
  list_demos: { offset?: number };
  play_demo: { id: DemoId; play?: boolean };
  play_abc: { text: string; play?: boolean };
  play_midi: { base64?: string; url?: string; fileName?: string; play?: boolean };
  set_playback: {
    playing?: boolean;
    positionSec?: number;
    speed?: Speed;
    volume?: number;
    muted?: boolean;
  };
  set_view: { camera?: CameraMode; strip?: 'none' | 'note-lights' | 'sheet' };
  list_seats: { offset?: number };
  set_seats: { mute?: number[]; solo?: number[] };
  get_score_text: { fromBar?: number; toBar?: number };
  get_score_guide: { topic: 'header' | 'body' | 'instruments' | 'example' };
  list_my_pieces: { offset?: number };
  open_piece: { piece: string; play?: boolean };
  save_piece: { title?: string; composer?: string };
  set_piece_visibility: { id: string; visibility: Visibility };
}
```

`inputSchema` of a tool is the JSON Schema of its type, with `type: 'object'` and
`additionalProperties: false`. A member with no `?` is in `required`, a union of texts is an
`enum`, and each property has a `description`.

- **Limits.** `text` has at most `LIMITS.scoreChars` characters, `url` at most
  `AGENT_LIMITS.urlChars`, and a title, a composer, and a file name at most `LIMITS.titleChars`.
  `volume` goes from 0 to 100, and `speed` is one of `SPEEDS`. An offset, an index, and a bar are
  integers. `play` has the default true.
- **Check.** The schemas have no `oneOf`, because the function format of some models refuses
  it. `checkInput()` of `agent/input.ts` checks each input against its schema, and gives the
  values in one map for each type. The tools check the rules below.
- **Hints.** The `get_` tools and the `list_` tools have `readOnlyHint`, and
  `set_piece_visibility` has `consequentialHint`. A result with a title, a file name, or a score
  text has `untrustedContentHint`. A file or a public piece of a different person can give that
  text.

**Rules of the tools**

- **`play_abc`.** The tool loads the score code (`agent/score-text.ts`), which shares abcjs
  and `notation/` with the chunk `sheet` (10.10). `checkText()` runs the checks of
  `checkScore()` (11.4) up to the MIDI bytes on the text as it is, so each problem names a line
  of the text of the agent. A text whose only problems are of the layout runs again after
  `normalizeScore()`. Problems give the code `score`, and the stage keeps its piece. The file
  rules of the last step run in `openBytes()`, and a refusal gives `score` with a problem of the
  code `file`. The title comes from `T:`. The agent tools keep the text of the bytes that play,
  so `get_score_text` and `save_piece` use it. `openBytes()` also gives the text to the app, so
  the sheet music (11.6) shows the text of the agent in place of the text of `transcribe()`.
- **`play_midi`.** The input has `base64` or `url`, and never both. The size check with
  `MAX_FILE_BYTES` comes before the decode. `openBytes()` runs the file rules of 3.3, and a
  refused file keeps the piece on the stage. A piece of an agent is a piece of the device
  (10.1).
- **`set_playback`.** The values act in the order speed, volume, mute, position, and play. A
  volume with no `muted` turns the mute off, as the slider does (2.4).
- **`set_seats`.** A list that is not in the input keeps its flag. A seat of `list_seats` has
  `index`, `name`, `animals` (2.8), `muted`, `soloed`, and `audible`.
- **`get_score_text`.** A `text` piece gives its text: a text of `play_abc`, or of a `score`
  revision that `open_piece` loaded. Each other piece gives the text of `transcribe()` (11.3),
  and `origin` tells which. The result holds the header and the systems
  of the bar range (`sliceBars()`), so it is a valid score text. It holds whole systems, at
  least one. `nextBar` names the first bar that did not fit.
- **`get_score_guide`.** `SCORE_GUIDE` of `notation/guide.ts` holds the rules of 11.2 in four
  parts, each inside the result budget: the header, the body with the symbols, the table of
  `PROMPT_INSTRUMENTS`, and the example of 11.2. `SCORE_PROMPT` (11.8) joins the parts, so the
  agent and the AI of the server get the same rules.
- **`save_piece`.** The tool uploads the bytes with `POST /api/pieces`. For a `text` piece, it
  then adds a revision with the text and the origin `manual` (11.7), so the head has the kind
  `score`. A title or a composer of the input goes with `PATCH`. The piece on the stage gets the
  source `library` and keeps its play state. A piece that the user owns gives its `piece` with
  no save. A demo and a piece of a different person give `invalid`, because the UI cannot save
  them.
- **Link.** `AgentState` and each `piece` hold the link, so no tool gives only the link. A
  `piece` of a library tool is the `PieceSummary` of 10.6 with its `link`.

## 12.5 Security and consent

An agent acts with the rights of the user. The draft makes the agent responsible for its own
safety, and a hint of the page is only advice (S1). Thus the page also protects the user.

**Confirmation in the page.** A dialog (`ModalDialog`, 2.8) asks the user in two cases.

- **A change to public.** The tool opens a dialog "Share" of the agent chip with the line that
  names the agent, the title, the help line of 10.2, and the checkbox of the right to share. The
  user sets the checkbox and pushes "Make public", because an agent cannot hold that right. The
  dialog uses the texts of `LIBRARY_TEXTS`. A change to private acts at once. The dialog stays
  separate from `ShareDialog` of the library (10.2): it asks one question, and it holds no link,
  no public name, and no share image.
- **A save of a file of the user.** A file that the user opened stays on the device until the
  user sends it (10.1). Music from `play_abc` or `play_midi` came from the agent, so its save
  does not ask.

A dialog protects only against a tool call. An agent that also moves the pointer can push each
button of the page, as the user can.

**Indicator.** The agent chip is a pill at the top center of the window, below the top nav, in
both camera modes, with a text and the button "Stop the agent". It stays above a page of the nav
(2.3), because a tool can act while a page shows.

- Each tool call shows the chip for `AGENT_LIMITS.chipSeconds`, with the text of its act. The
  chip is a polite live region. A tool call does not show the bar or the drawer in Cinematic
  mode (2.3).
- "Stop the agent" removes each tool until the next load of the page. The page stores no state
  (2.7), so no setting keeps the tools off.

**Sound needs a gesture.** A browser starts audio only after a user gesture on the page (2.2),
and the draft does not make a tool call a gesture. Each play of a tool resumes the
`AudioContext` and waits `AGENT_LIMITS.resumeWaitMs`.

- A context that runs plays the piece, with the status `playing` or `loading`.
- A context that stays suspended starts no transport, so the animals never play with no sound.
  The status is `needs-user-gesture`, and `hint` tells the agent to ask for one click. The page
  shows the large play button of the first screen (2.2) with one line about the agent below it,
  in the place of the intro. The line goes when the music plays.

**URL of a MIDI file.** `midiUrlProblem()` and `fetchMidi()` of `agent/midi-url.ts` hold the
rules.

- The URL has the scheme `https:`, or the origin of the page. Each other URL gives `fetch` with
  no request.
- The request sends no cookie and no referrer. The host gets the IP address and the browser
  name, as for a link that the user opens. `/privacy` tells this fact (2.7).
- The host must send CORS headers. A browser hides the cause of a failed read, so the message
  names the network and CORS, and offers base64.
- The read removes a gzip layer (`plainBytes()`, 7.2). It stops above `MAX_FILE_BYTES` (3.3) and
  after `AGENT_LIMITS.fetchSeconds`.
- The server reads no URL for the page, because a proxy lets each person make the server call a
  host.

**Limits.** `AGENT_LIMITS` of `agent/limits.ts` holds each value. `allowCall()` counts the calls
in a fixed window, with the time as an argument.

- `callsPerMinute` (the first value is 60) stops a loop of an agent. `loadsPerMinute` (6) is
  lower, because a new piece builds a scene (7.2). `writesPerMinute` (4) holds for a save, a
  visibility change, and a download, and the limits of 10.8 also hold.
- `outputChars` (1,500), `listRows` (10), and `problems` (10) keep a result inside the budget of
  Chrome (S5).
- The other first values are 2,000 for `urlChars`, 20 for `fetchSeconds`, 120 for
  `confirmSeconds`, 6 for `chipSeconds`, and 300 for `resumeWaitMs`.
- No tool gives the name, the email address, or an AI key of the user.
- A tool that replaces the piece gives `busy` while the score editor holds a changed draft.
  Thus an agent cannot discard the work of the user.

| Case | Text |
|---|---|
| Chip | An agent reads this page. / An agent controls the player. / An agent started "{title}". / An agent saved "{title}" to your downloads. / An agent saved "{title}" to your library. / An agent made "{title}" private. / An agent made "{title}" public. |
| Chip, the button, and the text after it | Stop the agent / The agent tools are off. Load the page again to turn them on. |
| First screen, a play that waits | An agent asks to play this music. Push the play button. |
| Save dialog | Save to the library / An agent asks to save "{title}" to your library. The file goes to the server. / Save / Cancel |
| Dialog "Share" | An agent asks to make this music public. / "{title}" / the texts of 10.2 / Cancel / Make public |

## 12.6 Modules

The chunk `agent` holds `apps/web/src/agent/`. `app/agent-controls.ts` holds the interface
`AgentControls` and `agentTools()`, and `notation/guide.ts` holds `SCORE_GUIDE` (12.4).

| File of `agent/` | Job |
|---|---|
| `main.ts`, `register.ts` | The entry `startAgentTools()`, the call wrapper, the session, and `registerGroup()`. |
| `specs.ts` | `toolSpecs()`: plain data with no DOM, so `tools/site/src/site-pages.ts` reads it too (12.7). |
| `input.ts`, `limits.ts`, `midi-url.ts` | `checkInput()`, `allowCall()`, and `midiUrlProblem()`, which read no clock and no DOM, and `fetchMidi()`. |
| `result.ts` | The result form of 12.3, and `pageOf()` for a list in pages. |
| `context.ts` | `AgentContext`: the facade, the chip, the texts of the pieces, `AgentState`, and the wait for a gesture. |
| `player-tools.ts`, `library-tools.ts` | The `execute()` function of each tool. |
| `score-text.ts` | `checkText()`, `transcribeBytes()`, and `barPage()`, a lazy part (below). |
| `indicator.ts`, `agent.css` | The agent chip, the line of a waiting play, and the dialogs that ask the user. |
| `model-context.ts` | The types of the used parts of `document.modelContext`. They replace a types package, so the page gets no new dependency (7.3). |

**Lazy load.** After the first piece shows, `main.ts` waits one animation frame and tests
`'modelContext' in document`. Only a true test imports `agent/main.ts`. Thus a browser with no
WebMCP loads no byte of the chunk, and each other browser loads it after the stage shows (7.2).

- The first download grows by 980 B after gzip, inside the limit of 1 kB: the test, the
  `import()`, and the facade.
- `score-text.ts` loads at the first use of `play_abc` or `get_score_text`, and shares abcjs and
  `notation/` with the chunk `sheet`. `library-tools.ts` loads at a sign-in, and shares the client
  of the chunk `library` (10.10).
- `main.ts` of the page gives the two `import()` calls of these parts to `startAgentTools()`
  (`AgentLoaders`). An `import()` inside the chunk needs the preload helper of Vite, and a helper
  that two chunks share became a chunk of the first download (751 B).
- `writeSmf()` of `midi/smf.ts` imports no module of the first download. The test parser
  `parseTestFile()` is in `midi/test-file.ts`, because its import of `midi/parse.ts` made a
  common chunk of the first download for each lazy chunk that writes MIDI bytes.

**Interface.** The tools reach the app only through the object of `App.agentControls()`, with
plain values. It calls the methods that the controls of the UI call, such as `App.select()`,
`openFile()`, and `openPiece()`. It gives the raw state, so the first download holds no rule of
the tools: `AgentContext` makes `AgentState`, the links, and the seat list.

| Member of `AgentControls` | Job |
|---|---|
| `tools` | `agentTools()`: the functions and the values of the first download that the chunk uses, as `SheetTools` does (11.6). |
| `state()`, `seats()` | The raw state of the stage, and the seat rows with their flags. |
| `editing()` | True while the score editor shows a changed draft (11.7): `LibraryPanel.editing`, which reads `ScoreEditor.changed`. It gives false until the chunk `editor` loads. |
| `resumeAudio()` | Resumes the audio context, and gives its state, or `null` before the audio module loads. |
| `selectDemo(id, play)`, `openBytes(bytes, fileName, play, text)`, `openPiece(piece, play)` | Show a demo, bytes as a file of the device (`openFile()`), or a piece of a library. A piece that does not show gives its `FileError`, `load`, or `replaced`. |
| `setPlayback(change)`, `setView(change)`, `setSeatFlags(flags)` | The changes of `set_playback`, `set_view`, and `set_seats`. `Bar.showSpeed()` shows a new speed. |
| `firstScreen` | The element of the first screen, for the line of a waiting play. |

**Registration.** `registerGroup()` registers the tools of one group with one `AbortController`.

- A tool that the browser refuses aborts its group, with one warning in the console. Chrome
  asks for one batch (S4), because a half group lets an agent start a task that it cannot end.
- One wrapper of `execute()` checks the rate and the input, shows the chip, calls the tool, and
  gives a `ToolResult` also for a thrown error.
- The player group registers at the start of the module. "Stop the agent" aborts both groups.
- In a build with accounts, the module asks `GET /api/me` one time, at the first tool call of
  the page. A tool call proves that an agent acts. Thus a visitor with no agent makes no request
  to the server (10.10).
- The library group then follows the session event of the library panel: `SESSION_EVENT` of
  `contract/api.ts` on `document`, with `SessionChange` as its detail. The panel dispatches it
  after each load of the user, which includes a sign-in, and at a sign-out, an ended session, and
  a deleted account. The group registers at a signed-in event, and it aborts at a signed-out
  event. After an event, the first call asks no `/api/me`. A library tool that gets `signed-out`
  also aborts the group. A sign-in at a provider loads the page again, so the first call reads
  that session.
- After `save_piece` and `set_piece_visibility`, the tool dispatches `PIECE_EVENT` of
  `contract/api.ts` on `document` with the new `PieceSummary`. The library panel puts the row
  into its list at once, so the list never shows an old state.

## 12.7 Discovery

The draft defines no way to find the tools of a site before a visit (12.2). Thus the page adds no
`<meta>`, no link, and no manifest entry for WebMCP. The text for agents of 7.4 tells the tools.

- **Page `/agents`.** `tools/site/src/site-pages.ts` writes the page and its Markdown copy `agents.md`
  from `toolSpecs()` and `SCORE_GUIDE`. The page gives each tool with its description and its
  input, and the result form of 12.3. One source keeps the page and the tools the same. The
  site map lists the page.
- **`index.md` and `llms.txt`.** The start text gets the section "Agent tools", which names each
  tool in one line and links to `/agents`. "When to use" gets the tasks of 12.1. "When to use a
  different tool" loses the lines that the tools make false.
- **Trial tokens.** Until a browser releases WebMCP, a site needs an origin trial token of that
  browser (S3). The project owner gets the tokens, which are public text. They go into the
  `Origin-Trial` header of the page in `vercel.json`, so `index.html` does not grow. No token is
  set yet, so the tools work with the flag of 12.2.

## 12.8 Refused tools

| Tool or part | Reason |
|---|---|
| The AI of the server (11.8) | The agent is an AI model and writes the score text itself. A tool call must not use the AI budget of the user. |
| Delete of a piece, a version, or the account, and each other account matter | The user cannot undo a delete. The menus of 10.2 do these tasks. |
| A new version of a piece of the library | A new head changes the music of a public link. `save_piece` makes a new private piece. |
| The MIDI bytes as a result | A file is larger than the result budget. `download_midi` gives the file. |
| Full screen, the copy of a link, the camera of Free mode, and the settings | The browser permits the first two only in a user gesture. The user holds the camera, and the settings fit the device (2.5, 2.6). |
| A polyfill in the page (S9) | It adds bytes and a second behavior to a browser with no WebMCP. |

## 12.9 Round 7

Round 7 built this section, at the same time as round 6 of 10.13 in a different worktree. It
ended with `tools/measure/round-checks.sh`.

- **Goal.** The tools of 12.4, the rules of 12.5, the page `/agents`, and the check.
- **Owns.** `apps/web/src/agent/`, `apps/web/src/app/agent-controls.ts`,
  `packages/core/src/notation/guide.ts`, and the changes of `apps/web/src/app/app.ts`,
  `apps/web/src/main.ts`, and `apps/server/src/ai/prompts.ts`. It also owns `tools/measure/src/agent-check.ts`,
  `tools/measure/src/agent-stub.ts`, `tools/site/src/site-pages.ts`, `apps/web/public/sitemap.xml`, `vercel.json`, the
  script of `package.json`, and `docs/agents/commands.md`. It edits the design files 02, 07, 09, and
  12. It also changed `Bar.showSpeed()` of `ui/bar.ts`, the test parser of `midi/` (12.6), and the
  import of `PROMPT_INSTRUMENTS` in `ai/fake.ts`, which now comes from `notation/guide.ts`. The
  files of round 6 (`apps/web/src/library/`, design 10 and 11) stay as they are.
- **Check.** `pnpm agent-check` (`tools/measure/src/agent-check.ts`) opens the page of `pnpm dev` in headless
  Chromium, as `tools/measure/src/smoke.ts` does, with the dev sign-in and no secret. It runs on request
  after the round (`AGENTS.md`, "Checks"). `--size-base <ref>` also builds both trees for the
  size step, and the screenshots go into `reports/<date>-agent/`.
- **Stub.** `MODEL_CONTEXT_STUB` of `tools/measure/src/agent-stub.ts` is an init script that adds
  `document.modelContext` with `registerTool()`, `getTools()`, and `executeTool()`. It follows
  the draft for the name rule, the removal by `signal`, and the JSON string result. A stub gives
  the check no dependency. The polyfills (S9) stay out, because the round cannot pin them to a
  date of the draft.
- **Autoplay.** Each `page.evaluate()` of Playwright counts as a user gesture, and its Chromium
  starts each audio context also with the flag `--autoplay-policy`. Thus step 5 calls the tools
  through `Runtime.evaluate` of the DevTools protocol with `userGesture: false`, waits for the
  page with no `waitForSelector()`, and adds the rule of a browser as an init script: an audio
  context stays suspended until `navigator.userActivation.hasBeenActive`.

**Done when.** `pnpm agent-check` passes each of these steps. All steps passed at the end of the
round.

1. With no stub, the page asks for no file of the chunk `agent`, and `pnpm size` grows by at
   most 1 kB. With the stub, `getTools()` gives the 12 tools of the player group, each inside
   the budgets of 12.2.
2. `play_abc` with the example of `get_score_guide` gives `ok: true`. `get_state` gives the
   title "Morning Walk", and `list_seats` gives the seats of its three voices. A text with a
   short bar then gives the code `score` with the line of the bar, and the stage keeps the
   piece.
3. `play_midi` plays the base64 text of a demo file, and the URL of a demo file on the dev
   server. An `http:` URL of a different host gives `fetch` with no request in the network log.
4. `set_playback` starts the piece, and the song time of the dev hook grows. A seek, the speed,
   `set_view`, and `set_seats` show in `get_state`, in `list_seats`, and in the dev hook. The
   chip shows the text of each act, and after "Stop the agent", `getTools()` gives no tool.
5. A second browser blocks the autoplay as above. `play_demo` gives `needs-user-gesture`, and
   after one click on the play button `get_state` gives `playing`.
6. Signed out, no library tool shows. After "Dev sign-in: Fox", the four library tools show,
   and `save_piece` after `play_abc` gives a piece of the kind `score` in `list_my_pieces`.
   `set_piece_visibility` with `public` opens the dialog, and after "Make public" the link plays
   in a page with no session. After "Sign out", the library tools go.
