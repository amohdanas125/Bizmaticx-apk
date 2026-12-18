import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLogs, clientOnboardingInvites, notifications } from '@/db/schema';
import {
  createOnboardingInvite,
  getPublicOnboardingPreview,
  listOnboardingInvites,
  revokeOnboardingInvite,
  submitPublicOnboarding,
} from '@/modules/client-onboarding/service';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import { getClientById, listPackages } from '@/modules/clients-packages/service';
import { createLead, listLeads } from '@/modules/crm-leads/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import { assignEntityToBranch, createBranch } from '@/modules/multi-branch-teams/service';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';

describe('client-onboarding/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function setupActors() {
    const owner = await seedOwnerAccount(handle.db, {
      name: 'Owner User',
      email: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    await seedDefaultPackages(handle.db, owner.id);
    const ownerLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Manager Branch A',
      username: 'mgr_onboard_a',
      role: 'admin_manager',
      temporaryPassword: 'TempMgr!2026',
    });
    const mLogin = await loginWithCredentials(handle.db, {
      identifier: 'mgr_onboard_a',
      password: 'TempMgr!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, mLogin.rawToken))!,
      { currentPassword: 'TempMgr!2026', newPassword: 'ReadyMgr!2026' },
    );
    const mgrCtx = (await authenticateSessionToken(handle.db, mLogin.rawToken))!;

    const branchA = await createBranch(handle.db, ownerCtx, {
      name: 'Pune Studio',
      code: 'PNQ-01',
      city: 'Pune',
    });
    const branchB = await createBranch(handle.db, ownerCtx, {
      name: 'Jaipur Studio',
      code: 'JAI-01',
      city: 'Jaipur',
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'user',
      branchId: branchA.id,
      targetId: mgrCtx.userId,
    });

    const pkgs = await listPackages(handle.db, ownerCtx);
    return { ownerCtx, mgrCtx, branchA, branchB, elevatePkg: pkgs.find((p) => p.name === 'Elevate')! };
  }

  it('creates hashed single-use invite links, revokes cleanly, converts linked lead & provisions self-onboarded client login', async () => {
    const { ownerCtx, mgrCtx, branchA, branchB, elevatePkg } = await setupActors();

    // Manager cannot mint invite for another branch
    await expect(
      createOnboardingInvite(handle.db, mgrCtx, {
        branchId: branchB.id,
        inviteeName: 'Cross Branch',
        inviteeEmail: 'cross@test.in',
        inviteePhone: '9800009000',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const lead = await createLead(handle.db, mgrCtx, {
      businessName: 'Pune Organic Cafe',
      contactName: 'Tara Deshmukh',
      phone: '9823300111',
      email: 'tara@punecafe.in',
    });

    // Test revoking an unused invite
    const tempInvite = await createOnboardingInvite(handle.db, mgrCtx, {
      inviteeName: 'Revoke Test',
      inviteeEmail: 'revoke@test.in',
      inviteePhone: '9800009001',
    });
    expect(tempInvite.invitePath.startsWith('/onboard/')).toBe(true);
    await revokeOnboardingInvite(handle.db, mgrCtx, tempInvite.invite.id);
    await expect(getPublicOnboardingPreview(handle.db, tempInvite.rawToken)).rejects.toMatchObject({
      status: 410,
    });

    // Create active invite tied to Pune lead + Elevate suggestion
    const minted = await createOnboardingInvite(handle.db, mgrCtx, {
      leadId: lead.id,
      inviteeName: 'Tara Deshmukh',
      inviteeEmail: 'tara@punecafe.in',
      inviteePhone: '9823300111',
      suggestedPackageId: elevatePkg.id,
    });

    // Raw token NEVER stored in DB tokenHash
    const [dbInv] = await handle.db
      .select()
      .from(clientOnboardingInvites)
      .where(eq(clientOnboardingInvites.id, minted.invite.id));
    expect(dbInv.tokenHash).not.toBe(minted.rawToken);
    expect(dbInv.branchId).toBe(branchA.id);

    const preview = await getPublicOnboardingPreview(handle.db, minted.rawToken);
    expect(preview.prefillBusinessName).toBe('Pune Organic Cafe');
    expect(preview.packages.some((p) => p.name === 'Elevate')).toBe(true);

    // Client completes onboarding form & sets personal password
    const submitted = await submitPublicOnboarding(handle.db, minted.rawToken, {
      businessName: 'Pune Organic Cafe Pvt Ltd',
      contactName: 'Tara Deshmukh',
      phone: '9823300111',
      email: 'tara@punecafe.in',
      billingAddress: 'Koregaon Park, Pune',
      gstin: '27ABCDE1234F1Z5',
      brandBrief: 'Specialty organic coffee & bakery reels and lead ads.',
      targetAudience: 'Pune young professionals 22-40',
      instagramHandle: '@puneorganiccafe',
      username: 'tara_pune_cafe',
      password: 'TaraSecret!2026',
      requestedPackageId: elevatePkg.id,
    });
    expect(submitted.username).toBe('tara_pune_cafe');

    // Second submission or preview of consumed token returns 409 CONFLICT
    await expect(
      submitPublicOnboarding(handle.db, minted.rawToken, {
        businessName: 'Replay Attempt',
        contactName: 'Tara',
        phone: '9823300111',
        email: 'tara2@punecafe.in',
        brandBrief: 'Replay test',
        username: 'tara_replay',
        password: 'TaraSecret!2026',
      }),
    ).rejects.toMatchObject({ status: 409 });

    // Self-onboarded Client logs in immediately without forced temp password reset!
    const clientLogin = await loginWithCredentials(handle.db, {
      identifier: 'tara_pune_cafe',
      password: 'TaraSecret!2026',
    });
    expect(clientLogin.status).toBe('AUTHENTICATED');
    expect(clientLogin.user.clientId).toBe(submitted.clientId);

    // Manager scoped to Pune branch sees onboarded Client & converted Won lead
    const clientRecord = await getClientById(handle.db, mgrCtx, submitted.clientId);
    expect(clientRecord.businessName).toBe('Pune Organic Cafe Pvt Ltd');
    expect(clientRecord.notes).toContain('Starter Plan Selection: Elevate');

    const mgrLeads = await listLeads(handle.db, mgrCtx);
    expect(mgrLeads.find((l) => l.id === lead.id)?.stage).toBe('won');

    const inviterNotifs = await handle.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, mgrCtx.userId));
    expect(inviterNotifs.some((n) => n.type === 'client_onboarded')).toBe(true);

    const invitesList = await listOnboardingInvites(handle.db, ownerCtx);
    expect(invitesList.find((i) => i.id === minted.invite.id)?.status).toBe('completed');

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'client_onboarding.completed')).toBe(true);
  });
});
