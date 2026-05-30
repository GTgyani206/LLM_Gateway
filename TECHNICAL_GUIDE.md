# LLM Gateway Technical Guide

This document is the deep technical companion to `README.md`. It explains how this backend works, what the terms mean, how to run it locally, and how to distribute it without leaking secrets or breaking the runtime assumptions.

## 1. What This Project Is

LLM Gateway is a backend-only SaaS gateway for routing client requests to LLM providers.

Client applications call this gateway using OpenAI-style endpoints:

- `POST /v1/chat/completions`
- `POST /v1/completions`
- `GET /v1/models`

The gateway then authenticates the tenant, selects one of that tenant's provider API keys, decrypts the key just in time, forwards the request upstream, retries with another key when appropriate, records usage metadata, and returns the provider response.

The main design goal is to let tenants use one gateway token while the server privately manages provider keys, failover, usage tracking, and operational health.

## 2. Important Terms

**Gateway**

The service in this repository. It sits between client apps and model providers such as Groq, OpenAI, Mistral, or Anthropic.

**Tenant**

A customer or workspace. Each tenant has its own login, plan, gateway token, provider keys, and usage logs. Tenant data must not leak across tenants.

**Gateway token**

A JWT issued by this service after tenant registration or login. Clients send it as:

```http
Authorization: Bearer <gateway_token>
```

The token identifies the tenant. It is not the same as a provider API key.

**Provider API key**

An upstream key from Groq, OpenAI, Mistral, or another provider. These keys are submitted through `/api/keys`, encrypted before storage, and never returned decrypted.

**Provider**

The upstream LLM vendor. The current Prisma enum supports:

- `GROQ`
- `OPENAI`
- `ANTHROPIC`
- `MISTRAL`

The client-facing API is OpenAI-compatible, but provider compatibility depends on the upstream API. Groq and OpenAI fit this shape naturally. Mistral is close for chat/completions. Anthropic usually needs a request/response adapter because its native Messages API is not exactly OpenAI-shaped.

**OpenAI-compatible**

The gateway accepts common OpenAI request and response shapes so existing clients can point their `baseURL` at this gateway. It does not mean every upstream provider has identical native semantics.

**Hono**

The HTTP framework used to build routes and middleware. `src/app.ts` creates the Hono app and mounts each route module.

**Prisma**

The database ORM. It owns the PostgreSQL schema, migrations, and typed database client.

**PostgreSQL**

The persistent source of truth for tenants, encrypted keys, usage logs, and webhooks.

**Redis**

The live state store for volatile routing state: key pool order, temporary rate-limit state, login attempt counters, and tenant request rate limits.

**Key pool**

The Redis-backed set of usable provider keys for a tenant. The pool tracks which key was least recently used and which keys are temporarily unavailable.

**LRU**

Least recently used. In this gateway, Redis sorted sets are used so the least recently used healthy key is picked first. This spreads traffic across keys.

**AES-256-GCM**

The encryption mode used for provider API keys. It provides confidentiality and an authentication tag that detects tampering.

**IV**

Initialization vector. For AES-GCM, the service generates a new random 12-byte IV for each encrypted key.

**Auth tag**

The AES-GCM authentication tag. If encrypted key material is modified, decryption fails.

**JTI**

JWT ID. The gateway stores the active token JTI on the tenant record. Logging out or logging in again changes the JTI, invalidating older tokens.

**Usage log**

A database row with metadata about a gateway request: tenant, key id, provider, model, token counts when available, status code, latency, streaming flag, and timestamp. The gateway does not store prompt or completion bodies.

**Streaming passthrough**

For streaming responses, the gateway returns the upstream stream directly instead of buffering the whole response.

## 3. Repository Map

```text
src/
  app.ts                         Builds the Hono app and mounts routes.
  index.ts                       Starts the HTTP server and background jobs.
  config/
    env.ts                       Zod-validated runtime environment.
    constants.ts                 Plan limits and static constants.
  db/
    client.ts                    Prisma singleton.
    redis.ts                     Redis singleton.
  middleware/
    error.middleware.ts          Standard JSON error responses.
    logging.middleware.ts        Request id and sanitized request logs.
    rate-limit.middleware.ts     Tenant RPM limiter for /v1 routes.
    security.middleware.ts       Basic security headers.
  modules/
    auth/                        Tenant register/login/logout/me.
    tenant/                      Tenant profile helpers.
    keys/                        Provider key CRUD and Redis key pool.
    proxy/                       OpenAI-compatible provider forwarding.
    usage/                       Usage buffering, flushing, summaries.
    health/                      Basic/detailed health and key recovery.
    ui/                          Built-in HTML management console.
  services/
    encryption.service.ts        AES-256-GCM provider key encryption.
    provider.service.ts          Provider endpoint registry.
  utils/
    errors.ts                    GatewayError types.
    logger.ts                    Pino logger and redaction helpers.
prisma/
  schema.prisma                  Database model.
  migrations/                    SQL migrations.
docker/
  Dockerfile                     Production image build.
  docker-compose.yml             App, PostgreSQL, Redis local stack.
tests/
  unit/                          Vitest unit tests.
```

## 4. Runtime Architecture

At runtime there are four important parts:

1. Node.js process running the Hono gateway.
2. PostgreSQL database for durable data.
3. Redis server for fast volatile coordination.
4. Upstream LLM providers.

Typical flow:

```text
Client app
  -> LLM Gateway /v1/chat/completions
  -> auth middleware validates gateway JWT
  -> rate limit middleware checks tenant RPM in Redis
  -> proxy service loads encrypted tenant keys from PostgreSQL
  -> key pool picks least recently used healthy key from Redis
  -> encryption service decrypts provider key in memory
  -> fetch sends request to provider
  -> response is streamed or passed back
  -> usage metadata is buffered and later flushed to PostgreSQL
```

The gateway keeps provider keys hidden from clients. The only credential a client needs is the gateway token.

## 5. Application Startup

`src/index.ts` is the process entry point.

Startup sequence:

1. `getEnv()` validates all required environment variables using Zod.
2. `createApp()` builds the Hono route tree.
3. `serve()` starts the Node HTTP server.
4. After the server starts, `startHealthMonitor()` starts the key recovery cron job.
5. `startUsageFlushJob()` starts the usage buffer flush interval.

If required env vars are missing or invalid, startup fails immediately.

## 6. Environment Variables

Defined in `src/config/env.ts`:

| Variable | Required | Meaning |
| --- | --- | --- |
| `NODE_ENV` | No | `development`, `test`, or `production`. Defaults to `development`. |
| `PORT` | No | HTTP port. Defaults to `3000`. |
| `DATABASE_URL` | Yes | PostgreSQL connection URL used by Prisma. |
| `REDIS_URL` | Yes | Redis connection URL used by ioredis. |
| `JWT_SECRET` | Yes | At least 64 characters. Used to sign gateway tokens. |
| `JWT_EXPIRY` | No | JWT lifetime. Defaults to `30d`. |
| `ENCRYPTION_MASTER_KEY` | Yes | Exactly 64 hex characters, which is 32 bytes for AES-256. |
| `ADMIN_SECRET` | Yes | At least 32 characters. Required for `/health/detailed`. |
| `ALLOWED_ORIGINS` | No | Comma-separated API CORS origins, or `*`. |
| `MAX_RETRY_ATTEMPTS` | No | Max provider-key attempts per proxied request. |
| `REQUEST_TIMEOUT_MS` | No | Upstream provider timeout. |
| `HEALTH_CHECK_INTERVAL_MS` | No | Present in env, but the current cron schedule is hard-coded to every 2 minutes. |
| `DEFAULT_RATE_LIMIT_RPM` | No | Per-tenant request limit per minute on `/v1/*`. |
| `RATE_LIMIT_COOLDOWN_SECONDS` | No | Cooldown for provider keys after 429. |

Generate local secrets with:

```powershell
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Use the 64-byte output for `JWT_SECRET`, one 32-byte output for `ENCRYPTION_MASTER_KEY`, and another 32-byte output for `ADMIN_SECRET`.

## 7. Database Model

The schema lives in `prisma/schema.prisma`.

### Tenant

Represents a customer/workspace.

Important fields:

- `id`: tenant id.
- `email`: unique login email.
- `name`: display name.
- `passwordHash`: bcrypt password hash.
- `gatewayToken`: currently issued JWT string.
- `gatewayTokenJti`: active JWT id. Used to invalidate older tokens.
- `plan`: `HOBBY`, `BUILDER`, `SCALE`, or `ENTERPRISE`.
- `isActive`: blocks access when false.

### ApiKey

Represents one encrypted upstream provider key.

Important fields:

- `tenantId`: owner tenant.
- `label`: tenant-visible name, unique per tenant.
- `provider`: provider enum.
- `encryptedValue`: encrypted provider key.
- `keyIv`: AES-GCM IV.
- `keyTag`: AES-GCM auth tag.
- `keyHint`: last four characters for display, for example `...abcd`.
- `status`: `HEALTHY`, `RATE_LIMITED`, `INVALID`, `ERRORED`, or `EXHAUSTED`.
- `isEnabled`: tenant-controlled on/off switch.
- counters: `totalRequests`, `totalErrors`, `totalTokensUsed`.

### UsageLog

Represents request metadata.

Important fields:

- `tenantId`
- `apiKeyId`
- `provider`
- `model`
- `promptTokens`
- `completionTokens`
- `totalTokens`
- `statusCode`
- `latencyMs`
- `isStreaming`

Prompt bodies and completion bodies are not stored.

### Webhook

Schema support exists for tenant-owned webhooks, but no webhook delivery route/service is currently implemented.

## 8. Authentication Flow

### Register

Route:

```http
POST /api/auth/register
```

Payload:

```json
{
  "email": "user@example.com",
  "password": "min8chars",
  "name": "Acme Corp"
}
```

What happens:

1. Zod validates email, password, and name.
2. Email is lowercased.
3. Existing tenant email is rejected.
4. Password is hashed with bcrypt.
5. A tenant id and token JTI are generated.
6. A JWT gateway token is signed with `JWT_SECRET`.
7. Tenant is inserted into PostgreSQL.
8. Public tenant data and the gateway token are returned.

### Login

Route:

```http
POST /api/auth/login
```

What happens:

1. Login attempts are rate-limited by IP in Redis for 15 minutes.
2. Tenant is looked up by email.
3. Password is checked with bcrypt.
4. A new JTI and JWT are issued.
5. Tenant `gatewayToken` and `gatewayTokenJti` are updated.
6. Failed attempt counter is cleared.

### Auth middleware

Used by management routes and `/v1/*`.

It verifies:

- `Authorization` header exists and starts with `Bearer `.
- JWT signature is valid.
- JWT is not expired.
- JWT has `sub` and `jti`.
- Tenant exists and is active.
- Token JTI matches the currently stored tenant JTI.

Then it sets:

- `tenantId`
- `tenantPlan`

on the Hono context.

## 9. Key Management Flow

Routes:

```http
GET    /api/keys
POST   /api/keys
PATCH  /api/keys/:id
DELETE /api/keys/:id
GET    /api/keys/:id/stats
```

### Adding a provider key

Payload:

```json
{
  "label": "groq-key-01",
  "provider": "GROQ",
  "value": "gsk_xxx"
}
```

What happens:

1. Plan limit is checked:
   - `HOBBY`: 10 keys
   - `BUILDER`: 100 keys
   - `SCALE`: unlimited
   - `ENTERPRISE`: unlimited
2. Provider key is encrypted with AES-256-GCM.
3. Only encrypted value, IV, auth tag, and hint are stored.
4. Key is initialized as `HEALTHY` in the Redis key pool.
5. Response returns metadata only. It does not return the raw key.

### Updating a key

Current supported updates:

- `label`
- `isEnabled`

The update uses `updateMany` with both `id` and `tenantId`, which prevents cross-tenant mutation.

### Deleting a key

Deletion removes the PostgreSQL row and removes related Redis pool entries.

## 10. Redis Key Pool Internals

Implemented in `src/modules/keys/key-pool.ts`.

Redis key prefix:

```text
gateway:pool:<tenantId>:<keyId>
```

Tracked keys:

```text
gateway:pool:<tenantId>:<keyId>:status
gateway:pool:<tenantId>:<keyId>:last_used
gateway:pool:<tenantId>:<keyId>:cooldown
gateway:pool:<tenantId>:lru_queue
```

The LRU queue is a Redis sorted set:

- member: provider key id
- score: last used timestamp

Selection behavior:

1. Load tenant key ids from PostgreSQL.
2. Initialize missing Redis entries as `HEALTHY`.
3. Read the sorted set from oldest to newest.
4. Return the first key whose Redis status is `HEALTHY`.

Status behavior:

- `HEALTHY`: eligible for traffic.
- `RATE_LIMITED`: excluded until cooldown/recovery.
- `INVALID`: excluded until manually fixed or replaced.
- `ERRORED`: temporarily excluded for provider/server/timeout failures.
- `EXHAUSTED`: enum exists, but current code does not actively set it.

## 11. Proxy Request Flow

Routes:

```http
POST /v1/chat/completions
POST /v1/completions
GET  /v1/models
```

All `/v1/*` routes use:

1. `authMiddleware`
2. `rateLimitMiddleware`

### Provider selection

For completions:

```json
{
  "model": "llama3-8b-8192",
  "messages": [{ "role": "user", "content": "Hello" }],
  "x-gateway-provider": "GROQ"
}
```

`x-gateway-provider` is a gateway-only field. The route reads it, defaults to `GROQ`, and strips it before forwarding upstream.

For models:

```http
GET /v1/models?provider=GROQ
```

### Forwarding

`proxyRequest()` does the hot-path work:

1. Load enabled, non-invalid tenant keys for the selected provider.
2. Initialize key ids in Redis.
3. Limit attempts to `min(MAX_RETRY_ATTEMPTS, keys.length)`.
4. Ask Redis for the next healthy least recently used key.
5. Decrypt the provider key.
6. Mark the key used in Redis.
7. `fetch()` the upstream provider endpoint with `Authorization: Bearer <provider_key>`.
8. Clear the plaintext key variable after the request is started.
9. Return the successful upstream response or classify failure and retry.

### Retry and failure rules

Provider response handling:

| Upstream result | Gateway action |
| --- | --- |
| `2xx` | Mark key `HEALTHY`, return response. |
| `429` | Mark key `RATE_LIMITED`, set cooldown, try another key. |
| `401` or `403` | Mark key `INVALID`, try another key. |
| `5xx` | Mark key `ERRORED`, try another key. |
| timeout | Mark key `ERRORED`, return/try another key. |
| other non-2xx | Return provider response as-is. |

If all attempts fail, the gateway returns:

```json
{
  "error": {
    "code": "MAX_RETRIES_EXCEEDED",
    "message": "Request failed after maximum retry attempts.",
    "type": "gateway_error"
  }
}
```

### Streaming

If `stream: true`, the route calls `streamPassthrough()`.

Streaming behavior:

- Response body is not buffered.
- Headers are adjusted for event-stream passthrough.
- Usage is still recorded, but token counts are zero because the gateway does not parse the streaming body.

## 12. Usage Tracking

Implemented in `src/modules/usage/usage.service.ts`.

Recording is asynchronous:

1. Proxy route calls `recordUsage()`.
2. For non-streaming responses, it clones the upstream response and tries to read `usage.prompt_tokens`, `usage.completion_tokens`, and `usage.total_tokens`.
3. Usage rows are pushed into an in-memory buffer.
4. Every 30 seconds, `flushUsageBuffer()` writes up to 1000 rows with Prisma `createMany`.
5. Token totals are added back to `ApiKey.totalTokensUsed` with tenant-scoped `updateMany`.

Important limitation:

The usage buffer is in memory. If the process exits before flushing, recent usage rows can be lost. For production-grade billing, replace this with a durable queue or write-through path.

Usage summary route:

```http
GET /api/usage?from=2026-05-01&to=2026-05-31
```

It returns:

- total request count
- total tokens
- total errors
- daily time series

## 13. Health and Recovery

Routes:

```http
GET /health
GET /health/detailed
```

`/health` is public and returns basic status.

`/health/detailed` requires:

```http
X-Admin-Secret: <ADMIN_SECRET>
```

It checks:

- PostgreSQL with `SELECT 1`
- Redis with `PING`
- process uptime
- hard-coded app version

### Key recovery job

`startHealthMonitor()` schedules a cron job every 2 minutes.

It scans keys with database status:

- `RATE_LIMITED`
- `ERRORED`

For each candidate:

1. Check Redis cooldown.
2. Decrypt provider key.
3. Call provider models endpoint with a 5 second timeout.
4. If healthy, mark Redis and PostgreSQL status as `HEALTHY`.

Invalid keys are not automatically recovered.

## 14. Logging and Security

Logging uses Pino.

The logger redacts fields containing:

- key
- apikey
- token
- password
- secret
- authorization
- encryptedvalue
- keyiv
- keytag

The request logger records:

- request id
- method
- path
- status
- latency
- tenant id when available

It does not log request bodies.

Security rules that matter most:

- Never log prompts, completions, provider keys, tokens, passwords, IVs, auth tags, or encrypted key material.
- Never return decrypted provider keys.
- Decrypt provider keys only in proxy and health-check paths.
- Scope tenant-owned database operations by `tenantId`.
- Do not store prompt/response bodies in `UsageLog`.
- Do not distribute `.env`.

## 15. Local Development Startup

### Prerequisites

- Node.js 20 or newer
- npm
- Docker Desktop, if using the included PostgreSQL and Redis services

### Install dependencies

```powershell
npm install
```

### Create local environment

```powershell
Copy-Item .env.example .env
```

Edit `.env` and replace the secret values.

For local Docker services, use:

```env
DATABASE_URL=postgresql://gateway:gateway@localhost:5432/llm_gateway
REDIS_URL=redis://localhost:6379
```

### Start PostgreSQL and Redis

```powershell
docker compose -f docker/docker-compose.yml up -d postgres redis
```

### Apply database migrations

```powershell
npx prisma migrate dev --name init
```

If the migration already exists and the DB is empty, Prisma may simply apply existing migrations.

### Run development server

```powershell
npm run dev
```

Open:

```text
http://localhost:3000/
```

Basic health:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

Detailed health:

```powershell
Invoke-RestMethod http://localhost:3000/health/detailed `
  -Headers @{ "X-Admin-Secret" = "<ADMIN_SECRET>" }
```

## 16. API Walkthrough

### Register a tenant

```powershell
$register = Invoke-RestMethod http://localhost:3000/api/auth/register `
  -Method Post `
  -ContentType "application/json" `
  -Body '{"email":"user@example.com","password":"min8chars","name":"Acme Corp"}'

$token = $register.gatewayToken
```

### Add a provider key

```powershell
Invoke-RestMethod http://localhost:3000/api/keys `
  -Method Post `
  -Headers @{ Authorization = "Bearer $token" } `
  -ContentType "application/json" `
  -Body '{"label":"groq-key-01","provider":"GROQ","value":"gsk_xxx"}'
```

### List keys

```powershell
Invoke-RestMethod http://localhost:3000/api/keys `
  -Headers @{ Authorization = "Bearer $token" }
```

### Proxy a chat completion

```powershell
Invoke-RestMethod http://localhost:3000/v1/chat/completions `
  -Method Post `
  -Headers @{ Authorization = "Bearer $token" } `
  -ContentType "application/json" `
  -Body '{"model":"llama3-8b-8192","messages":[{"role":"user","content":"Hello"}],"x-gateway-provider":"GROQ"}'
```

### Get usage summary

```powershell
Invoke-RestMethod http://localhost:3000/api/usage `
  -Headers @{ Authorization = "Bearer $token" }
```

## 17. Build and Test

Typecheck:

```powershell
npm run typecheck
```

Build:

```powershell
npm run build
```

The build script:

1. Removes `dist`.
2. Runs `prisma generate`.
3. Compiles `src/**/*.ts` through `tsconfig.build.json`.

Tests:

```powershell
npm test
```

Coverage:

```powershell
npm run test:coverage
```

Current test coverage focuses on:

- AES-GCM encryption and tamper detection.
- Redis key pool behavior.
- App health route and dashboard route.

## 18. Production Deployment

Use Docker as the primary distribution artifact.

### Build image

```powershell
docker build -f docker/Dockerfile -t llm-gateway:1.0.0 .
```

### Run with external PostgreSQL and Redis

```powershell
docker run -p 3000:3000 `
  --env NODE_ENV=production `
  --env PORT=3000 `
  --env DATABASE_URL="postgresql://user:pass@host:5432/llm_gateway" `
  --env REDIS_URL="redis://host:6379" `
  --env JWT_SECRET="<64+ char secret>" `
  --env ENCRYPTION_MASTER_KEY="<64 hex chars>" `
  --env ADMIN_SECRET="<32+ char secret>" `
  --env ALLOWED_ORIGINS="https://your-app.example" `
  llm-gateway:1.0.0
```

The Docker command in the image runs:

```sh
npx prisma migrate deploy && node dist/index.js
```

That means the container applies existing Prisma migrations before starting.

### Production checklist

- Use managed PostgreSQL with automated backups.
- Use managed Redis with persistence or acceptable volatile-state loss.
- Run behind HTTPS.
- Put a reverse proxy or load balancer in front of the app.
- Set `NODE_ENV=production`.
- Set strict `ALLOWED_ORIGINS`.
- Store secrets in the host platform secret manager.
- Rotate any secret that was ever committed, shared, or pasted into a ticket.
- Run `npm run build`, `npm run typecheck`, and `npm test` before publishing.
- Run `npx prisma migrate deploy` during deployment, not `migrate dev`.
- Keep `ENCRYPTION_MASTER_KEY` stable. If it changes without re-encrypting data, stored provider keys cannot be decrypted.

## 19. How to Distribute This Project

There are three practical distribution models.

### Option A: Hosted SaaS

You deploy one gateway and sell access to tenants.

Best when:

- You want central billing.
- You want to manage uptime and provider routing.
- Users should not run infrastructure.

Distribution steps:

1. Host PostgreSQL, Redis, and the app.
2. Put the app behind a domain such as `https://gateway.example.com`.
3. Add tenant signup/login or invite workflow.
4. Give each tenant their gateway token.
5. Tell clients to use this gateway as the OpenAI-compatible base URL.

### Option B: Private Docker Image

You ship the backend to customers who run it themselves.

Best when:

- Customers need their own infrastructure.
- Provider keys and usage data must stay in their environment.
- You want a repeatable installation package.

Distribution steps:

1. Build and tag the image.
2. Push it to a private registry.
3. Provide `docker-compose.yml` or Helm/Kubernetes manifests.
4. Provide `.env.example`, not `.env`.
5. Document required PostgreSQL and Redis versions.
6. Document backup and restore for PostgreSQL.

### Option C: Source Distribution

You share the repository directly.

Best when:

- The customer or team will modify the gateway.
- You want contributors to inspect code and run tests.

Distribution steps:

1. Remove local secrets.
2. Confirm `.env` is ignored.
3. Keep `.env.example` generic.
4. Include migrations.
5. Include this technical guide.
6. Run:

```powershell
npm run build
npm run typecheck
npm test
```

Do not distribute `node_modules`, `dist`, `.env`, logs, coverage, or local database volumes.

## 20. OpenAI-Compatible Client Configuration

Many OpenAI-compatible SDKs support a custom base URL.

Conceptually:

```text
baseURL = https://your-gateway.example.com/v1
apiKey  = <gateway_token>
```

The client sends the gateway token where it would normally send an OpenAI API key. The gateway token authenticates the tenant. The gateway then selects the real provider key privately.

Example request:

```http
POST /v1/chat/completions
Authorization: Bearer <gateway_token>
Content-Type: application/json

{
  "model": "llama3-8b-8192",
  "messages": [
    { "role": "user", "content": "Hello" }
  ],
  "x-gateway-provider": "GROQ"
}
```

The gateway strips `x-gateway-provider` before forwarding upstream.

## 21. Scaling Notes

Multiple app instances can run at the same time if they share PostgreSQL and Redis.

What scales safely:

- Auth verification.
- Key pool state, because it is in Redis.
- Tenant rate limiting, because it is in Redis.
- Database persistence.

Things to improve before serious billing scale:

- Usage buffer is process-local. Use a durable queue if usage records must never be lost.
- Background health monitor runs in every app instance. Use a singleton scheduler, distributed lock, or separate worker if duplicate checks become noisy.
- `gatewayToken` is stored in the Tenant table; for many active tokens per tenant, introduce a token/session table.
- `HEALTH_CHECK_INTERVAL_MS` env var is not currently wired into the cron schedule.

## 22. Provider Adapter Notes

Current provider forwarding is intentionally thin:

- It sends JSON bodies mostly unchanged.
- It uses bearer authorization.
- It assumes the selected provider can understand the forwarded shape.

This is fine for OpenAI-compatible upstream APIs.

For providers with different semantics, add adapter logic before production use:

- Anthropic native Messages API uses different headers and body shape.
- Token usage fields may differ by provider.
- Streaming event formats can differ.
- Model names are provider-specific.

A clean future design would add:

```text
ProviderAdapter
  normalizeRequest()
  buildHeaders()
  getEndpoint()
  normalizeResponse()
  extractUsage()
  classifyError()
```

## 23. Operational Failure Modes

Common cases:

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Startup exits with env errors | Missing or invalid `.env` | Check `src/config/env.ts` requirements. |
| Prisma validation fails | `DATABASE_URL` missing | Set `DATABASE_URL` before running Prisma. |
| `/v1/*` returns 401 | Missing/expired/invalid gateway token | Login/register again. |
| `/v1/*` returns 429 | Tenant RPM limit exceeded | Raise `DEFAULT_RATE_LIMIT_RPM` or slow client traffic. |
| `NO_KEYS_AVAILABLE` | Tenant has no enabled keys for provider | Add a provider key. |
| `POOL_EXHAUSTED` | Redis says all keys are unavailable | Wait for cooldown or fix keys. |
| `MAX_RETRIES_EXCEEDED` | All retryable provider attempts failed | Check provider status and key health. |
| Stored keys cannot decrypt | Wrong `ENCRYPTION_MASTER_KEY` | Restore correct key or run planned key rotation. |

## 24. What Is Already Good

- Runtime env validation is fail-fast.
- Provider keys are encrypted at rest.
- Raw provider keys are never returned.
- Tenant-owned key and usage queries are scoped by `tenantId`.
- Redis handles hot-path key pool state.
- Streaming responses are passed through without full buffering.
- Management and proxy route groups are separated.
- Docker build produces a runtime image using compiled `dist`.

## 25. What Should Be Improved Next

Recommended next engineering work:

1. Add provider adapters, especially before using Anthropic in production.
2. Make usage logging durable with a queue or direct transactional writes.
3. Add integration tests for `/api/auth`, `/api/keys`, and `/v1/chat/completions`.
4. Add a distributed lock for the health monitor in multi-instance deployments.
5. Add admin tooling for tenant deactivation, plan changes, and key recovery.
6. Add key rotation scripts for `ENCRYPTION_MASTER_KEY`.
7. Wire `HEALTH_CHECK_INTERVAL_MS` into the recovery scheduler.
8. Add structured metrics for requests, retry count, selected provider, status class, and latency.
9. Add a webhook delivery implementation or remove the unused schema until needed.
10. Replace the hard-coded health version with `package.json` version.

## 26. Safe Distribution Rules

Before sending this repository or image to anyone:

- Do not include `.env`.
- Do not include local database dumps unless intentionally sanitized.
- Do not include provider API keys.
- Do not include gateway tokens.
- Do not include live database credentials in `.env.example`.
- Do not include `node_modules`.
- Do not include generated `dist` unless you intentionally want to ship build output.
- Rotate any credential that was ever committed or shared.

The minimal source package is:

```text
src/
prisma/
docker/
tests/
package.json
package-lock.json
tsconfig.json
tsconfig.build.json
vitest.config.ts
README.md
TECHNICAL_GUIDE.md
AGENTS.md
.env.example
.gitignore
```
