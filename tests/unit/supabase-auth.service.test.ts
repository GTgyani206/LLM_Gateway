import { describe, expect, it } from 'vitest';
import {
  buildSupabaseCallbackUrl,
  normalizeOAuthProvider,
  resolveAuthNextRedirect,
  toSupabaseOAuthProvider,
} from '../../src/modules/auth/supabase-auth.service.js';

describe('supabase auth helpers', () => {
  it('normalizes supported OAuth providers', () => {
    expect(normalizeOAuthProvider('google')).toBe('google');
    expect(normalizeOAuthProvider('X')).toBe('x');
    expect(normalizeOAuthProvider('twitter')).toBe('twitter');
    expect(toSupabaseOAuthProvider('twitter')).toBe('x');
  });

  it('rejects unsupported OAuth providers', () => {
    expect(() => normalizeOAuthProvider('github')).toThrow('Supported auth providers');
  });

  it('keeps post-auth redirects constrained to local paths or the configured app origin', () => {
    expect(resolveAuthNextRedirect('/dashboard')).toBe('/dashboard');
    expect(resolveAuthNextRedirect('http://localhost:3000/dashboard')).toBe(
      'http://localhost:3000/dashboard',
    );
    expect(resolveAuthNextRedirect('https://evil.example/dashboard')).toBe('http://localhost:3000/');
  });

  it('builds Supabase callback URLs with safe next destinations', () => {
    const callbackUrl = new URL(buildSupabaseCallbackUrl('/dashboard'));

    expect(callbackUrl.origin).toBe('http://localhost:3000');
    expect(callbackUrl.pathname).toBe('/api/auth/callback');
    expect(callbackUrl.searchParams.get('next')).toBe('/dashboard');
  });
});
