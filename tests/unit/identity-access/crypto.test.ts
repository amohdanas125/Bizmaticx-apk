import { describe, expect, it } from 'vitest';
import {
  buildTotpUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateSessionToken,
  generateTemporaryPassword,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
  hashToken,
  verifyPassword,
  verifyTotpCode,
} from '@/modules/identity-access/crypto';

const TEST_AES_KEY = Buffer.from(
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  'hex',
);

describe('identity-access/crypto', () => {
  it('hashes passwords with unique salts and verifies matching password', async () => {
    const hashA = await hashPassword('BizmaticX@2026');
    const hashB = await hashPassword('BizmaticX@2026');

    expect(hashA).not.toBe(hashB);
    expect(await verifyPassword('BizmaticX@2026', hashA)).toBe(true);
    expect(await verifyPassword('WrongPassword!', hashA)).toBe(false);
  });

  it('generates opaque session tokens and deterministic SHA-256 digests', () => {
    const tokenA = generateSessionToken();
    const tokenB = generateSessionToken();

    expect(tokenA.length).toBeGreaterThanOrEqual(40);
    expect(tokenA).not.toBe(tokenB);
    expect(hashToken(tokenA)).toBe(hashToken(tokenA));
    expect(hashToken(tokenA)).toHaveLength(64);
    expect(hashToken(tokenA)).not.toBe(hashToken(tokenB));
  });

  it('generates strong temporary passwords without whitespace', () => {
    const pwd = generateTemporaryPassword(14);
    expect(pwd).toHaveLength(14);
    expect(pwd).not.toMatch(/\s/);
    expect(pwd).toMatch(/[A-Z]/);
    expect(pwd).toMatch(/[a-z]/);
    expect(pwd).toMatch(/[0-9]/);
  });

  it('encrypts and decrypts MFA secrets using AES-256-GCM and rejects tampering', () => {
    const secret = generateTotpSecret();
    const encA = encryptMfaSecret(secret, TEST_AES_KEY);
    const encB = encryptMfaSecret(secret, TEST_AES_KEY);

    expect(encA).not.toBe(encB);
    expect(decryptMfaSecret(encA, TEST_AES_KEY)).toBe(secret);

    const parts = encA.split(':');
    const tampered = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -2)}aa`;
    expect(() => decryptMfaSecret(tampered, TEST_AES_KEY)).toThrow();
  });

  it('builds valid otpauth URI and verifies RFC 6238 TOTP codes within 1-step drift', () => {
    const secret = generateTotpSecret();
    const uri = buildTotpUri({
      secret,
      accountName: 'owner@bizmaticx.com',
      issuer: 'BizmaticX',
    });

    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain('BizmaticX');
    expect(uri).toContain(`secret=${secret}`);

    const nowMs = 1_700_000_000_000;
    const currentCode = generateTotpCode(secret, nowMs);
    const prevStepCode = generateTotpCode(secret, nowMs - 30_000);
    const expiredCode = generateTotpCode(secret, nowMs - 90_000);

    expect(currentCode).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, currentCode, nowMs)).toBe(true);
    expect(verifyTotpCode(secret, prevStepCode, nowMs)).toBe(true);
    expect(verifyTotpCode(secret, expiredCode, nowMs)).toBe(false);
    expect(verifyTotpCode(secret, '000000', nowMs)).toBe(
      currentCode === '000000' || prevStepCode === '000000',
    );
  });
});
