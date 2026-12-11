import type { EditScope, Problem } from '@pawchestra/core/contract/api.ts';
import { SCORE_GUIDE } from '@pawchestra/core/notation/guide.ts';

/** The instruction text of each call of the model (design 11.8, 12.4). */
export const SCORE_PROMPT = `You write orchestral music as a score text in ABC 2.1 notation, in the strict profile below. The app plays the text with an orchestra of animals.

Answer with one code block that starts with \`\`\`abc and holds the full score text. Write no other text.

${SCORE_GUIDE.header}

${SCORE_GUIDE.body}

${SCORE_GUIDE.instruments}

Example of a full score text of 8 bars:
\`\`\`abc
${SCORE_GUIDE.example}
\`\`\``;

/** The offline model reads these three start phrases. */
export const GENERATE_START = 'Write a new score of';

export const EDIT_START = 'Change this score text.';

export const REPAIR_START = 'The score text of your answer has';

export const QUOTE = '"""';

/** Writes the user message of a new score (design 11.8). */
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

/** Writes the user message of a change (design 11.8). */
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

/** Writes the user message of a repair (design 11.8). */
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

export function answerText(answer: string): string {
  const fence = /```[a-z]*\n([\s\S]*?)(?:```|$)/u.exec(answer);
  return `${(fence?.[1] ?? answer).trim()}\n`;
}
