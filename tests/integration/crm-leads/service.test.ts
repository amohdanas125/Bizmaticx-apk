import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import { auditLogs, clients, userClientAssignments } from '@/db/schema';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  addLeadActivity,
  convertLeadToClient,
  createLead,
  getCrmSummary,
  listLeadActivities,
  listLeads,
  updateLead,
} from '@/modules/crm-leads/service';
import { eq } from 'drizzle-orm';

describe('crm-leads/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function setupActors() {
    await seedOwnerAccount(handle.db, {
      name: 'Owner User',
      email: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    const mkReadyUser = async (username: string, role: 'admin_manager' | 'employee') => {
      await createUserByAdmin(handle.db, ownerCtx, {
        name: username,
        username,
        role,
        temporaryPassword: 'TempUserPass!2026',
      });
      const login = await loginWithCredentials(handle.db, {
        identifier: username,
        password: 'TempUserPass!2026',
      });
      await changePassword(handle.db, (await authenticateSessionToken(handle.db, login.rawToken))!, {
        currentPassword: 'TempUserPass!2026',
        newPassword: 'ReadyUserPass!2026',
      });
      return (await authenticateSessionToken(handle.db, login.rawToken))!;
    };

    const mgrA = await mkReadyUser('mgr_leads_a', 'admin_manager');
    const mgrB = await mkReadyUser('mgr_leads_b', 'admin_manager');
    const emp = await mkReadyUser('emp_no_crm', 'employee');

    return { ownerCtx, mgrA, mgrB, emp };
  }

  it('enforces CRM least-privilege scoping across Owner, Manager A/B, and Employee', async () => {
    const { ownerCtx, mgrA, mgrB, emp } = await setupActors();

    await expect(listLeads(handle.db, emp)).rejects.toMatchObject({ status: 403 });
    await expect(
      createLead(handle.db, emp, {
        businessName: 'Blocked',
        contactName: 'X',
        phone: '9800000000',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const leadA = await createLead(handle.db, ownerCtx, {
      businessName: 'FitBox Studio',
      contactName: 'Kabir',
      phone: '9800005001',
      email: 'kabir@fitbox.in',
      source: 'Instagram',
      followUpDate: '2026-12-12',
      estimatedValuePaise: 1999900,
      assignedToUserId: mgrA.userId,
    });

    const leadB = await createLead(handle.db, mgrB, {
      businessName: 'Glow Spa',
      contactName: 'Riya',
      phone: '9800005002',
      source: 'Referral',
      followUpDate: '2026-12-20',
      estimatedValuePaise: 1299900,
    });

    // Manager A sees only FitBox Studio; Manager B sees only Glow Spa; Owner sees both
    expect((await listLeads(handle.db, mgrA)).map((l) => l.id)).toEqual([leadA.id]);
    expect((await listLeads(handle.db, mgrB)).map((l) => l.id)).toEqual([leadB.id]);
    expect((await listLeads(handle.db, ownerCtx)).length).toBe(2);

    // Cross-manager isolation
    await expect(
      updateLead(handle.db, mgrB, leadA.id, { stage: 'contacted' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(listLeadActivities(handle.db, mgrB, leadA.id)).rejects.toMatchObject({
      status: 403,
    });

    // Manager cannot reassign a lead to someone else
    await expect(
      updateLead(handle.db, mgrA, leadA.id, { assignedToUserId: mgrB.userId }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('tracks lead stage updates & notes and converts Won lead atomically into Client without duplicate conversion', async () => {
    const { ownerCtx, mgrA } = await setupActors();

    const lead = await createLead(handle.db, mgrA, {
      businessName: 'Verve Cafe',
      contactName: 'Devika',
      phone: '9800005009',
      email: 'devika@vervecafe.in',
      source: 'Meta Ad',
      estimatedValuePaise: 2999900,
      notes: 'Interested in Dominate package',
    });

    await addLeadActivity(handle.db, mgrA, lead.id, {
      activityType: 'call',
      body: 'Discussed 7 reels & 5k ad spend budget',
    });

    const inNeg = await updateLead(handle.db, mgrA, lead.id, {
      stage: 'negotiation',
      followUpDate: '2026-12-13',
    });
    expect(inNeg.stage).toBe('negotiation');

    // One-click conversion -> marks Won, creates Client record, links Manager A assignment
    const converted = await convertLeadToClient(handle.db, mgrA, lead.id, {
      clientStatus: 'active',
      billingAddress: 'Indiranagar, Bengaluru',
    });

    expect(converted.lead.stage).toBe('won');
    expect(converted.lead.convertedClientId).toBe(converted.client.id);
    expect(converted.client.businessName).toBe('Verve Cafe');
    expect(converted.client.contactName).toBe('Devika');
    expect(converted.client.phone).toBe('9800005009');
    expect(converted.client.email).toBe('devika@vervecafe.in');

    const [dbClient] = await handle.db
      .select()
      .from(clients)
      .where(eq(clients.id, converted.client.id));
    expect(dbClient.billingAddress).toBe('Indiranagar, Bengaluru');

    const assignments = await handle.db
      .select()
      .from(userClientAssignments)
      .where(eq(userClientAssignments.clientId, converted.client.id));
    expect(assignments.some((a) => a.userId === mgrA.userId)).toBe(true);

    // Duplicate conversion blocked with 409 CONFLICT
    await expect(
      convertLeadToClient(handle.db, ownerCtx, lead.id, { clientStatus: 'active' }),
    ).rejects.toMatchObject({ status: 409 });

    const activities = await listLeadActivities(handle.db, ownerCtx, lead.id);
    expect(activities.map((a) => a.activityType)).toEqual([
      'note',
      'call',
      'stage_change',
      'converted',
    ]);

    const summary = await getCrmSummary(handle.db, ownerCtx);
    expect(summary.wonLeadsCount).toBe(1);
    expect(summary.totalOpenLeads).toBe(0);

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'lead.converted')).toBe(true);
  });
});
