import type { AiModelInfo } from '@pawchestra/core/contract/api.ts';

/** The default model with a key of the user (design 11.8). */
export const USER_MODEL = 'anthropic/claude-sonnet-5.5';

/** The model of each request with the key of the server: the lowest price of the list. */
export const SERVER_MODEL = 'anthropic/claude-haiku-5.5';

/**
 * The models that the page offers with a key of the user (design 11.8). The Vercel AI Gateway and
 * OpenRouter use the same ids, so one list serves both services.
 */
export const AI_MODELS: readonly AiModelInfo[] = [
  { id: USER_MODEL, label: 'Claude Sonnet 5.5' },
  { id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5' },
  { id: SERVER_MODEL, label: 'Claude Haiku 5.5' },
  { id: 'openai/gpt-6-luna', label: 'GPT-6 Luna' },
  { id: 'google/gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
];

/**
 * Tells if a text is the id of a model of {@link AI_MODELS}.
 *
 * @param id The text of the request.
 * @returns True for a model id of the list.
 */
export function isModelId(id: string): boolean {
  return AI_MODELS.some((model) => model.id === id);
}
