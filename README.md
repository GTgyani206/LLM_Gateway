# LLM Gateway

Production-oriented multi-tenant LLM API gateway built with Node.js, TypeScript, Hono, PostgreSQL, Prisma, Redis, and Docker.

The gateway exposes OpenAI-compatible endpoints while rotating tenant-owned provider keys behind the scenes. It supports encrypted key storage, JWT tenant auth, Redis-backed key pool state, provider failover, streaming passthrough, rate limiting, usage logging, and health monitoring.

## Requirements

- Node.js 20 or newer
- npm
- PostgreSQL
- Redis
- Docker, optional for local services

## Setup

```powershell
npm install
Copy-Item .env.example .env
```

Replace the placeholder secrets in `.env`:

```powershell
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Configure Supabase Auth in `.env`:

```powershell
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your_supabase_publishable_or_anon_key
SUPABASE_AUTH_CALLBACK_URL=http://localhost:3000/api/auth/callback
SUPABASE_AUTH_SUCCESS_REDIRECT_URL=http://localhost:3000/
SUPABASE_PASSWORD_RESET_REDIRECT_URL=http://localhost:3000/api/auth/reset-password
```

Enable email auth, Google, and X / Twitter OAuth in the Supabase dashboard. Add the callback and password reset URLs above to Supabase Auth redirect URLs.

Start PostgreSQL and Redis:

```powershell
docker compose -f docker/docker-compose.yml up -d postgres redis
```

Create and apply the first migration:

```powershell
npx prisma migrate dev --name init
```

Run the development server:

```powershell
npm run dev
```

Open the built-in management console:

```powershell
Start-Process http://localhost:3000/
```

Health check:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

## Common Commands

```powershell
npm run dev
npm run build
npm test
npm run test:coverage
npm run typecheck
npm run db:migrate
npm run db:deploy
```

## API Quick Start

Register a tenant:

```powershell
Invoke-RestMethod http://localhost:3000/api/auth/register `
  -Method Post `
  -ContentType "application/json" `
  -Body '{"email":"user@example.com","password":"min8chars","name":"Acme Corp"}'
```

If Supabase email confirmation is enabled, this returns `202` and sends the confirmation email. After the user confirms or logs in, the gateway issues its own `gatewayToken` for management and `/v1/*` calls.

Start Google or X / Twitter OAuth:

```powershell
Start-Process "http://localhost:3000/api/auth/oauth/google?next=/"
Start-Process "http://localhost:3000/api/auth/oauth/x?next=/"
```

Request a password reset email:

```powershell
Invoke-RestMethod http://localhost:3000/api/auth/forgot-password `
  -Method Post `
  -ContentType "application/json" `
  -Body '{"email":"user@example.com"}'
```

Add a Groq key:

```powershell
Invoke-RestMethod http://localhost:3000/api/keys `
  -Method Post `
  -Headers @{ Authorization = "Bearer <gateway_token>" } `
  -ContentType "application/json" `
  -Body '{"label":"groq-key-01","provider":"GROQ","value":"gsk_xxx"}'
```

Proxy a chat completion:

```powershell
Invoke-RestMethod http://localhost:3000/v1/chat/completions `
  -Method Post `
  -Headers @{ Authorization = "Bearer <gateway_token>" } `
  -ContentType "application/json" `
  -Body '{"model":"llama3-8b-8192","messages":[{"role":"user","content":"Hello"}]}'
```

## Security Notes

- Provider API keys are encrypted with AES-256-GCM before storage.
- Decryption happens only in the proxy and health-check hot paths.
- Management routes never return decrypted provider key values.
- Proxy request and response bodies are not logged.
- All `ApiKey` and `UsageLog` reads/mutations are tenant scoped.
- `.env` files are ignored by git.

## Master Key Rotation

To rotate `ENCRYPTION_MASTER_KEY`, put the app in maintenance mode, export the old and new master keys in a secure shell, decrypt each stored provider key with the old key, re-encrypt with the new key, and update `encryptedValue`, `keyIv`, and `keyTag` in a single transaction. Restart all gateway instances with the new key only after the transaction succeeds. Keep an encrypted database backup until the rotated deployment is verified.

## Docker

Build and run all services:

```powershell
docker compose -f docker/docker-compose.yml up --build
```

The app container runs `npx prisma migrate deploy && node dist/index.js` on startup.
