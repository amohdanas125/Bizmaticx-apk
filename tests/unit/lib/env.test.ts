import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPaymentGatewayEnv, normalizePostgresSslMode, resolveRequestBaseUrl } from '@/lib/env';

describe('normalizePostgresSslMode', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('upgrades prefer, require, and verify-ca to verify-full when uselibpqcompat is absent', () => {
    expect(
      normalizePostgresSslMode(
        'postgresql://user:pass@ep-demo.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
      ),
    ).toBe(
      'postgresql://user:pass@ep-demo.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require',
    );

    expect(normalizePostgresSslMode('postgres://user:pass@host/db?sslmode=prefer')).toBe(
      'postgres://user:pass@host/db?sslmode=verify-full',
    );

    expect(normalizePostgresSslMode('postgresql://user:pass@host/db?sslmode=verify-ca')).toBe(
      'postgresql://user:pass@host/db?sslmode=verify-full',
    );
  });

  it('preserves explicit uselibpqcompat, verify-full, disable, or urls without sslmode', () => {
    const compatUrl =
      'postgresql://user:pass@host/db?uselibpqcompat=true&sslmode=require';
    expect(normalizePostgresSslMode(compatUrl)).toBe(compatUrl);

    const verifyFullUrl =
      'postgresql://user:pass@host/db?sslmode=verify-full&channel_binding=require';
    expect(normalizePostgresSslMode(verifyFullUrl)).toBe(verifyFullUrl);

    const localUrl = 'postgresql://postgres:postgres@localhost:5432/app';
    expect(normalizePostgresSslMode(localUrl)).toBe(localUrl);
  });

  it('resolves Cashfree sandbox/production vs local signed sandbox gateway config', () => {
    vi.stubEnv('CASHFREE_APP_ID', '');
    vi.stubEnv('CASHFREE_SECRET_KEY', '');
    expect(getPaymentGatewayEnv().provider).toBe('sandbox');

    vi.stubEnv('CASHFREE_APP_ID', 'CF_TEST_APP');
    vi.stubEnv('CASHFREE_SECRET_KEY', 'CF_TEST_SECRET');
    vi.stubEnv('CASHFREE_ENV', 'sandbox');
    const sbx = getPaymentGatewayEnv();
    expect(sbx.provider).toBe('cashfree');
    expect(sbx.environment).toBe('sandbox');
    expect(sbx.apiBaseUrl).toBe('https://sandbox.cashfree.com/pg');
    expect(sbx.webhookSecret).toBe('CF_TEST_SECRET');

    vi.stubEnv('CASHFREE_ENV', 'production');
    const prod = getPaymentGatewayEnv();
    expect(prod.provider).toBe('cashfree');
    expect(prod.environment).toBe('production');
    expect(prod.apiBaseUrl).toBe('https://api.cashfree.com/pg');

    const reqApp = new Request('http://localhost/api/test', {
      headers: { host: 'app.bizmaticx.in' },
    });
    expect(resolveRequestBaseUrl(reqApp)).toBe('https://app.bizmaticx.in');

    const reqSpoof = new Request('http://localhost/api/test', {
      headers: { host: 'evil.attacker.com' },
    });
    expect(resolveRequestBaseUrl(reqSpoof)).toBe('http://localhost:3000');
  });
});
