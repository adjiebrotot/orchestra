import type { EditScope, Problem } from '../../../../src/library/api.ts';
import type { Clef } from '../../../../src/notation/types.ts';

/**
 * One instrument that the model can write (design 11.8): one for each section of design 3.5, and
 * the drum kit. The range is the range that sounds, in the pitches of ABC.
 */
export interface PromptInstrument {
  /** The start of the voice id, such as `flute` for `flute1`. */
  readonly id: string;
  /** The name of the voice, and the name that a prompt can give. */
  readonly name: string;
  /** The GM program. The percussion voice plays the standard kit (design 3.6). */
  readonly program: number;
  /** The clef of the voice. */
  readonly clef: Clef;
  /** The lowest pitch, in ABC. */
  readonly low: string;
  /** The highest pitch, in ABC. */
  readonly high: string;
  /** True for the drum kit on channel 10 (design 3.6). */
  readonly percussion: boolean;
}

/** One row of {@link PROMPT_INSTRUMENTS}: the id, the name, the program, the clef, and the range. */
type InstrumentRow = readonly [string, string, number, Clef, string, string];

/** The rows of the instruments, in the order of a printed score. `perc` is the drum kit. */
const INSTRUMENT_ROWS: readonly InstrumentRow[] = [
  ['flute', 'Flute', 73, 'treble', 'C', "c'''"],
  ['oboe', 'Oboe', 68, 'treble', '_B,', "a''"],
  ['clarinet', 'Clarinet', 71, 'treble', 'D,', "_b''"],
  ['bassoon', 'Bassoon', 70, 'bass', '_B,,,', 'e'],
  ['horn', 'Horn', 60, 'treble', 'F,,', 'f'],
  ['trumpet', 'Trumpet', 56, 'treble', 'E,', "_b'"],
  ['trombone', 'Trombone', 57, 'bass', 'E,,', '_B'],
  ['tuba', 'Tuba', 58, 'bass', 'D,,,', 'F'],
  ['timpani', 'Timpani', 47, 'bass', 'D,,', 'A,'],
  ['perc', 'Percussion', 0, 'perc', 'B,,,', 'B,'],
  ['glockenspiel', 'Glockenspiel', 9, 'treble', "g'", "c''''"],
  ['harp', 'Harp', 46, 'treble', 'C,', "g'''"],
  ['piano', 'Piano', 0, 'treble', 'A,,,,', "c''''"],
  ['choir', 'Choir', 52, 'treble', 'C,', "a''"],
  ['violin', 'Violin', 40, 'treble', 'G,', "a'''"],
  ['viola', 'Viola', 41, 'alto', 'C,', "e''"],
  ['cello', 'Cello', 42, 'bass', 'C,,', "a'"],
  ['contrabass', 'Contrabass', 43, 'bass', 'E,,,', 'G'],
];

/**
 * The instruments of the prompt, in the order of a printed score (design 11.8). The program of
 * each one gives the seat and the animal of design 3.5. The piano gives two voices: the right
 * paw on the treble clef, and the left paw on the bass clef.
 */
export const PROMPT_INSTRUMENTS: readonly PromptInstrument[] = INSTRUMENT_ROWS.map(
  ([id, name, program, clef, low, high]) => ({
    id,
    name,
    program,
    clef,
    low,
    high,
    percussion: id === 'perc',
  }),
);

/**
 * Writes the table of the instruments for the prompt.
 *
 * @returns One line for each instrument.
 */
function instrumentTable(): string {
  return PROMPT_INSTRUMENTS.map((instrument) => {
    const midi = instrument.percussion
      ? '%%MIDI channel 10'
      : `%%MIDI program ${instrument.program}`;
    const voices = instrument.id === 'piano' ? ' Two voices: clef=treble and clef=bass.' : '';
    return `- ${instrument.name}: ${midi}, clef=${instrument.clef}, range ${instrument.low} to ${instrument.high}.${voices}`;
  }).join('\n');
}

/** The example score text of design 11.2. */
const EXAMPLE = `X:1
T:Morning Walk
C:Example
M:3/4
L:1/8
Q:1/4=96
K:G
V:flute1 name="Flute" clef=treble
%%MIDI program 73
V:cello1 name="Cellos" clef=bass
%%MIDI program 42
V:perc1 name="Percussion" clef=perc
%%MIDI channel 10
% bars 1-4
[V:flute1] !mf! d2 g2 b2 | a4 g2 | (3fga b2 a2 | g6 |
[V:cello1] !p! G,6 | D,6 | D,4 D,2 | G,6 |
[V:perc1] [K:C] z6 | z6 | z6 | C,,2 z4 |
% bars 5-8
[V:flute1] [Q:1/4=88] e2 g2 c'2 | b4 a2 | g2 f2 a2 | g6 |]
[V:cello1] C,6 | D,6 | D,6 | G,,6 |]
[V:perc1] [K:C] z6 | z6 | z6 | C,,6 |]`;

/**
 * The instruction text of each call of the model (design 11.8): the task, the rules of the
 * profile of design 11.2, the instruments, and the example.
 */
export const SCORE_PROMPT = `You write orchestral music as a score text in ABC 2.1 notation, in the strict profile below. The app plays the text with an orchestra of animals.

Answer with one code block that starts with \`\`\`abc and holds the full score text. Write no other text.

Header, in this order:
- X:1
- T:<title>, and C:<composer> (optional). No <, >, " or control characters.
- M:<n>/<d>: n from 1 to 12, d is 2, 4, 8, or 16.
- L:1/4, L:1/8, or L:1/16.
- Q:1/4=<n>: quarter notes for each minute, from 20 to 300.
- K:<key>: a major or minor key, such as G, Bb, or F#m.
- For each voice: V:<id> name="<name>" clef=<clef>, then its %%MIDI line. The id has letters and digits.

Body:
- A comment line "% bars a-b" starts each system of 4 bars. The text has no empty line.
- In each system, each voice has one line, in the order of the header: [V:<id>], then 4 bars.
- "|" ends each bar, and "|]" ends the last bar of the piece.
- Each bar is full: its note lengths sum to the meter. No pickup bar. Each voice has the same number of bars.
- An inline field [M:n/d] or [K:key] stands at the start of a bar, in each voice at the same bar. [Q:1/4=n] stands only in the first voice.
- Each line of the percussion voice starts with [K:C]. It writes each drum as a pitch: C,, bass drum, D,, snare drum, ^F,, closed hi-hat, ^C, crash cymbal, B,,, low bass drum.
- Each pitch is the pitch that sounds. C is middle C, c is one octave higher, C, is one octave lower.

Use: notes, rests z, chords [CEG], ties -, slurs ( ), tuplets (3, grace notes {g}, the dynamics !pp! !p! !mp! !mf! !f! !ff!, !crescendo(! !crescendo)! !diminuendo(! !diminuendo)!, staccato ., !accent!, !tenuto!, !fermata!, !trill!, and text above a staff such as "^pizz.".
Do not use: repeats or endings (|: :| [1), parts P:, lyrics w: W:, voice overlays &, multi-bar rests Z, hidden rests x, broken rhythm > <, or any other field or %% line.
Write a repeated part two times.

Instruments (each pitch must stay in the range):
${instrumentTable()}

Example of a full score text of 8 bars:
\`\`\`abc
${EXAMPLE}
\`\`\``;

/** The first words of the message of a new score. The offline model reads them. */
export const GENERATE_START = 'Write a new score of';

/** The first words of the message of a change. The offline model reads them. */
export const EDIT_START = 'Change this score text.';

/** The first words of the message of a repair. The offline model reads them. */
export const REPAIR_START = 'The score text of your answer has';

/** The line that comes before and after a text of the user in a message. */
export const QUOTE = '"""';

/**
 * Writes the user message of a new score (design 11.8): the number of bars and the text of the
 * user.
 *
 * @param prompt The text of the user.
 * @param bars The number of bars.
 * @returns The message.
 */
export function generateMessage(prompt: string, bars: number): string {
  return [
    `${GENERATE_START} ${bars} bars. Write the title from the description.`,
    '',
    'The description of the music:',
    QUOTE,
    prompt,
    QUOTE,
  ].join('\n');
}

/**
 * Writes the user message of a change (design 11.8): the instruction, the scope, and the score
 * text.
 *
 * @param instruction The instruction of the user.
 * @param scope The scope of the change.
 * @param text The score text, or the excerpt of `sliceBars()` for the scope `bars`.
 * @returns The message.
 */
export function editMessage(instruction: string, scope: EditScope, text: string): string {
  const part =
    scope.kind === 'all'
      ? 'The text is the whole score.'
      : `The text holds the systems of the bars ${scope.from} to ${scope.to} of a longer score. Change the bars ${scope.from} to ${scope.to}.`;
  return [
    `${EDIT_START} ${part}`,
    'Keep the voices, the header, and the number of bars. Answer with the full changed text.',
    '',
    'The instruction:',
    QUOTE,
    instruction,
    QUOTE,
    '',
    'The score text:',
    '```abc',
    text.trimEnd(),
    '```',
  ].join('\n');
}

/**
 * Writes the user message of a repair (design 11.8): the problems of the last answer.
 *
 * @param problems The first problems of the checks.
 * @returns The message.
 */
export function repairMessage(problems: readonly Problem[]): string {
  const lines = problems.map(
    (problem) => `- Line ${problem.line}, column ${problem.column}: ${problem.message}`,
  );
  return [
    `${REPAIR_START} these problems:`,
    ...lines,
    '',
    'Correct them, and keep the music. Answer with the full corrected text in one code block.',
  ].join('\n');
}

/**
 * Takes the score text from an answer of the model: the content of the first code block, or the
 * whole answer when it has no code block.
 *
 * @param answer The text of the answer.
 * @returns The score text.
 */
export function answerText(answer: string): string {
  const fence = /```[a-z]*\n([\s\S]*?)(?:```|$)/u.exec(answer);
  return `${(fence?.[1] ?? answer).trim()}\n`;
}
