import { describe, expect, it } from 'vitest';
import { normalizePostgresSslMode } from '@/lib/env';

describe('normalizePostgresSslMode', () => {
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
});
