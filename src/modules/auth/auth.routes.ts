import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import { getRedis } from '../../db/redis.js';
import type { AppEnv } from '../../types.js';
import { GatewayError } from '../../utils/errors.js';
import { authMiddleware } from './auth.middleware.js';
import { createTokenJti } from './auth.service.js';
import {
  buildSupabaseCallbackUrl,
  createSupabaseAuthClient,
  ensureTenantForSupabaseUser,
  issueGatewaySessionForTenant,
  normalizeOAuthProvider,
  resolveAuthNextRedirect,
  toSupabaseOAuthProvider,
} from './supabase-auth.service.js';
import { toPublicTenant } from '../tenant/tenant.service.js';

const registerSchema = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
  password: z.string().min(8),
  name: z.string().min(2).max(100),
  next: z.string().max(2048).optional(),
});

const loginSchema = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
  password: z.string().min(1),
});

const oauthStartSchema = z.object({
  provider: z.string().min(1),
  next: z.string().max(2048).optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
  redirectTo: z.string().url().optional(),
});

const resetPasswordSchema = z.object({
  password: z.string().min(8),
  accessToken: z.string().min(1).optional(),
  refreshToken: z.string().min(1).optional(),
});

const authRoutes = new Hono<AppEnv>();

function getClientIp(c: Context<AppEnv>): string {
  return (
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  );
}

async function enforceAttemptLimit(input: {
  ip: string;
  prefix: string;
  maxAttempts: number;
  windowSeconds: number;
  message: string;
}): Promise<string> {
  const redis = getRedis();
  const loginAttemptKey = `${input.prefix}:${input.ip}`;
  const attempts = await redis.incr(loginAttemptKey);
  if (attempts === 1) await redis.expire(loginAttemptKey, input.windowSeconds);

  if (attempts > input.maxAttempts) {
    throw new GatewayError('RATE_LIMIT_EXCEEDED', input.message, 429);
  }

  return loginAttemptKey;
}

function enforceLoginAttemptLimit(ip: string): Promise<string> {
  return enforceAttemptLimit({
    ip,
    prefix: 'login_attempts',
    maxAttempts: 5,
    windowSeconds: 900,
    message: 'Too many login attempts. Try again in 15 minutes.',
  });
}

function enforcePasswordResetAttemptLimit(ip: string): Promise<string> {
  return enforceAttemptLimit({
    ip,
    prefix: 'password_reset_attempts',
    maxAttempts: 3,
    windowSeconds: 900,
    message: 'Too many password reset attempts. Try again in 15 minutes.',
  });
}

function jsonForScript(value: string): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function renderAuthCompletePage(gatewayToken: string, next: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Authentication complete</title>
  </head>
  <body>
    <script>
      localStorage.setItem('llm_gateway_token', ${jsonForScript(gatewayToken)});
      window.location.replace(${jsonForScript(next)});
    </script>
    <noscript>Authentication complete. Enable JavaScript to finish opening the gateway console.</noscript>
  </body>
</html>`;
}

function renderResetPasswordPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Reset password</title>
    <style>
      body { font-family: Inter, Arial, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f7f7f5; color: #181818; }
      main { width: min(420px, calc(100vw - 32px)); border: 1px solid #d9d8d2; background: #fff; padding: 28px; }
      h1 { margin: 0 0 18px; font-size: 22px; }
      label { display: grid; gap: 8px; font-size: 13px; }
      input { border: 1px solid #c8c6bd; padding: 11px 12px; font: inherit; }
      button { margin-top: 16px; width: 100%; border: 0; background: #181818; color: #fff; padding: 12px; font: inherit; cursor: pointer; }
    </style>
  </head>
  <body>
    <main>
      <h1>Reset password</h1>
      <form method="post" action="/api/auth/reset-password">
        <input id="access-token" name="accessToken" type="hidden" />
        <input id="refresh-token" name="refreshToken" type="hidden" />
        <label>New password
          <input name="password" type="password" minlength="8" autocomplete="new-password" required />
        </label>
        <button type="submit">Update password</button>
      </form>
    </main>
    <script>
      var hash = new URLSearchParams(window.location.hash.slice(1));
      var accessToken = hash.get('access_token');
      var refreshToken = hash.get('refresh_token');
      if (accessToken) document.getElementById('access-token').value = accessToken;
      if (refreshToken) document.getElementById('refresh-token').value = refreshToken;
      if (accessToken || refreshToken) history.replaceState(null, document.title, window.location.pathname + window.location.search);
    </script>
  </body>
</html>`;
}

function renderPasswordUpdatedPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Password updated</title>
  </head>
  <body>Password updated. You can return to the gateway console and sign in.</body>
</html>`;
}

async function createOAuthAuthorizationUrl(c: Context<AppEnv>, provider: string, next?: string) {
  const supabase = createSupabaseAuthClient(c);
  const normalizedProvider = normalizeOAuthProvider(provider);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: toSupabaseOAuthProvider(normalizedProvider),
    options: {
      redirectTo: buildSupabaseCallbackUrl(next),
      skipBrowserRedirect: true,
    },
  });

  if (error || !data.url) {
    throw new GatewayError(
      'SUPABASE_OAUTH_START_FAILED',
      error?.message ?? 'Unable to start OAuth sign-in.',
      502,
    );
  }

  return data.url;
}

async function parseResetPasswordBody(c: Context<AppEnv>) {
  const contentType = c.req.header('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return resetPasswordSchema.parse(await c.req.json());
  }

  const form = await c.req.parseBody();
  const password = typeof form.password === 'string' ? form.password : '';
  const accessToken = typeof form.accessToken === 'string' ? form.accessToken : undefined;
  const refreshToken = typeof form.refreshToken === 'string' ? form.refreshToken : undefined;

  return resetPasswordSchema.parse({ password, accessToken, refreshToken });
}

authRoutes.post('/register', async (c) => {
  const body = registerSchema.parse(await c.req.json());
  const prisma = getPrisma();

  const existingTenant = await prisma.tenant.findUnique({
    where: { email: body.email },
    select: { id: true },
  });

  if (existingTenant) {
    throw new GatewayError('EMAIL_ALREADY_REGISTERED', 'A tenant with this email already exists.', 409);
  }

  const supabase = createSupabaseAuthClient(c);
  const { data, error } = await supabase.auth.signUp({
    email: body.email,
    password: body.password,
    options: {
      data: { name: body.name },
      emailRedirectTo: buildSupabaseCallbackUrl(body.next),
    },
  });

  if (error) {
    throw new GatewayError('SUPABASE_SIGNUP_FAILED', error.message, 400);
  }

  if (!data.user) {
    throw new GatewayError('SUPABASE_SIGNUP_FAILED', 'Supabase did not return a user.', 502);
  }

  if (!data.session) {
    return c.json(
      {
        emailConfirmationRequired: true,
        message: 'Check your email to confirm your account before logging in.',
      },
      202,
    );
  }

  const tenant = await ensureTenantForSupabaseUser(data.user, 'email', body.name);
  return c.json(await issueGatewaySessionForTenant(tenant), 201);
});

authRoutes.post('/login', async (c) => {
  const ip = getClientIp(c);
  const loginAttemptKey = await enforceLoginAttemptLimit(ip);
  const body = loginSchema.parse(await c.req.json());

  const invalidCredentials = new GatewayError(
    'INVALID_CREDENTIALS',
    'Invalid email or password.',
    401,
  );

  const supabase = createSupabaseAuthClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: body.email,
    password: body.password,
  });

  if (error || !data.user) throw invalidCredentials;

  const tenant = await ensureTenantForSupabaseUser(data.user, 'email');
  await getRedis().del(loginAttemptKey);

  return c.json(await issueGatewaySessionForTenant(tenant));
});

authRoutes.post('/oauth', async (c) => {
  const body = oauthStartSchema.parse(await c.req.json());
  const authorizationUrl = await createOAuthAuthorizationUrl(c, body.provider, body.next);

  return c.json({ authorizationUrl });
});

authRoutes.get('/oauth/:provider', async (c) => {
  const authorizationUrl = await createOAuthAuthorizationUrl(
    c,
    c.req.param('provider'),
    c.req.query('next'),
  );

  return c.redirect(authorizationUrl, 302);
});

authRoutes.get('/callback', async (c) => {
  const providerError = c.req.query('error');
  if (providerError) {
    throw new GatewayError(
      'SUPABASE_AUTH_ERROR',
      c.req.query('error_description') ?? providerError,
      400,
    );
  }

  const code = c.req.query('code');
  if (!code) throw new GatewayError('SUPABASE_AUTH_CODE_REQUIRED', 'Missing Supabase auth code.', 400);

  const supabase = createSupabaseAuthClient(c);
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    throw new GatewayError(
      'SUPABASE_AUTH_EXCHANGE_FAILED',
      error?.message ?? 'Unable to exchange Supabase auth code.',
      400,
    );
  }

  const tenant = await ensureTenantForSupabaseUser(data.user, 'email');
  const gatewaySession = await issueGatewaySessionForTenant(tenant);
  const next = resolveAuthNextRedirect(c.req.query('next'));

  if (c.req.query('format') === 'json' || c.req.header('accept')?.includes('application/json')) {
    return c.json(gatewaySession);
  }

  return c.html(renderAuthCompletePage(gatewaySession.gatewayToken, next));
});

authRoutes.post('/forgot-password', async (c) => {
  const ip = getClientIp(c);
  await enforcePasswordResetAttemptLimit(ip);

  const body = forgotPasswordSchema.parse(await c.req.json());
  const supabase = createSupabaseAuthClient(c);
  const { error } = await supabase.auth.resetPasswordForEmail(body.email, {
    redirectTo: body.redirectTo ?? getEnv().SUPABASE_PASSWORD_RESET_REDIRECT_URL,
  });

  if (error) {
    throw new GatewayError(
      'PASSWORD_RESET_FAILED',
      'Unable to send password reset email right now.',
      502,
    );
  }

  return c.json({
    success: true,
    message: 'If an account exists for this email, a password reset link has been sent.',
  });
});

authRoutes.get('/reset-password', async (c) => {
  const code = c.req.query('code');

  if (code) {
    const supabase = createSupabaseAuthClient(c);
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      throw new GatewayError('PASSWORD_RESET_EXCHANGE_FAILED', 'Invalid or expired reset link.', 400);
    }
  }

  return c.html(renderResetPasswordPage());
});

authRoutes.post('/reset-password', async (c) => {
  const body = await parseResetPasswordBody(c);
  const supabase = createSupabaseAuthClient(c);

  if (body.accessToken && body.refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: body.accessToken,
      refresh_token: body.refreshToken,
    });

    if (error) {
      throw new GatewayError('PASSWORD_RESET_SESSION_INVALID', 'Invalid password reset session.', 400);
    }
  }

  const { error } = await supabase.auth.updateUser({ password: body.password });
  if (error) {
    throw new GatewayError('PASSWORD_RESET_FAILED', 'Unable to update password.', 400);
  }

  await supabase.auth.signOut();

  if (c.req.header('accept')?.includes('application/json')) {
    return c.json({ success: true });
  }

  return c.html(renderPasswordUpdatedPage());
});

authRoutes.post('/logout', authMiddleware, async (c) => {
  await getPrisma().tenant.update({
    where: { id: c.get('tenantId') },
    data: { gatewayTokenJti: createTokenJti() },
  });

  return c.json({ success: true });
});

authRoutes.get('/me', authMiddleware, async (c) => {
  const tenant = await getPrisma().tenant.findUniqueOrThrow({
    where: { id: c.get('tenantId') },
    select: { id: true, email: true, name: true, plan: true, createdAt: true },
  });

  return c.json(toPublicTenant(tenant));
});

export default authRoutes;
