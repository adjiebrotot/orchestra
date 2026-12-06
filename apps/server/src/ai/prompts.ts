import type { EditScope, Problem } from '@pawchestra/core/contract/api.ts';
import { SCORE_GUIDE } from '@pawchestra/core/notation/guide.ts';

/**
 * The instruction text of each call of the model (design 11.8): the task, and the parts of
 * `SCORE_GUIDE` (design 12.4): the rules of the profile of design 11.2, the instruments, and the
 * example.
 */
export const SCORE_PROMPT = `You write orchestral music as a score text in ABC 2.1 notation, in the strict profile below. The app plays the text with an orchestra of animals.

Answer with one code block that starts with \`\`\`abc and holds the full score text. Write no other text.

${SCORE_GUIDE.header}

${SCORE_GUIDE.body}

${SCORE_GUIDE.instruments}

Example of a full score text of 8 bars:
\`\`\`abc
${SCORE_GUIDE.example}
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
