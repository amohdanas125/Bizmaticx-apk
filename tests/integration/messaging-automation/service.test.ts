import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLogs } from '@/db/schema';
import { createInvoice } from '@/modules/billing-payments/service';
import { addDaysIso, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import {
  assignClientUser,
  assignContractToClient,
  createClient,
} from '@/modules/clients-packages/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  createMessageTemplate,
  dispatchReminder,
  generateReminderDrafts,
  listReminderDispatches,
  seedDefaultMessageTemplates,
  updateReminderDraft,
} from '@/modules/messaging-automation/service';
import { createShoot } from '@/modules/operations-shoots/service';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';

describe('messaging-automation/service (PGlite PostgreSQL)', () => {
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
    await seedDefaultMessageTemplates(handle.db, owner.id);

    const ownerLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Brand',
      contactName: 'Riya Verma',
      phone: '9800000101',
      email: 'riya@alpha.in',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Brand',
      contactName: 'Karan Mehta',
      phone: '9800000102',
      email: 'karan@beta.in',
    });

    async function makeReadyUser(
      role: 'admin_manager' | 'employee' | 'client',
      username: string,
      clientId?: string,
    ) {
      await createUserByAdmin(handle.db, ownerCtx, {
        name: username,
        username,
        role,
        clientId: clientId ?? null,
        temporaryPassword: 'TempPass!2026',
      });
      const login = await loginWithCredentials(handle.db, {
        identifier: username,
        password: 'TempPass!2026',
      });
      const tempCtx = (await authenticateSessionToken(handle.db, login.rawToken))!;
      await changePassword(handle.db, tempCtx, {
        currentPassword: 'TempPass!2026',
        newPassword: 'ReadyPass!2026',
      });
      return (await authenticateSessionToken(handle.db, login.rawToken))!;
    }

    const mgrCtx = await makeReadyUser('admin_manager', 'mgr_reminders');
    await assignClientUser(handle.db, ownerCtx, clientA.id, mgrCtx.userId);
    const empCtx = await makeReadyUser('employee', 'emp_reminders');
    const clientACtx = await makeReadyUser('client', 'client_a_reminders', clientA.id);

    return { ownerCtx, mgrCtx, empCtx, clientACtx, clientA, clientB };
  }

  it('enforces Owner-only templates, manager scoping, idempotent draft generation, and audit-logged dispatch', async () => {
    const { ownerCtx, mgrCtx, empCtx, clientACtx, clientA, clientB } = await setupActors();

    // Non-owner blocked from creating templates; client/employee blocked from queue
    await expect(
      createMessageTemplate(handle.db, mgrCtx, {
        name: 'Mgr Template',
        triggerType: 'custom',
        channel: 'whatsapp',
        bodyTemplate: 'Hello {{contact_name}}',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(listReminderDispatches(handle.db, empCtx)).rejects.toMatchObject({ status: 403 });
    await expect(listReminderDispatches(handle.db, clientACtx)).rejects.toMatchObject({
      status: 403,
    });

    const today = getIstTodayIso();
    // Seed triggers for Client A AND Client B
    await assignContractToClient(handle.db, ownerCtx, {
      clientId: clientA.id,
      packageName: 'Ignite',
      agreedPricePaise: 1299900,
      durationDays: 30,
      startDate: addDaysIso(today, -28),
      endDate: addDaysIso(today, 2),
    });
    await createInvoice(handle.db, ownerCtx, {
      clientId: clientA.id,
      issueDate: today,
      dueDate: addDaysIso(today, 3),
      discountPaise: 0,
      lineItems: [
        {
          description: 'Ignite Plan',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1299900,
        },
      ],
    });
    await createShoot(handle.db, ownerCtx, {
      clientId: clientA.id,
      title: 'Alpha Studio Shoot',
      shootDate: addDaysIso(today, 2),
      shootTime: '11:00',
      location: 'Studio 1',
      crewUserIds: [],
    });

    // Unassigned Client B invoice must NOT appear in Manager batch
    await createInvoice(handle.db, ownerCtx, {
      clientId: clientB.id,
      issueDate: today,
      dueDate: addDaysIso(today, 3),
      discountPaise: 0,
      lineItems: [
        {
          description: 'Beta Plan',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1999900,
        },
      ],
    });

    const batch1 = await generateReminderDrafts(handle.db, mgrCtx, {
      channels: ['whatsapp', 'email'],
    });
    expect(batch1.createdCount).toBeGreaterThanOrEqual(4);
    expect(batch1.drafts.every((d) => d.clientId === clientA.id)).toBe(true);
    expect(batch1.drafts.some((d) => d.triggerType === 'payment_due')).toBe(true);
    expect(batch1.drafts.some((d) => d.triggerType === 'package_expiring')).toBe(true);
    expect(batch1.drafts.some((d) => d.triggerType === 'shoot_reminder')).toBe(true);

    // Same-day rerun skips duplicates cleanly
    const batch2 = await generateReminderDrafts(handle.db, mgrCtx, {
      channels: ['whatsapp', 'email'],
    });
    expect(batch2.createdCount).toBe(0);
    expect(batch2.skippedDuplicateCount).toBe(batch1.createdCount);

    // Manager edits draft & approves dispatch
    const waPaymentDraft = batch1.drafts.find(
      (d) => d.triggerType === 'payment_due' && d.channel === 'whatsapp',
    )!;
    const edited = await updateReminderDraft(handle.db, mgrCtx, waPaymentDraft.id, {
      renderedBody: `${waPaymentDraft.renderedBody} [Edited by Manager]`,
    });
    expect(edited.renderedBody).toContain('[Edited by Manager]');

    const sent = await dispatchReminder(handle.db, mgrCtx, waPaymentDraft.id);
    expect(sent.status).toBe('sent');
    expect(sent.deliveryMode).toBe('wa_me_fallback');
    expect(sent.waMeUrl).toContain('https://wa.me/919800000101');
    expect(sent.sentAt).toBeInstanceOf(Date);

    // Double-dispatch blocked (409)
    await expect(dispatchReminder(handle.db, mgrCtx, waPaymentDraft.id)).rejects.toMatchObject({
      status: 409,
    });

    // Owner generates for Client B; Manager cannot touch Client B dispatch (403)
    const ownerBatchB = await generateReminderDrafts(handle.db, ownerCtx, {
      clientId: clientB.id,
      channels: ['whatsapp'],
    });
    expect(ownerBatchB.createdCount).toBeGreaterThanOrEqual(1);
    const clientBDraft = ownerBatchB.drafts[0];
    await expect(dispatchReminder(handle.db, mgrCtx, clientBDraft.id)).rejects.toMatchObject({
      status: 403,
    });

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'reminder_dispatch.sent')).toBe(true);
  });
});
