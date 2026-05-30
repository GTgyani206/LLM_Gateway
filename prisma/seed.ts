import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const builtInProviders = [
  {
    slug: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    authStrategy: { type: 'bearer_header' },
    rateLimitCodes: [429],
    exhaustedCodes: [402],
    invalidKeyCodes: [401, 403],
    healthCheckPath: '/models',
    keyPattern: '^gsk_',
    isBuiltIn: true,
  },
  {
    slug: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    authStrategy: { type: 'bearer_header' },
    rateLimitCodes: [429],
    exhaustedCodes: [402],
    invalidKeyCodes: [401, 403],
    healthCheckPath: '/models',
    keyPattern: '^sk-(?!ant)',
    isBuiltIn: true,
  },
  {
    slug: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    authStrategy: { type: 'api_key_header', headerName: 'x-api-key' },
    rateLimitCodes: [429],
    exhaustedCodes: [402],
    invalidKeyCodes: [401, 403],
    healthCheckPath: '/models',
    keyPattern: '^sk-ant-',
    isBuiltIn: true,
  },
  {
    slug: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    authStrategy: { type: 'bearer_header' },
    rateLimitCodes: [429],
    exhaustedCodes: [402],
    invalidKeyCodes: [401, 403],
    healthCheckPath: '/models',
    keyPattern: null,
    isBuiltIn: true,
  },
];

async function main(): Promise<void> {
  for (const provider of builtInProviders) {
    const existing = await prisma.providerConfig.findFirst({
      where: { isBuiltIn: true, slug: provider.slug },
    });

    if (existing) {
      await prisma.providerConfig.update({
        where: { id: existing.id },
        data: provider,
      });
      console.log(`Updated built-in provider: ${provider.slug}`);
    } else {
      await prisma.providerConfig.create({
        data: { ...provider, tenantId: null },
      });
      console.log(`Created built-in provider: ${provider.slug}`);
    }
  }

  console.log(`Seeded ${builtInProviders.length} built-in providers.`);
}
main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
