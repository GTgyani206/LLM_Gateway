import { describe, expect, it } from 'vitest';
import {
  decryptApiKey,
  encryptApiKey,
  getKeyHint,
} from '../../src/services/encryption.service.js';

describe('encryption service', () => {
  it('encrypts and decrypts the original value', () => {
    const encrypted = encryptApiKey('gsk_test_secret');

    expect(decryptApiKey(encrypted)).toBe('gsk_test_secret');
  });

  it('generates different IVs for the same input', () => {
    const first = encryptApiKey('gsk_same_secret');
    const second = encryptApiKey('gsk_same_secret');

    expect(first.iv).not.toBe(second.iv);
    expect(first.encryptedValue).not.toBe(second.encryptedValue);
  });

  it('throws when ciphertext is tampered with', () => {
    const encrypted = encryptApiKey('gsk_test_secret');
    const tampered = `${encrypted.encryptedValue.slice(0, -2)}00`;

    expect(() => decryptApiKey({ ...encrypted, encryptedValue: tampered })).toThrow(
      /decryption failed/i,
    );
  });

  it('throws when auth tag is tampered with', () => {
    const encrypted = encryptApiKey('gsk_test_secret');
    const tamperedTag = `${encrypted.tag.slice(0, -2)}00`;

    expect(() => decryptApiKey({ ...encrypted, tag: tamperedTag })).toThrow(
      /decryption failed/i,
    );
  });

  it('returns only the last four key characters as a hint', () => {
    expect(getKeyHint('gsk_abcdefghijklmnopqrstuvwxyz')).toBe('...wxyz');
  });
});
