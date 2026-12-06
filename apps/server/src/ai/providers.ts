import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { LanguageModel } from 'ai';
import { createGateway } from 'ai';

import type { AiProvider } from '@pawchestra/core/contract/api.ts';
import { AI_PROVIDERS } from '@pawchestra/core/contract/api.ts';
import type { AiKeySource } from '../db/schema.ts';
import type { ServerEnv } from '../env.ts';
import { SERVER_MODEL, USER_MODEL } from './models.ts';

export interface KeyChoice {
  readonly source: AiKeySource;
  readonly provider: AiProvider;
  /** `null` for the offline model. */
  readonly key: string | null;
  readonly modelId: string;
}

export interface ModelRequest {
  readonly provider?: AiProvider | undefined;
  readonly model?: string | undefined;
}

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
 * Selects the key of an AI request (design 11.8). Gives `'limit'` when only the free limit stops
 * the request, or `null` with no key.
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
 * Makes the model of a request (design 11.8). `PAWCHESTRA_AI_FAKE=1` gives the offline model,
 * and its module loads only then.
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
