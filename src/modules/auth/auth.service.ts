import bcrypt from 'bcryptjs';
import * as jose from 'jose';
import { nanoid } from 'nanoid';
import type { Plan } from '@prisma/client';
import { getEnv } from '../../config/env.js';

const BCRYPT_ROUNDS = 12;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function createTokenJti(): string {
  return nanoid(32);
}

export async function issueGatewayToken(input: {
  tenantId: string;
  plan: Plan;
  jti: string;
}): Promise<string> {
  const env = getEnv();
  const secret = new TextEncoder().encode(env.JWT_SECRET);

  return new jose.SignJWT({ plan: input.plan })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(input.tenantId)
    .setJti(input.jti)
    .setIssuedAt()
    .setExpirationTime(env.JWT_EXPIRY)
    .sign(secret);
}
