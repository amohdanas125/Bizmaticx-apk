import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import type { AuthContext } from '@/modules/identity-access/types';
import {
  assignClientUser,
  assignContractToClient,
  createClient,
  createClientContractRequest,
  createPackageTemplate,
  getClientById,
  getClientPackageView,
  listClients,
  listPackages,
  reviewClientContractRequest,
  reviewContractApproval,
  updateContractOrProposeEdit,
  updateDeliverableUsage,
  updatePackageTemplate,
} from '@/modules/clients-packages/service';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import { auditLogs } from '@/db/schema';

describe('clients-packages/service (PGlite PostgreSQL)', () => {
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
    const ownerLogin = await loginWithCredentials(
      handle.db,
      { identifier: 'owner@bizmaticx.com', password: 'OwnerPassword!2026' },
      { ipAddress: '127.0.0.1' },
    );
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    const mgrCreated = await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Manager User',
      username: 'mgr_user',
      role: 'admin_manager',
      temporaryPassword: 'TempManager!2026',
    });
    const mgrLogin1 = await loginWithCredentials(handle.db, {
      identifier: 'mgr_user',
      password: 'TempManager!2026',
    });
    const mgrCtx1 = (await authenticateSessionToken(handle.db, mgrLogin1.rawToken))!;
    await changePassword(handle.db, mgrCtx1, {
      currentPassword: 'TempManager!2026',
      newPassword: 'ManagerReady!2026',
    });
    const mgrCtx = (await authenticateSessionToken(handle.db, mgrLogin1.rawToken))!;

    const empCreated = await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Editor Emp',
      username: 'emp_editor',
      role: 'employee',
      temporaryPassword: 'TempEditor!2026',
    });
    const empLogin1 = await loginWithCredentials(handle.db, {
      identifier: 'emp_editor',
      password: 'TempEditor!2026',
    });
    const empCtx1 = (await authenticateSessionToken(handle.db, empLogin1.rawToken))!;
    await changePassword(handle.db, empCtx1, {
      currentPassword: 'TempEditor!2026',
      newPassword: 'EditorReady!2026',
    });
    const empCtx = (await authenticateSessionToken(handle.db, empLogin1.rawToken))!;

    return {
      ownerCtx,
      mgrCtx,
      mgrId: mgrCreated.user.id,
      empCtx,
      empId: empCreated.user.id,
    };
  }

  async function createReadyClientUser(
    ownerCtx: AuthContext,
    clientId: string,
    username: string,
  ): Promise<AuthContext> {
    await createUserByAdmin(handle.db, ownerCtx, {
      name: `User ${username}`,
      username,
      role: 'client',
      clientId,
      temporaryPassword: 'TempClient!2026',
    });
    const login = await loginWithCredentials(handle.db, {
      identifier: username,
      password: 'TempClient!2026',
    });
    const tempCtx = (await authenticateSessionToken(handle.db, login.rawToken))!;
    await changePassword(handle.db, tempCtx, {
      currentPassword: 'TempClient!2026',
      newPassword: 'ClientReady!2026',
    });
    return (await authenticateSessionToken(handle.db, login.rawToken))!;
  }

  it('enforces client assignment scoping across Owner, Manager, Employee, and Client', async () => {
    const { ownerCtx, mgrCtx, empCtx, empId } = await setupActors();

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Foods',
      contactName: 'Amit',
      phone: '9800000001',
      status: 'active',
    });
    const clientB = await createClient(handle.db, mgrCtx, {
      businessName: 'Beta Retail',
      contactName: 'Riya',
      phone: '9800000002',
      status: 'active',
    });

    // Owner sees both; Manager sees only clientB (auto-assigned on creation); Employee sees 0 initially
    expect((await listClients(handle.db, ownerCtx)).items).toHaveLength(2);
    expect((await listClients(handle.db, mgrCtx)).items.map((c) => c.id)).toEqual([clientB.id]);
    expect((await listClients(handle.db, empCtx)).items).toHaveLength(0);

    await expect(getClientById(handle.db, mgrCtx, clientA.id)).rejects.toMatchObject({ status: 403 });

    // Owner assigns empId to clientA
    await assignClientUser(handle.db, ownerCtx, clientA.id, empId);
    expect((await listClients(handle.db, empCtx)).items.map((c) => c.id)).toEqual([clientA.id]);

    const clientACtx = await createReadyClientUser(ownerCtx, clientA.id, 'alpha_login');
    await expect(getClientById(handle.db, clientACtx, clientB.id)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('restricts package template creation/edits to Owner and preserves old contract snapshots', async () => {
    const { ownerCtx, mgrCtx, empCtx } = await setupActors();

    await expect(
      createPackageTemplate(handle.db, mgrCtx, {
        name: 'Rogue Template',
        durationDays: 30,
        templatePricePaise: 1_000_000,
        adManagementFeePaise: 0,
        platforms: ['Instagram'],
        defaultDeliverables: [],
        active: true,
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(listPackages(handle.db, empCtx)).rejects.toMatchObject({ status: 403 });

    const pkg = await createPackageTemplate(handle.db, ownerCtx, {
      name: 'Growth Reels Plan',
      durationDays: 30,
      templatePricePaise: 2_500_000,
      adManagementFeePaise: 500_000,
      platforms: ['Instagram', 'Facebook'],
      defaultDeliverables: [
        { serviceName: 'Monthly Reels', quantity: 12, period: 'monthly' },
        { serviceName: 'Meta Ad Management', quantity: null, period: 'monthly' },
      ],
      active: true,
    });
    expect(pkg.version).toBe(1);
    expect((await listPackages(handle.db, mgrCtx)).length).toBe(1);

    const client = await createClient(handle.db, ownerCtx, {
      businessName: 'Snap Client',
      contactName: 'Neha',
      phone: '9800000003',
      status: 'active',
    });

    const contract = await assignContractToClient(handle.db, ownerCtx, {
      clientId: client.id,
      packageId: pkg.id,
      discountPaise: 0,
      startDate: '2026-12-01',
    });
    expect(contract.agreedPricePaise).toBe(2_500_000);
    expect(contract.packageVersion).toBe(1);

    // Owner updates template price -> existing contract must stay unchanged
    const updatedPkg = await updatePackageTemplate(handle.db, ownerCtx, pkg.id, {
      templatePricePaise: 4_000_000,
    });
    expect(updatedPkg.version).toBe(2);

    const view = await getClientPackageView(
      handle.db,
      await createReadyClientUser(ownerCtx, client.id, 'snap_client'),
    );
    expect(view.activeContract?.agreedPricePaise).toBe(2_500_000);
    expect(view.activeContract?.deliverables).toHaveLength(2);
    expect(view.activeContract?.deliverables[0].remainingCount).toBe(12);
    expect(view.activeContract?.deliverables[1].remainingCount).toBeNull();
  });

  it('requires Owner approval for every Manager-proposed contract and edit without mutating live terms', async () => {
    const { ownerCtx, mgrCtx } = await setupActors();

    const pkg = await createPackageTemplate(handle.db, ownerCtx, {
      name: 'Starter Social',
      durationDays: 30,
      templatePricePaise: 1_500_000,
      adManagementFeePaise: 0,
      platforms: ['Instagram'],
      defaultDeliverables: [{ serviceName: 'Static Posts', quantity: 8, period: 'monthly' }],
      active: true,
    });

    const client = await createClient(handle.db, mgrCtx, {
      businessName: 'Managed Client',
      contactName: 'Karan',
      phone: '9800000004',
      status: 'active',
    });

    // Manager assigns standard template -> MUST start in pending_owner_approval
    const proposed = await assignContractToClient(handle.db, mgrCtx, {
      clientId: client.id,
      packageId: pkg.id,
      discountPaise: 0,
      startDate: '2026-12-01',
    });
    expect(proposed.approvalStatus).toBe('pending_owner_approval');
    expect(proposed.displayStatus).toBe('Pending Approval');

    // Manager cannot approve their own proposal
    await expect(
      reviewContractApproval(handle.db, mgrCtx, proposed.id, { decision: 'approve' }),
    ).rejects.toMatchObject({ status: 403 });

    // Owner approves -> becomes active
    const approved = await reviewContractApproval(handle.db, ownerCtx, proposed.id, {
      decision: 'approve',
    });
    expect(approved.approvalStatus).toBe('approved');
    expect(approved.displayStatus).toBe('Active');

    // Manager proposes a discount edit -> active price must NOT change until Owner approves
    const editProposed = await updateContractOrProposeEdit(handle.db, mgrCtx, approved.id, {
      discountPaise: 300_000,
      statusReason: 'Festive discount requested',
    });
    expect(editProposed.netPricePaise).toBe(1_500_000);
    expect(editProposed.approvalStatus).toBe('pending_owner_approval');
    expect(editProposed.pendingPatch?.discountPaise).toBe(300_000);

    // Owner approves the edit -> net price updates and version increments
    const editApproved = await reviewContractApproval(handle.db, ownerCtx, approved.id, {
      decision: 'approve',
    });
    expect(editApproved.discountPaise).toBe(300_000);
    expect(editApproved.netPricePaise).toBe(1_200_000);
    expect(editApproved.version).toBe(2);
    expect(editApproved.pendingPatch).toBeNull();
  });

  it('tracks deliverable usage and enforces Client A vs B isolation on package requests', async () => {
    const { ownerCtx, empCtx, empId } = await setupActors();

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Client A Co',
      contactName: 'A',
      phone: '9800000010',
      status: 'active',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Client B Co',
      contactName: 'B',
      phone: '9800000011',
      status: 'active',
    });

    await assignClientUser(handle.db, ownerCtx, clientA.id, empId);

    const contractA = await assignContractToClient(handle.db, ownerCtx, {
      clientId: clientA.id,
      packageName: 'Custom Reel Pack',
      agreedPricePaise: 2_000_000,
      discountPaise: 200_000,
      durationDays: 30,
      startDate: '2026-12-01',
      deliverables: [{ serviceName: 'Reels', quantity: 10, period: 'monthly' }],
    });
    const contractB = await assignContractToClient(handle.db, ownerCtx, {
      clientId: clientB.id,
      packageName: 'Client B Pack',
      agreedPricePaise: 3_000_000,
      discountPaise: 0,
      durationDays: 30,
      startDate: '2026-12-01',
      deliverables: [],
    });

    // Assigned employee updates deliverable usage on Client A
    const updatedDel = await updateDeliverableUsage(
      handle.db,
      empCtx,
      contractA.deliverables[0].id,
      4,
    );
    expect(updatedDel.usageCount).toBe(4);
    expect(updatedDel.remainingCount).toBe(6);

    const clientACtx = await createReadyClientUser(ownerCtx, clientA.id, 'client_a_user');
    // Client cannot update deliverable usage
    await expect(
      updateDeliverableUsage(handle.db, clientACtx, contractA.deliverables[0].id, 0),
    ).rejects.toMatchObject({ status: 403 });

    // Client A cannot submit request on Client B's contract
    await expect(
      createClientContractRequest(handle.db, clientACtx, {
        contractId: contractB.id,
        requestType: 'renewal',
        details: 'Attempt cross-tenant request',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Client A submits valid renewal request, Owner approves
    const req = await createClientContractRequest(handle.db, clientACtx, {
      contractId: contractA.id,
      requestType: 'add_on',
      details: 'Please add 4 extra shoot reels for December',
    });
    expect(req.status).toBe('open');

    const reviewed = await reviewClientContractRequest(handle.db, ownerCtx, req.id, {
      status: 'approved',
      reviewNotes: 'Approved by Owner for billing in Module 3',
    });
    expect(reviewed.status).toBe('approved');

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'contract.created')).toBe(true);
    expect(logs.some((l) => l.action === 'deliverable.usage_updated')).toBe(true);
    expect(logs.some((l) => l.action === 'contract_request.created')).toBe(true);
    expect(logs.some((l) => l.action === 'contract_request.reviewed')).toBe(true);
  });

  it('seeds Ignite, Elevate, and Dominate packages idempotently and snapshots included ad budget', async () => {
    const { ownerCtx } = await setupActors();

    const firstSeed = await seedDefaultPackages(handle.db, ownerCtx.userId);
    expect(firstSeed.createdNames).toEqual(['Ignite', 'Elevate', 'Dominate']);

    const secondSeed = await seedDefaultPackages(handle.db, ownerCtx.userId);
    expect(secondSeed.createdNames).toEqual([]);

    const allPackages = await listPackages(handle.db, ownerCtx);
    const ignite = allPackages.find((p) => p.name === 'Ignite');
    const elevate = allPackages.find((p) => p.name === 'Elevate');
    const dominate = allPackages.find((p) => p.name === 'Dominate');

    expect(ignite?.templatePricePaise).toBe(1_299_900);
    expect(ignite?.includedAdBudgetPaise).toBe(0);
    expect(elevate?.templatePricePaise).toBe(1_999_900);
    expect(elevate?.includedAdBudgetPaise).toBe(0);
    expect(dominate?.templatePricePaise).toBe(2_999_900);
    expect(dominate?.includedAdBudgetPaise).toBe(500_000);

    const client = await createClient(handle.db, ownerCtx, {
      businessName: 'Dominate Client',
      contactName: 'Owner',
      phone: '9800000099',
      status: 'active',
    });

    const contract = await assignContractToClient(handle.db, ownerCtx, {
      clientId: client.id,
      packageId: dominate!.id,
      discountPaise: 0,
      startDate: '2026-12-09',
    });
    expect(contract.includedAdBudgetPaise).toBe(500_000);
    expect(contract.deliverables.some((d) => d.serviceName === 'Meta Ads Setup (Unlimited)' && d.quantity === null)).toBe(true);
  });
});
