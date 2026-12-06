import type { Clef } from './types.ts';

/** One instrument of a score text (design 11.8, 12.4). The range is the sounding pitch in ABC. */
export interface PromptInstrument {
  /** The prefix of the voice id, such as `flute` for `flute1`. */
  readonly id: string;
  readonly name: string;
  /** The GM program (design 3.6). */
  readonly program: number;
  readonly clef: Clef;
  /** The lowest sounding pitch, in ABC. */
  readonly low: string;
  /** The highest sounding pitch, in ABC. */
  readonly high: string;
  /** True for the drum kit on channel 10 (design 3.6). */
  readonly percussion: boolean;
}

type InstrumentRow = readonly [string, string, number, Clef, string, string];

/** In the order of a printed score. `perc` is the drum kit. */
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

/** In the order of a printed score (design 11.8, 3.5). */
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

function instrumentTable(): string {
  return PROMPT_INSTRUMENTS.map((instrument) => {
    const midi = instrument.percussion
      ? '%%MIDI channel 10'
      : `%%MIDI program ${instrument.program}`;
    const voices = instrument.id === 'piano' ? ' Two voices: clef=treble and clef=bass.' : '';
    return `- ${instrument.name}: ${midi}, clef=${instrument.clef}, range ${instrument.low} to ${instrument.high}.${voices}`;
  }).join('\n');
}

/** Design 11.2. */
const HEADER_RULES = `Header, in this order:
- X:1
- T:<title>, and C:<composer> (optional). No <, >, " or control characters.
- M:<n>/<d>: n from 1 to 12, d is 2, 4, 8, or 16.
- L:1/4, L:1/8, or L:1/16.
- Q:1/4=<n>: quarter notes for each minute, from 20 to 300.
- K:<key>: a major or minor key, such as G, Bb, or F#m.
- For each voice: V:<id> name="<name>" clef=<clef>, then its %%MIDI line. The id has letters and digits.`;

/** Design 11.2. */
const BODY_RULES = `Body:
- A comment line "% bars a-b" starts each system of 4 bars. The text has no empty line.
- In each system, each voice has one line, in the order of the header: [V:<id>], then 4 bars.
- "|" ends each bar, and "|]" ends the last bar of the piece.
- Each bar is full: its note lengths sum to the meter. No pickup bar. Each voice has the same number of bars.
- An inline field [M:n/d] or [K:key] stands at the start of a bar, in each voice at the same bar. [Q:1/4=n] stands only in the first voice.
- Each line of the percussion voice starts with [K:C]. It writes each drum as a pitch: C,, bass drum, D,, snare drum, ^F,, closed hi-hat, ^C, crash cymbal, B,,, low bass drum.
- Each pitch is the pitch that sounds. C is middle C, c is one octave higher, C, is one octave lower.

Use: notes, rests z, chords [CEG], ties -, slurs ( ), tuplets (3, grace notes {g}, the dynamics !pp! !p! !mp! !mf! !f! !ff!, !crescendo(! !crescendo)! !diminuendo(! !diminuendo)!, staccato ., !accent!, !tenuto!, !fermata!, !trill!, and text above a staff such as "^pizz.".
Do not use: repeats or endings (|: :| [1), parts P:, lyrics w: W:, voice overlays &, multi-bar rests Z, hidden rests x, broken rhythm > <, or any other field or %% line.
Write a repeated part two times.`;

/** Design 11.2. */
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

/** Design 12.4. */
export type GuideTopic = 'header' | 'body' | 'instruments' | 'example';

export const GUIDE_TOPICS: readonly GuideTopic[] = ['header', 'body', 'instruments', 'example'];

/**
 * Shared by `SCORE_PROMPT` (design 11.8) and the agent tool `get_score_guide` (design 12.4) so
 * both get the same rules. Each part fits the result budget of a tool.
 */
export const SCORE_GUIDE: Readonly<Record<GuideTopic, string>> = {
  header: HEADER_RULES,
  body: BODY_RULES,
  instruments: `Instruments (each pitch must stay in the range):\n${instrumentTable()}`,
  example: EXAMPLE,
};
