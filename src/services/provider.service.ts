import type { Provider } from '@prisma/client';

export interface ProviderConfig {
  name: string;
  chatCompletionsUrl: string;
  completionsUrl: string;
  modelsUrl: string;
  defaultModel: string;
}

const PROVIDERS: Record<Provider, ProviderConfig> = {
  GROQ: {
    name: 'Groq',
    chatCompletionsUrl: 'https://api.groq.com/openai/v1/chat/completions',
    completionsUrl: 'https://api.groq.com/openai/v1/completions',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    defaultModel: 'llama3-8b-8192',
  },
  OPENAI: {
    name: 'OpenAI',
    chatCompletionsUrl: 'https://api.openai.com/v1/chat/completions',
    completionsUrl: 'https://api.openai.com/v1/completions',
    modelsUrl: 'https://api.openai.com/v1/models',
    defaultModel: 'gpt-4o-mini',
  },
  ANTHROPIC: {
    name: 'Anthropic',
    chatCompletionsUrl: 'https://api.anthropic.com/v1/messages',
    completionsUrl: 'https://api.anthropic.com/v1/messages',
    modelsUrl: 'https://api.anthropic.com/v1/models',
    defaultModel: 'claude-haiku-4-5-20251001',
  },
  MISTRAL: {
    name: 'Mistral',
    chatCompletionsUrl: 'https://api.mistral.ai/v1/chat/completions',
    completionsUrl: 'https://api.mistral.ai/v1/completions',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    defaultModel: 'mistral-small-latest',
  },
};

export function getProviderConfig(provider: Provider | string): ProviderConfig {
  const normalized = provider.toUpperCase() as Provider;
  const config = PROVIDERS[normalized];
  if (!config) throw new Error(`Unknown provider: ${provider}`);
  return config;
}

export function getSupportedProviders(): Provider[] {
  return Object.keys(PROVIDERS) as Provider[];
}
