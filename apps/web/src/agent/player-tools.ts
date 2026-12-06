import type { OpenFailure, PlaybackChange, Strip, ViewChange } from '../app/agent-controls.ts';
import type { CameraMode } from '../app/camera-mode.ts';
import type { Problem } from '@pawchestra/core/contract/api.ts';
import { SCORE_GUIDE } from '@pawchestra/core/notation/guide.ts';
import type { GuideTopic } from '@pawchestra/core/notation/guide.ts';
import { GESTURE_HINT } from './context.ts';
import type { AgentContext, AgentDemo, AgentState } from './context.ts';
import { downloadedText, startedText } from './indicator.ts';
import type { InputValues } from './input.ts';
import { AGENT_LIMITS } from './limits.ts';
import { fetchMidi, midiUrlProblem } from './midi-url.ts';
import { failure, pageOf } from './result.ts';
import type { ResultProblem, ToolFailure, ToolResult } from './result.ts';
import type { ToolName } from './specs.ts';

/** The result of a tool that changes the piece, the playback, or the view. */
type StateResult = ToolResult<{ readonly state: AgentState }>;

/** The `execute()` function of a tool after the checks of the wrapper (design 12.6). */
export type ToolRun = (values: InputValues) => Promise<ToolResult<object>>;

/** The message of the code `busy` while the score editor holds a changed draft (design 12.5). */
const EDITING_MESSAGE =
  'The user edits a score with changes that are not saved. Wait, and ask the user to save or close the editor.';

/**
 * Gives the failed result of a piece that did not show.
 *
 * @param reason The reason.
 * @returns The result.
 */
function openFailure(reason: OpenFailure): ToolFailure {
  if (reason === 'load') {
    return failure('fetch', 'The file of the demo did not load. Check the network, and try again.');
  }
  if (reason === 'replaced') {
    return failure('busy', 'A later selection replaced this piece before it showed.');
  }
  const messages: Readonly<Record<typeof reason, string>> = {
    'not-midi': 'The bytes are not a valid Standard MIDI File.',
    'format-2': 'The file uses MIDI format 2. The player plays format 0 and format 1 only.',
    'too-large': 'The file is larger than 4 MB.',
    'no-notes': 'The file has no notes.',
  };
  return { ok: false, error: { code: 'file', message: messages[reason], fileError: reason } };
}

/**
 * Shows a new piece for an agent (design 12.5). A play first resumes the audio context. A context
 * that stays suspended starts no transport: the piece shows, and the first screen asks the user
 * for a click.
 *
 * @param context The agent context.
 * @param play True if the agent asks to play the piece.
 * @param open Shows the piece, with the play flag of the app.
 * @returns The state, or the failure.
 */
async function startPiece(
  context: AgentContext,
  play: boolean,
  open: (play: boolean) => Promise<OpenFailure | null>,
): Promise<StateResult> {
  if (context.controls.editing()) {
    return failure('busy', EDITING_MESSAGE);
  }
  const runs = play ? await context.audioRuns() : true;
  const reason = await open(play && runs);
  if (reason !== null) {
    return openFailure(reason);
  }
  const state = context.state();
  if (state.piece) {
    context.indicator.show(startedText(state.piece.title));
  }
  if (play && !runs) {
    context.waitForGesture();
    return { ok: true, state: context.state(), hint: GESTURE_HINT };
  }
  return { ok: true, state };
}

/**
 * Gives the result of a score text with problems (design 12.3).
 *
 * @param problems The problems.
 * @returns The result with the first `AGENT_LIMITS.problems` problems.
 */
function scoreFailure(problems: readonly Problem[]): ToolFailure {
  const shown: ResultProblem[] = problems
    .slice(0, AGENT_LIMITS.problems)
    .map(({ line, column, message }) => ({ line, column, message }));
  const count = problems.length === 1 ? 'one problem' : `${problems.length} problems`;
  return {
    ok: false,
    error: {
      code: 'score',
      message: `The score text has ${count}. Correct each one, and call play_abc again with the full text. The stage keeps its piece.`,
      problems: shown,
    },
  };
}

/**
 * Gives a name of a file from a title: the letters, the digits, and `-`, with `.mid`.
 *
 * @param title The title.
 * @returns The file name.
 */
export function midiFileName(title: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[^\w\s-]/gu, '')
    .trim()
    .replace(/\s+/gu, '-')
    .slice(0, 80);
  return `${base || 'music'}.mid`;
}

/**
 * Decodes base64 text, with the size check before the decode (design 12.4).
 *
 * @param text The base64 text.
 * @param maxBytes The largest file, in bytes.
 * @returns The bytes, or the failure.
 */
function decodeBase64(text: string, maxBytes: number): Uint8Array | ToolFailure {
  const clean = text.replace(/\s+/gu, '');
  if (Math.floor((clean.length * 3) / 4) > maxBytes + 2) {
    return openFailure('too-large');
  }
  try {
    const binary = atob(clean);
    return Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
  } catch {
    return failure('invalid', 'The field base64 is not valid base64 text.');
  }
}

/**
 * Gives the bytes of the input of `play_midi`: the decoded base64 text, or the file of the URL.
 *
 * @param context The agent context.
 * @param values The input.
 * @returns The bytes and the file name, or the failure.
 */
async function midiInput(
  context: AgentContext,
  values: InputValues,
): Promise<{ readonly bytes: Uint8Array; readonly name: string } | ToolFailure> {
  const base64 = values.texts.get('base64');
  const address = values.texts.get('url');
  if ((base64 === undefined) === (address === undefined)) {
    return failure('invalid', 'Give the field base64 or the field url, and not both.');
  }
  const { tools } = context.controls;
  const given = values.texts.get('fileName');
  if (base64 !== undefined) {
    const bytes = decodeBase64(base64, tools.maxFileBytes);
    return bytes instanceof Uint8Array ? { bytes, name: given ?? 'music.mid' } : bytes;
  }

  const checked = midiUrlProblem(address ?? '', location.origin);
  if ('message' in checked) {
    return failure('fetch', checked.message);
  }
  const loaded = await fetchMidi(checked.url, {
    plainBytes: tools.plainBytes,
    maxBytes: tools.maxFileBytes,
    timeoutMs: AGENT_LIMITS.fetchSeconds * 1000,
  });
  if ('message' in loaded) {
    return loaded.tooLarge ? openFailure('too-large') : failure('fetch', loaded.message);
  }
  const last = decodeURIComponent(checked.url.pathname.split('/').at(-1) ?? '');
  return { bytes: loaded.bytes, name: given ?? (last || 'music.mid') };
}

/**
 * Gives the score text of the piece on the stage (design 12.4): the text of an agent or of a
 * `score` revision, else the text of `transcribe()`.
 *
 * @param context The agent context.
 * @param bytes The bytes that play.
 * @returns The text and its origin, or `null` above `SCORE_LIMITS`.
 */
async function pieceText(
  context: AgentContext,
  bytes: Uint8Array,
): Promise<{ readonly origin: 'text' | 'from-midi'; readonly text: string } | null> {
  const given = context.texts.get(bytes);
  if (given !== undefined) {
    return { origin: 'text', text: given };
  }
  const known = context.transcripts.get(bytes);
  if (known !== undefined) {
    return { origin: 'from-midi', text: known };
  }
  const { transcribeBytes } = await context.loaders.scoreText();
  const { tools } = context.controls;
  const names = context.seats().map((seat) => seat.name);
  const text = await tools.run(transcribeBytes(bytes, names, tools), () => true);
  if (text === null) {
    return null;
  }
  context.transcripts.set(bytes, text);
  return { origin: 'from-midi', text };
}

/**
 * Tells if a text names a part of the score guide.
 *
 * @param topic The text.
 * @returns True for a topic of `SCORE_GUIDE`.
 */
function isGuideTopic(topic: string): topic is GuideTopic {
  return Object.hasOwn(SCORE_GUIDE, topic);
}

/**
 * Tells if a text names a camera mode.
 *
 * @param mode The text.
 * @returns True for `free` or `cinematic`.
 */
function isCameraMode(mode: string): mode is CameraMode {
  return mode === 'free' || mode === 'cinematic';
}

/**
 * Tells if a text names a strip.
 *
 * @param strip The text.
 * @returns True for `none`, `note-lights`, or `sheet`.
 */
function isStrip(strip: string): strip is Strip {
  return strip === 'none' || strip === 'note-lights' || strip === 'sheet';
}

/**
 * Makes the `execute()` function of each tool of the player group (design 12.4).
 *
 * @param context The agent context.
 * @returns The function of each tool by its name.
 */
export function playerTools(context: AgentContext): ReadonlyMap<ToolName, ToolRun> {
  const { controls, indicator } = context;
  const { tools } = controls;
  const noPiece = (): ToolFailure =>
    failure(
      'no-piece',
      'No piece shows on the stage. Call play_demo, play_abc, or play_midi first.',
    );

  const runs: [ToolName, ToolRun][] = [
    ['get_state', async () => ({ ok: true, state: context.state() })],
    [
      'list_demos',
      async (values) => {
        const offset = values.numbers.get('offset') ?? 0;
        const page = pageOf<AgentDemo>(context.demos(), offset, 60);
        return { ok: true, demos: page.rows, nextOffset: page.nextOffset };
      },
    ],
    [
      'play_demo',
      async (values) => {
        const demo = context.demos().find((row) => row.id === values.texts.get('id'));
        if (!demo) {
          return failure('invalid', 'The field id must be an id of list_demos.');
        }
        return startPiece(context, values.flags.get('play') ?? true, (play) =>
          controls.selectDemo(demo.id, play),
        );
      },
    ],
    [
      'play_abc',
      async (values) => {
        if (controls.editing()) {
          return failure('busy', EDITING_MESSAGE);
        }
        const { checkText } = await context.loaders.scoreText();
        const checked = checkText(values.texts.get('text') ?? '');
        if (!checked.ok) {
          return scoreFailure(checked.problems);
        }
        const name = midiFileName(checked.title);
        const result = await startPiece(context, values.flags.get('play') ?? true, (play) =>
          controls.openBytes(checked.bytes, name, play, checked.text),
        );
        if (!result.ok) {
          const fileError = result.error.fileError;
          return fileError === undefined
            ? result
            : scoreFailure([{ line: 1, column: 1, code: 'file', message: result.error.message }]);
        }
        const piece = context.piece();
        if (piece) {
          context.texts.set(piece.bytes, checked.text);
          context.given.add(piece.bytes);
        }
        return { ...result, state: context.state() };
      },
    ],
    [
      'play_midi',
      async (values) => {
        const midi = await midiInput(context, values);
        if (!('bytes' in midi)) {
          return midi;
        }
        const result = await startPiece(context, values.flags.get('play') ?? true, (play) =>
          controls.openBytes(midi.bytes, midi.name, play, null),
        );
        const piece = context.piece();
        if (result.ok && piece) {
          context.given.add(piece.bytes);
        }
        return result;
      },
    ],
    [
      'set_playback',
      async (values) => {
        const speed = tools.speeds.find((value) => value === values.numbers.get('speed'));
        const volume = values.numbers.get('volume');
        const muted = values.flags.get('muted');
        const positionSec = values.numbers.get('positionSec');
        let playing = values.flags.get('playing');
        let hint: string | null = null;
        const before = context.state();
        if (playing === true && before.piece && before.transport.status !== 'playing') {
          if (!(await context.audioRuns())) {
            playing = undefined;
            hint = GESTURE_HINT;
          }
        }
        let change: PlaybackChange = {};
        if (speed !== undefined) {
          change = { ...change, speed };
        }
        if (volume !== undefined) {
          change = { ...change, volume };
        }
        if (muted !== undefined) {
          change = { ...change, muted };
        }
        if (positionSec !== undefined) {
          change = { ...change, positionSec };
        }
        if (playing !== undefined) {
          change = { ...change, playing };
        }
        const refused = controls.setPlayback(change);
        if (refused === 'no-piece') {
          return noPiece();
        }
        if (refused === 'not-ready') {
          return failure(
            'not-ready',
            'The samples of the piece still load, so a seek cannot act. Call get_state, and try again when the status is not loading.',
          );
        }
        if (hint !== null) {
          context.waitForGesture();
          return { ok: true, state: context.state(), hint };
        }
        return { ok: true, state: context.state() };
      },
    ],
    [
      'set_view',
      async (values) => {
        const camera = values.texts.get('camera');
        const strip = values.texts.get('strip');
        let change: ViewChange = {};
        if (camera !== undefined && isCameraMode(camera)) {
          change = { ...change, camera };
        }
        if (strip !== undefined && isStrip(strip)) {
          change = { ...change, strip };
        }
        controls.setView(change);
        return { ok: true, state: context.state() };
      },
    ],
    [
      'list_seats',
      async (values) => {
        const seats = context.seats();
        if (!context.piece()) {
          return noPiece();
        }
        const page = pageOf(seats, values.numbers.get('offset') ?? 0, 40);
        return { ok: true, seats: page.rows, nextOffset: page.nextOffset };
      },
    ],
    [
      'set_seats',
      async (values) => {
        const count = context.seats().length;
        if (!context.piece()) {
          return noPiece();
        }
        const mute = values.lists.get('mute') ?? null;
        const solo = values.lists.get('solo') ?? null;
        const outside = [...(mute ?? []), ...(solo ?? [])].find((index) => index >= count);
        if (outside !== undefined) {
          return failure(
            'invalid',
            `Seat ${outside} does not exist. The piece has ${count} seats, from 0. Call list_seats.`,
          );
        }
        controls.setSeatFlags(
          context.seats().map((seat) => ({
            muted: mute ? mute.includes(seat.index) : seat.muted,
            soloed: solo ? solo.includes(seat.index) : seat.soloed,
          })),
        );
        const seats = context.seats();
        const indexes = (test: (seat: (typeof seats)[number]) => boolean): number[] =>
          seats.filter(test).map((seat) => seat.index);
        return {
          ok: true,
          muted: indexes((seat) => seat.muted),
          soloed: indexes((seat) => seat.soloed),
          audible: indexes((seat) => seat.audible),
        };
      },
    ],
    [
      'get_score_text',
      async (values) => {
        const piece = context.piece();
        if (!piece) {
          return noPiece();
        }
        const score = await pieceText(context, piece.bytes);
        if (!score) {
          return failure(
            'no-score',
            'This music is too long for a score text: it has more than 2,000 bars or 64 voices.',
          );
        }
        const fromBar = values.numbers.get('fromBar') ?? 1;
        const toBar = values.numbers.get('toBar') ?? Number.MAX_SAFE_INTEGER;
        if (toBar < fromBar) {
          return failure('invalid', 'The field toBar must not be less than fromBar.');
        }
        const { barPage } = await context.loaders.scoreText();
        const page = barPage(score.text, fromBar, toBar, AGENT_LIMITS.outputChars - 200);
        if (!page) {
          return failure('invalid', `The field fromBar is after the last bar of the piece.`);
        }
        return {
          ok: true,
          origin: score.origin,
          text: page.text,
          bars: { from: page.fromBar, to: page.toBar, count: page.barCount },
          nextBar: page.nextBar,
        };
      },
    ],
    [
      'get_score_guide',
      async (values) => {
        const topic = values.texts.get('topic') ?? '';
        return isGuideTopic(topic)
          ? { ok: true, topic, text: SCORE_GUIDE[topic] }
          : failure('invalid', 'The field topic must be header, body, instruments, or example.');
      },
    ],
    [
      'download_midi',
      async () => {
        const piece = context.piece();
        if (!piece) {
          return noPiece();
        }
        const fileName = midiFileName(piece.title);
        const url = URL.createObjectURL(new Blob([piece.bytes.slice()], { type: 'audio/midi' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 10_000);
        indicator.show(downloadedText(piece.title));
        return { ok: true, fileName };
      },
    ],
  ];
  return new Map(runs);
}
