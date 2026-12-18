import { describe, expect, it } from 'vitest';
import {
  assertClientAccess,
  assertSessionReady,
  requireOwnerApproval,
} from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import { AppError } from '@/lib/api-error';

function makeContext(overrides: Partial<AuthContext>): AuthContext {
  return {
    userId: 'user-1',
    username: 'user1',
    name: 'Test User',
    role: 'client',
    clientId: 'client-a',
    mustChangePassword: false,
    mfaEnabled: false,
    mfaVerified: false,
    sessionId: 'session-1',
    ...overrides,
  };
}

describe('identity-access/guards', () => {
  describe('requireOwnerApproval', () => {
    it('permits super_admin', () => {
      const ctx = makeContext({ role: 'super_admin', clientId: null });
      expect(() => requireOwnerApproval(ctx)).not.toThrow();
    });

    it.each(['admin_manager', 'employee', 'client'] as const)(
      'rejects %s with 403 FORBIDDEN',
      (role) => {
        const ctx = makeContext({
          role,
          clientId: role === 'client' ? 'client-a' : null,
        });
        expect(() => requireOwnerApproval(ctx)).toThrowError(AppError);
        try {
          requireOwnerApproval(ctx);
        } catch (err) {
          expect((err as AppError).status).toBe(403);
        }
      },
    );
  });

  describe('assertClientAccess', () => {
    it('allows super_admin to access any client', () => {
      const owner = makeContext({ role: 'super_admin', clientId: null });
      expect(() => assertClientAccess(owner, 'client-z')).not.toThrow();
    });

    it('allows client to access only its own clientId and blocks Client B', () => {
      const clientA = makeContext({ role: 'client', clientId: 'client-a' });
      expect(() => assertClientAccess(clientA, 'client-a')).not.toThrow();
      expect(() => assertClientAccess(clientA, 'client-b')).toThrowError(AppError);
    });

    it('rejects client accounts missing clientId binding', () => {
      const brokenClient = makeContext({ role: 'client', clientId: null });
      expect(() => assertClientAccess(brokenClient, 'client-a')).toThrowError(AppError);
    });

    it('restricts admin_manager and employee to explicitly assigned clients', () => {
      const emp = makeContext({ role: 'employee', clientId: null });
      expect(() => assertClientAccess(emp, 'client-a', ['client-a', 'client-c'])).not.toThrow();
      expect(() => assertClientAccess(emp, 'client-b', ['client-a', 'client-c'])).toThrowError(
        AppError,
      );
    });
  });

  describe('assertSessionReady', () => {
    it('blocks users who still must change temporary password', () => {
      const ctx = makeContext({ mustChangePassword: true });
      try {
        assertSessionReady(ctx);
        expect.fail('Expected AppError');
      } catch (err) {
        expect((err as AppError).status).toBe(403);
        expect((err as AppError).code).toBe('PASSWORD_CHANGE_REQUIRED');
      }
    });

    it('blocks MFA-enabled users until MFA is verified', () => {
      const ctx = makeContext({
        role: 'super_admin',
        clientId: null,
        mfaEnabled: true,
        mfaVerified: false,
      });
      try {
        assertSessionReady(ctx);
        expect.fail('Expected AppError');
      } catch (err) {
        expect((err as AppError).status).toBe(403);
        expect((err as AppError).code).toBe('MFA_REQUIRED');
      }
    });

    it('allows ready sessions', () => {
      const ctx = makeContext({
        role: 'super_admin',
        clientId: null,
        mfaEnabled: true,
        mfaVerified: true,
      });
      expect(() => assertSessionReady(ctx)).not.toThrow();
    });
  });
});
