import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

import { PROMPT_INSTRUMENTS } from '../../../../src/notation/guide.ts';
import type { PromptInstrument } from '../../../../src/notation/guide.ts';
import { EDIT_START, GENERATE_START, QUOTE, REPAIR_START } from './prompts.ts';

/** The options of one call of a model, as the AI SDK gives them to the offline model. */
type CallOptions = Parameters<MockLanguageModelV4['doStream']>[0];

/** The number of characters of one part of the stream of the offline model. */
const CHUNK_CHARS = 160;

/** The time between two parts of the stream of the offline model, in milliseconds. */
const CHUNK_DELAY_MS = 25;

/** The number of bars of a system (design 11.2). */
const SYSTEM_BARS = 4;

/** The letters of the diatonic steps from C. */
const LETTERS = 'CDEFGAB';

/** The voices of a prompt that names no instrument. */
const DEFAULT_VOICES: ReadonlySet<string> = new Set(['flute', 'violin', 'cello']);

/** The rhythms of a bar of melody in 3/4 and in 4/4, in eighth notes. */
const RHYTHMS = {
  waltz: [[2, 2, 2], [4, 2], [2, 4], [3, 1, 2], [1, 1, 2, 2], [6]],
  common: [[2, 2, 2, 2], [4, 2, 2], [2, 2, 4], [3, 1, 2, 2], [1, 1, 2, 2, 2], [4, 4], [8]],
} as const;

/** The drum keys of a bar of the percussion voice in 3/4 and in 4/4. */
const DRUMS = { waltz: 'C,,2 ^F,,2 ^F,,2', common: 'C,,2 ^F,,2 D,,2 ^F,,2' } as const;

/** The keys of a score of the offline model. */
const KEYS = ['C', 'G', 'D', 'F', 'Bb'];

/** The chord roots of the bass, as diatonic steps from the tonic: I, IV, V, I. */
const ROOTS = [0, 3, 4, 0];

/** One voice of a score of the offline model. */
interface FakeVoice {
  /** The id of the voice, such as `violin1`. */
  readonly id: string;
  /** The instrument. */
  readonly instrument: PromptInstrument;
  /** The clef, which differs from the instrument only for the left paw of the piano. */
  readonly clef: PromptInstrument['clef'];
  /** True for a voice that plays the chord roots. */
  readonly bass: boolean;
}

/**
 * Makes a seeded random generator (mulberry32).
 *
 * @param seed The seed.
 * @returns A function that gives a number from 0 (included) to 1 (excluded).
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Hashes a text with FNV-1a, for the seed of a prompt.
 *
 * @param text The text.
 * @returns The 32-bit hash.
 */
function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Gives the diatonic step of an ABC pitch with no accidental: 0 for `C`, 7 for `c`, -7 for `C,`.
 *
 * @param pitch The ABC pitch, such as `_B,,`.
 * @returns The step.
 */
function pitchStep(pitch: string): number {
  const letter = /[A-Ga-g]/u.exec(pitch)?.[0] ?? 'C';
  const base = LETTERS.indexOf(letter.toUpperCase()) + (letter === letter.toLowerCase() ? 7 : 0);
  const up = (pitch.match(/'/gu) ?? []).length;
  const down = (pitch.match(/,/gu) ?? []).length;
  return base + 7 * (up - down);
}

/**
 * Writes the ABC pitch of a diatonic step, with no accidental: the key gives the accidentals.
 *
 * @param step The step: 0 for `C`, 7 for `c`.
 * @returns The ABC pitch.
 */
function stepPitch(step: number): string {
  const octave = Math.floor(step / 7);
  const letter = LETTERS[step - octave * 7] ?? 'C';
  if (octave >= 1) {
    return `${letter.toLowerCase()}${"'".repeat(octave - 1)}`;
  }
  return `${letter}${','.repeat(-octave)}`;
}

/**
 * Gives the voices that a prompt names, in the order of a printed score, or flute, violin, and
 * cello. The piano gives two voices.
 *
 * @param prompt The text of the user.
 * @returns The voices.
 */
function promptVoices(prompt: string): FakeVoice[] {
  const lower = prompt.toLowerCase();
  const named = PROMPT_INSTRUMENTS.filter((instrument) =>
    new RegExp(`\\b${instrument.name.toLowerCase()}s?\\b`, 'u').test(lower),
  );
  const instruments =
    named.length > 0
      ? named
      : PROMPT_INSTRUMENTS.filter((instrument) => DEFAULT_VOICES.has(instrument.id));
  return instruments.flatMap((instrument): FakeVoice[] => {
    const bass = instrument.clef === 'bass' && !instrument.percussion;
    if (instrument.id === 'piano') {
      return [
        { id: 'piano1', instrument, clef: 'treble', bass: false },
        { id: 'piano2', instrument, clef: 'bass', bass: true },
      ];
    }
    return [{ id: `${instrument.id}1`, instrument, clef: instrument.clef, bass }];
  });
}

/**
 * Makes the title of a score from the prompt: its first words, with no character that the
 * profile refuses.
 *
 * @param prompt The text of the user.
 * @returns The title.
 */
function promptTitle(prompt: string): string {
  const words = prompt
    .replaceAll(/[<>"\p{Cc}]/gu, ' ')
    .split(/\s+/u)
    .filter(Boolean);
  const title = words.slice(0, 6).join(' ');
  return title ? title.charAt(0).toUpperCase() + title.slice(1) : 'Offline music';
}

/**
 * Writes the bars of one voice.
 *
 * @param voice The voice.
 * @param bars The number of bars.
 * @param waltz True for 3/4, else 4/4.
 * @param key The key, such as `Bb`.
 * @param random The seeded generator.
 * @returns The music of each bar.
 */
function voiceBars(
  voice: FakeVoice,
  bars: number,
  waltz: boolean,
  key: string,
  random: () => number,
): string[] {
  const meter = waltz ? 'waltz' : 'common';
  if (voice.instrument.percussion) {
    return Array.from({ length: bars }, () => DRUMS[meter]);
  }

  const low = voice.id === 'piano2' ? -12 : pitchStep(voice.instrument.low);
  const high = voice.id === 'piano1' ? 14 : pitchStep(voice.instrument.high);
  const lowest = voice.id === 'piano1' ? 2 : low + 2;
  const top = Math.min(high - 2, lowest + 14);
  const keyStep = LETTERS.indexOf(key.charAt(0));
  const tonic = lowest + ((keyStep - (((lowest % 7) + 7) % 7) + 7) % 7);
  const eighths = waltz ? 6 : 8;
  let step = Math.min(top, tonic + (voice.bass ? 0 : 4));
  const rhythms = RHYTHMS[meter];
  return Array.from({ length: bars }, (_, bar) => {
    if (voice.bass) {
      const root = tonic + (ROOTS[bar % ROOTS.length] ?? 0);
      const half = eighths === 8 ? 4 : 2;
      return random() < 0.5
        ? `${stepPitch(root)}${eighths}`
        : `${stepPitch(root)}${eighths - half} ${stepPitch(root + 4)}${half}`;
    }
    const rhythm =
      bar === bars - 1 ? [eighths] : (rhythms[Math.floor(random() * rhythms.length)] ?? [eighths]);
    return rhythm
      .map((length) => {
        step += Math.floor(random() * 5) - 2;
        step = Math.max(lowest, Math.min(top, step));
        const pitch =
          bar === bars - 1 ? stepPitch(tonic + 7 > top ? tonic : tonic + 7) : stepPitch(step);
        return length === 1 ? pitch : `${pitch}${length}`;
      })
      .join(' ');
  });
}

/**
 * Shortens a bar by one eighth note: the last note loses one eighth, or goes when it has one.
 *
 * @param bar The music of the bar.
 * @returns The short bar.
 */
function shortBar(bar: string): string {
  const notes = bar.split(' ');
  const last = notes.pop() ?? '';
  const match = /^(.*?)(\d*)$/u.exec(last);
  const length = Number(match?.[2] || '1');
  if (length > 1) {
    notes.push(`${match?.[1] ?? ''}${length - 1 === 1 ? '' : length - 1}`);
  }
  return notes.join(' ');
}

/**
 * Makes the score text of a prompt with a seeded generator (design 11.8). The word "waltz" gives
 * 3/4, and each other prompt 4/4. The voices are the instruments that the prompt names, or flute,
 * violin, and cello. With `broken`, bar 2 of the first voice is one eighth note short, so that
 * the checks give one problem.
 *
 * @param prompt The text of the user.
 * @param bars The number of bars.
 * @param broken True to write one short bar.
 * @returns The score text.
 */
export function fakeScore(prompt: string, bars: number, broken: boolean): string {
  const random = seededRandom(hashText(prompt));
  const waltz = /\bwaltz/iu.test(prompt);
  const key = KEYS[Math.floor(random() * KEYS.length)] ?? 'C';
  const tempo = (waltz ? 132 : 96) + 4 * Math.floor(random() * 8);
  const voices = promptVoices(prompt);
  const music = voices.map((voice) => voiceBars(voice, bars, waltz, key, random));
  const first = music[0];
  if (broken && first && first.length > 1) {
    first[1] = shortBar(first[1] ?? '');
  }

  const lines = [
    'X:1',
    `T:${promptTitle(prompt)}`,
    `M:${waltz ? '3/4' : '4/4'}`,
    'L:1/8',
    `Q:1/4=${tempo}`,
    `K:${key}`,
  ];
  for (const voice of voices) {
    lines.push(`V:${voice.id} name="${voice.instrument.name}" clef=${voice.clef}`);
    lines.push(
      voice.instrument.percussion
        ? '%%MIDI channel 10'
        : `%%MIDI program ${voice.instrument.program}`,
    );
  }
  for (let start = 0; start < bars; start += SYSTEM_BARS) {
    const end = Math.min(bars, start + SYSTEM_BARS);
    lines.push(`% bars ${start + 1}-${end}`);
    voices.forEach((voice, index) => {
      const system = (music[index] ?? []).slice(start, end);
      const opening = start === 0 ? '!mf! ' : '';
      const drumKey = voice.instrument.percussion ? '[K:C] ' : '';
      lines.push(
        `[V:${voice.id}] ${drumKey}${opening}${system.join(' | ')} ${end === bars ? '|]' : '|'}`,
      );
    });
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Moves the notes of a line of music up by one octave. Decorations, texts, and inline fields
 * stay.
 *
 * @param music The music of a voice line.
 * @returns The music one octave higher.
 */
function octaveUp(music: string): string {
  let out = '';
  let i = 0;
  while (i < music.length) {
    const char = music[i] ?? '';
    const next = music[i + 1] ?? '';
    if (char === '"' || char === '!') {
      const close = music.indexOf(char, i + 1);
      const end = close < 0 ? music.length : close + 1;
      out += music.slice(i, end);
      i = end;
    } else if (char === '[' && /[A-Za-z]/u.test(next) && music[i + 2] === ':') {
      const close = music.indexOf(']', i);
      const end = close < 0 ? music.length : close + 1;
      out += music.slice(i, end);
      i = end;
    } else if (char === '%') {
      out += music.slice(i);
      i = music.length;
    } else if (/[A-Ga-g]/u.test(char)) {
      let marks = '';
      i++;
      while (music[i] === ',' || music[i] === "'") {
        marks += music[i];
        i++;
      }
      if (char === char.toLowerCase()) {
        out += `${char}${marks}'`;
      } else if (marks.startsWith(',')) {
        out += `${char}${marks.slice(1)}`;
      } else {
        out += char.toLowerCase();
      }
    } else {
      out += char;
      i++;
    }
  }
  return out;
}

/**
 * Makes the change of the offline model (design 11.8): the first voice of the text moves up by
 * one octave, so that a person hears the change.
 *
 * @param text The score text, or the excerpt of a bar range.
 * @returns The changed text.
 */
export function fakeEdit(text: string): string {
  const id = /^V:(\w+)/mu.exec(text)?.[1];
  if (!id) {
    return text;
  }
  const prefix = `[V:${id}]`;
  return text
    .split('\n')
    .map((line) =>
      line.startsWith(prefix) ? `${prefix}${octaveUp(line.slice(prefix.length))}` : line,
    )
    .join('\n');
}

/**
 * Gives the text of each user message of a call.
 *
 * @param options The options of the call.
 * @returns The texts, in order.
 */
function userTexts(options: CallOptions): string[] {
  return options.prompt.flatMap((message) =>
    message.role === 'user'
      ? [message.content.map((part) => (part.type === 'text' ? part.text : '')).join('')]
      : [],
  );
}

/**
 * Reads the text between the two quote lines of a message.
 *
 * @param message The message.
 * @returns The quoted text.
 */
function quoted(message: string): string {
  const start = message.indexOf(`${QUOTE}\n`);
  const end = message.indexOf(`\n${QUOTE}`, start + QUOTE.length);
  return start < 0 || end < 0 ? '' : message.slice(start + QUOTE.length + 1, end);
}

/**
 * Writes the answer of the offline model to the messages of a call. The first message gives the
 * task. A repair writes the answer of the task again with no fault.
 *
 * @param options The options of the call.
 * @returns The answer: one code block with the score text.
 */
function fakeAnswer(options: CallOptions): string {
  const messages = userTexts(options);
  const task = messages[0] ?? '';
  const repair = messages.some((message) => message.startsWith(REPAIR_START));
  let text = 'X:1\n';
  if (task.startsWith(GENERATE_START)) {
    const bars = Number(/(\d+) bars/u.exec(task)?.[1] ?? '8');
    const prompt = quoted(task);
    text = fakeScore(prompt, bars, !repair && /\bbroken\b/iu.test(prompt));
  } else if (task.startsWith(EDIT_START)) {
    const block = /```abc\n([\s\S]*?)\n```/u.exec(task)?.[1] ?? '';
    text = fakeEdit(`${block}\n`);
  }
  return `\`\`\`abc\n${text}\`\`\`\n`;
}

/**
 * Makes the offline model of `PAWCHESTRA_AI_FAKE=1` (design 11.8): a `MockLanguageModelV4` of
 * `ai/test` that streams its answer in parts. The stream, the checks, and the repair run through
 * the code of production, and the local run needs no key and no network.
 *
 * @returns The model.
 */
export function fakeModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    provider: 'pawchestra-offline',
    modelId: 'offline',
    doStream: async (options) => {
      const answer = fakeAnswer(options);
      const input = userTexts(options).join('').length;
      const parts = [];
      for (let start = 0; start < answer.length; start += CHUNK_CHARS) {
        parts.push(answer.slice(start, start + CHUNK_CHARS));
      }
      return {
        stream: simulateReadableStream({
          chunkDelayInMs: CHUNK_DELAY_MS,
          chunks: [
            { type: 'text-start', id: 'text-1' },
            ...parts.map((delta) => ({ type: 'text-delta' as const, id: 'text-1', delta })),
            { type: 'text-end', id: 'text-1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: undefined },
              usage: {
                inputTokens: {
                  total: Math.ceil(input / 4),
                  noCache: Math.ceil(input / 4),
                  cacheRead: undefined,
                  cacheWrite: undefined,
                },
                outputTokens: {
                  total: Math.ceil(answer.length / 4),
                  text: Math.ceil(answer.length / 4),
                  reasoning: undefined,
                },
              },
            },
          ],
        }),
      };
    },
  });
}
