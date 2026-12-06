import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { LanguageModel } from 'ai';
import { createGateway } from 'ai';

import type { AiProvider } from '@pawchestra/core/contract/api.ts';
import { AI_PROVIDERS } from '@pawchestra/core/contract/api.ts';
import type { AiKeySource } from '../db/schema.ts';
import type { ServerEnv } from '../env.ts';
import { SERVER_MODEL, USER_MODEL } from './models.ts';

/** The key, the service, and the model of one AI request. */
export interface KeyChoice {
  /** Whose key the request uses. */
  readonly source: AiKeySource;
  /** The AI service. */
  readonly provider: AiProvider;
  /** The API key, or `null` for the offline model. */
  readonly key: string | null;
  /** The model id. */
  readonly modelId: string;
}

/** The service and the model that a request asks for. */
export interface ModelRequest {
  /** The service of a key of the user. */
  readonly provider?: AiProvider | undefined;
  /** A model id of `AI_MODELS`. */
  readonly model?: string | undefined;
}

/**
 * Gives the AI key of the server for a service: the key of that service, else the other key.
 *
 * @param env The settings of the server.
 * @param wanted The service that the request asks for, or `undefined`.
 * @returns The service and the key, or `null` with no key of the server.
 */
function serverKey(
  env: ServerEnv,
  wanted: AiProvider | undefined,
): { provider: AiProvider; key: string } | null {
  const keys: Record<AiProvider, string | null> = {
    gateway: env.aiGatewayKey,
    openrouter: env.openRouterKey,
  };
  const order = wanted ? [wanted, ...AI_PROVIDERS.filter((p) => p !== wanted)] : AI_PROVIDERS;
  for (const provider of order) {
    const key = keys[provider];
    if (key !== null) {
      return { provider, key };
    }
  }
  return null;
}

/**
 * Selects the key of an AI request (design 11.8): the key of the user for the service of the
 * request, else the other key of the user. With no key of the user, the key of the server while
 * the free limit lasts, and else the offline model of the local run.
 *
 * @param env The settings of the server.
 * @param userKeys The decrypted keys of the user.
 * @param request The service and the model that the request asks for.
 * @param freeLeft The free requests that remain today for the user.
 * @returns The choice, `'limit'` when only the free limit stops the request, or `null` with no
 *   key.
 */
export function chooseKey(
  env: ServerEnv,
  userKeys: ReadonlyMap<AiProvider, string>,
  request: ModelRequest,
  freeLeft: number,
): KeyChoice | 'limit' | null {
  const wanted = request.provider;
  const order = wanted ? [wanted, ...AI_PROVIDERS.filter((p) => p !== wanted)] : AI_PROVIDERS;
  for (const provider of order) {
    const key = userKeys.get(provider);
    if (key !== undefined) {
      return { source: 'user', provider, key, modelId: request.model ?? USER_MODEL };
    }
  }

  const server = serverKey(env, wanted);
  if (!server && !env.aiFake) {
    return null;
  }
  if (freeLeft <= 0) {
    return 'limit';
  }
  if (server) {
    return { source: 'server', ...server, modelId: SERVER_MODEL };
  }
  return { source: 'fake', provider: wanted ?? 'gateway', key: null, modelId: SERVER_MODEL };
}

/**
 * Makes the model of a request (design 11.8): `createGateway()` of `ai` or `createOpenRouter()`
 * of `@openrouter/ai-sdk-provider` with the key of the choice. `PAWCHESTRA_AI_FAKE=1` gives the
 * offline model for each key, and its module loads only then.
 *
 * @param env The settings of the server.
 * @param choice The key, the service, and the model.
 * @returns The model.
 */
export async function modelFor(env: ServerEnv, choice: KeyChoice): Promise<LanguageModel> {
  if (env.aiFake || choice.key === null) {
    const { fakeModel } = await import('./fake.ts');
    return fakeModel();
  }
  if (choice.provider === 'gateway') {
    return createGateway({ apiKey: choice.key })(choice.modelId);
  }
  return createOpenRouter({ apiKey: choice.key })(choice.modelId);
}
