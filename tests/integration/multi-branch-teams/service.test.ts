import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLogs } from '@/db/schema';
import { createInvoice, recordPayment } from '@/modules/billing-payments/service';
import { createClient, getClientById, listClients } from '@/modules/clients-packages/service';
import { createLead, listLeads, updateLead } from '@/modules/crm-leads/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  assignEntityToBranch,
  createBranch,
  createTeam,
  getBranchOverviewMetrics,
  listBranches,
} from '@/modules/multi-branch-teams/service';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';

describe('multi-branch-teams/service (PGlite PostgreSQL)', () => {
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

    async function mkUser(role: 'admin_manager' | 'employee', username: string) {
      await createUserByAdmin(handle.db, ownerCtx, {
        name: username,
        username,
        role,
        temporaryPassword: 'TempUser!2026',
      });
      const login = await loginWithCredentials(handle.db, {
        identifier: username,
        password: 'TempUser!2026',
      });
      const tempCtx = (await authenticateSessionToken(handle.db, login.rawToken))!;
      await changePassword(handle.db, tempCtx, {
        currentPassword: 'TempUser!2026',
        newPassword: 'ReadyUser!2026',
      });
      return (await authenticateSessionToken(handle.db, login.rawToken))!;
    }

    const mgrMumbai = await mkUser('admin_manager', 'mgr_mumbai');
    const empMumbai = await mkUser('employee', 'emp_mumbai');

    return { ownerCtx, mgrMumbai, empMumbai };
  }

  it('enforces Owner-only branch/team setup, cross-branch scoping for managers, and consolidated branch analytics', async () => {
    const { ownerCtx, mgrMumbai, empMumbai } = await setupActors();

    // Non-owner blocked from creating branches (403)
    await expect(
      createBranch(handle.db, mgrMumbai, {
        name: 'Rogue Branch',
        code: 'ROGUE',
        city: 'Pune',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const hq = await createBranch(handle.db, ownerCtx, {
      name: 'Mumbai HQ',
      code: 'BOM-HQ',
      city: 'Mumbai',
      isHeadquarters: true,
    });
    const delhi = await createBranch(handle.db, ownerCtx, {
      name: 'Delhi Studio',
      code: 'DEL-01',
      city: 'New Delhi',
    });

    // Duplicate branch code blocked (409)
    await expect(
      createBranch(handle.db, ownerCtx, {
        name: 'Mumbai Duplicate',
        code: 'BOM-HQ',
        city: 'Mumbai',
      }),
    ).rejects.toMatchObject({ status: 409 });

    const teamMum = await createTeam(handle.db, ownerCtx, {
      branchId: hq.id,
      name: 'Mumbai Growth & Reels',
      department: 'video_production',
      leadUserId: mgrMumbai.userId,
    });
    const teamDel = await createTeam(handle.db, ownerCtx, {
      branchId: delhi.id,
      name: 'Delhi Sales',
      department: 'sales',
    });

    // Assigning Mumbai manager to Delhi team must fail (422)
    await expect(
      assignEntityToBranch(handle.db, ownerCtx, {
        entityType: 'user',
        branchId: hq.id,
        targetId: mgrMumbai.userId,
        teamId: teamDel.id,
      }),
    ).rejects.toMatchObject({ status: 422 });

    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'user',
      branchId: hq.id,
      targetId: mgrMumbai.userId,
      teamId: teamMum.id,
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'user',
      branchId: hq.id,
      targetId: empMumbai.userId,
      teamId: teamMum.id,
    });

    // Owner creates Client 1 (Mumbai) + Client 2 (Delhi), Lead 1 (Mumbai) + Lead 2 (Delhi)
    const cMum = await createClient(handle.db, ownerCtx, {
      businessName: 'Mumbai Cafe Co',
      contactName: 'Kabir',
      phone: '9811110001',
    });
    const cDel = await createClient(handle.db, ownerCtx, {
      businessName: 'Delhi Salon Co',
      contactName: 'Simran',
      phone: '9811110002',
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'client',
      branchId: hq.id,
      targetId: cMum.id,
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'client',
      branchId: delhi.id,
      targetId: cDel.id,
    });

    const lMum = await createLead(handle.db, ownerCtx, {
      businessName: 'Andheri Gym Lead',
      contactName: 'Raj',
      phone: '9822220001',
    });
    const lDel = await createLead(handle.db, ownerCtx, {
      businessName: 'Saket Clinic Lead',
      contactName: 'Meera',
      phone: '9822220002',
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'lead',
      branchId: hq.id,
      targetId: lMum.id,
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'lead',
      branchId: delhi.id,
      targetId: lDel.id,
    });

    // Financial activity under Mumbai Client
    const inv = await createInvoice(handle.db, ownerCtx, {
      clientId: cMum.id,
      issueDate: '2026-12-01',
      dueDate: '2026-12-10',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Ignite',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1299900,
        },
      ],
    });
    await recordPayment(handle.db, ownerCtx, {
      clientId: cMum.id,
      invoiceId: inv.id,
      amountPaise: 1299900,
      paidAt: '2026-12-02',
      mode: 'upi',
      reference: 'UTR_BRANCH_01',
    });

    // Branch Manager inherits Mumbai HQ Client + Lead automatically, blocked on Delhi (403)
    const mgrClients = await listClients(handle.db, mgrMumbai);
    expect(mgrClients.items.map((c) => c.id)).toEqual([cMum.id]);
    await expect(getClientById(handle.db, mgrMumbai, cDel.id)).rejects.toMatchObject({
      status: 403,
    });

    const mgrLeads = await listLeads(handle.db, mgrMumbai);
    expect(mgrLeads.map((l) => l.id)).toEqual([lMum.id]);
    await expect(
      updateLead(handle.db, mgrMumbai, lDel.id, { stage: 'contacted' }),
    ).rejects.toMatchObject({ status: 403 });

    // Employee inside Mumbai HQ still does NOT inherit unassigned clients
    const empClients = await listClients(handle.db, empMumbai);
    expect(empClients.items).toEqual([]);

    // Branch Overview: Owner sees both branches; Manager sees ONLY Mumbai HQ
    expect((await listBranches(handle.db, mgrMumbai)).map((b) => b.id)).toEqual([hq.id]);

    const ownerOverview = await getBranchOverviewMetrics(handle.db, ownerCtx);
    expect(ownerOverview.length).toBe(2);
    const mumMetric = ownerOverview.find((r) => r.branchId === hq.id)!;
    expect(mumMetric.clientsCount).toBe(1);
    expect(mumMetric.leadsCount).toBe(1);
    expect(mumMetric.staffCount).toBe(2);
    expect(mumMetric.collectedPaise).toBe(1299900);

    const mgrOverview = await getBranchOverviewMetrics(handle.db, mgrMumbai);
    expect(mgrOverview.length).toBe(1);
    expect(mgrOverview[0].branchId).toBe(hq.id);

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'branch.user_assigned')).toBe(true);
  });
});
