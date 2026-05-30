import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { getEnv } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

export interface EncryptedPayload {
  encryptedValue: string;
  iv: string;
  tag: string;
}

export function encryptApiKey(plaintext: string): EncryptedPayload {
  const masterKey = Buffer.from(getEnv().ENCRYPTION_MASTER_KEY, 'hex');
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, masterKey, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    encryptedValue: encrypted.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
  };
}

export function decryptApiKey(payload: EncryptedPayload): string {
  const masterKey = Buffer.from(getEnv().ENCRYPTION_MASTER_KEY, 'hex');
  const iv = Buffer.from(payload.iv, 'hex');
  const tag = Buffer.from(payload.tag, 'hex');
  const encryptedData = Buffer.from(payload.encryptedValue, 'hex');
  const decipher = createDecipheriv(ALGORITHM, masterKey, iv);

  decipher.setAuthTag(tag);

  try {
    const decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new Error('API key decryption failed: possible data tampering detected');
  }
}

export function getKeyHint(plaintext: string): string {
  return `...${plaintext.slice(-4)}`;
}
