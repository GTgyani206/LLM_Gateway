# Repository Guidelines

## Project Shape

This is a backend-only LLM API Gateway SaaS. Keep changes aligned with the existing TypeScript/Hono/Prisma/Redis architecture.

- Entry points: `src/app.ts` builds the Hono app, `src/index.ts` starts the server and jobs.
- Persistent data: `prisma/schema.prisma`.
- Runtime config: `src/config/env.ts`; all env vars must be Zod validated.
- Redis key state: `src/modules/keys/key-pool.ts`.
- Provider request hot path: `src/modules/proxy/proxy.service.ts`.
- Tenant auth: `src/modules/auth`.
- Key management: `src/modules/keys`.
- Usage batching: `src/modules/usage`.
- Health checks and recovery: `src/modules/health`.

## Commands

Use npm in this repo.

```powershell
npm install
npm run dev
npm run build
npm test
npm run typecheck
npx prisma migrate dev --name <name>
docker compose -f docker/docker-compose.yml up -d postgres redis
```

## Security Rules

- Never log request bodies on `/v1/*`; prompts and completions are private.
- Never log `Authorization`, gateway tokens, passwords, provider keys, encrypted key material, IVs, or auth tags.
- Never return decrypted provider keys from any route.
- Only call `decryptApiKey` at the moment a provider request or key health probe is made.
- Clear plaintext key references immediately after use.
- Every `ApiKey`, `UsageLog`, and `Webhook` query must include `tenantId` in the `where` clause. Prefer `findFirst`, `updateMany`, and `deleteMany` with `{ id, tenantId }` for tenant-owned records.
- Do not store request or response bodies in `UsageLog`.
- Keep `.env` and other secret-bearing files unstaged.

## Implementation Notes

- Preserve OpenAI-compatible request and response shapes for `/v1/chat/completions`, `/v1/completions`, and `/v1/models`.
- Gateway-specific request fields such as `x-gateway-provider` must be stripped before forwarding upstream.
- Redis is the source of truth for live key pool state; PostgreSQL is the source of truth for tenant records, encrypted keys, and usage logs.
- On provider `429`, mark the key `RATE_LIMITED` and retry another healthy key.
- On provider `401` or `403`, mark the key `INVALID` and retry another healthy key.
- On provider `5xx` or timeout, mark the key `ERRORED` and retry another healthy key.
- Streaming responses must be passed through without buffering.
- If a lint/build failure is unrelated to touched files, call it out explicitly instead of hiding it.

## Testing Expectations

- Add or update Vitest coverage for encryption, key-pool state, and proxy retry behavior when those areas change.
- Prefer narrow unit tests for hot-path behavior and integration tests for tenant auth and end-to-end proxy flows.
- Run `npm run build` and `npm test` before handing off when dependencies and services are available.
