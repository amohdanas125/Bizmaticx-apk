import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLogs, notifications, reminderDispatches } from '@/db/schema';
import {
  completePublicSandboxPaymentByToken,
  createPublicGatewayOrderByToken,
  getPublicInvoicePreviewByToken,
  listProofSubmissions,
  reviewProofSubmission,
  submitPublicProofByToken,
} from '@/modules/billing-payments/pay-links';
import { getOrCreateInvoicePayToken } from '@/modules/billing-payments/pay-token-store';
import { createInvoice, updateInvoiceReminderSettings } from '@/modules/billing-payments/service';
import { createClient, updateClient } from '@/modules/clients-packages/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  dispatchIssuedInvoiceNotification,
  runAutomatedPaymentDunning,
  sendManualClientVoiceAlert,
} from '@/modules/messaging-automation/dunning';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { seedDefaultMessageTemplates } from '@/modules/messaging-automation/service';
import {
  getPushStatusForUser,
  removePushSubscription,
  savePushSubscription,
  updatePushSoundPreference,
} from '@/modules/support-notifications/push';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';

describe('messaging-automation/dunning & public pay portal (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function setupEnv() {
    const owner = await seedOwnerAccount(handle.db, {
      name: 'Owner User',
      email: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    await seedDefaultMessageTemplates(handle.db, owner.id);

    const ownerLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    const client = await createClient(handle.db, ownerCtx, {
      businessName: 'Dunning Brand',
      contactName: 'Amit Rao',
      phone: '9822200111',
      email: 'amit@dunning.in',
    });

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Amit Portal',
      username: 'amit_portal',
      role: 'client',
      clientId: client.id,
      temporaryPassword: 'TempClient!2026',
    });
    const clientLogin = await loginWithCredentials(handle.db, {
      identifier: 'amit_portal',
      password: 'TempClient!2026',
    });
    const clientTmp = (await authenticateSessionToken(handle.db, clientLogin.rawToken))!;
    await changePassword(handle.db, clientTmp, {
      currentPassword: 'TempClient!2026',
      newPassword: 'ReadyClient!2026',
    });
    const clientCtx = (await authenticateSessionToken(handle.db, clientLogin.rawToken))!;

    return { ownerCtx, clientCtx, client };
  }

  it('runs dunning stages until paid, holds on UTR proof, cancels drafts and stops on settlement', async () => {
    const { ownerCtx, client } = await setupEnv();

    // Invoice due on Wednesday 2026-12-16
    const inv = await createInvoice(handle.db, ownerCtx, {
      clientId: client.id,
      issueDate: '2026-12-10',
      dueDate: '2026-12-16',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Elevate Monthly Retainer',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1999900,
        },
      ],
    });

    // 1. Sunday run respects business hours when forceOutsideHours is false
    const sundaySkip = await runAutomatedPaymentDunning(handle.db, {
      now: new Date('2026-12-13T06:00:00Z'), // Sunday IST
      forceOutsideHours: false,
    });
    expect(sundaySkip.skippedOutsideHours).toBe(true);
    expect(sundaySkip.sentCount).toBe(0);

    // 2. Monday 2026-12-14 (T-2, inside -3..-1 window) -> fires T-3 courtesy email
    const monMorning = new Date('2026-12-14T06:00:00Z'); // 11:30 IST Monday
    const runTMinus3 = await runAutomatedPaymentDunning(handle.db, {
      now: monMorning,
      forceOutsideHours: false,
    });
    expect(runTMinus3.sentCount).toBe(1);
    expect(runTMinus3.details[0]).toMatchObject({ stage: 'T-3', outcome: 'sent' });

    // 3. Re-running same day does NOT duplicate T-3
    const rerunSameDay = await runAutomatedPaymentDunning(handle.db, {
      now: monMorning,
      forceOutsideHours: false,
    });
    expect(rerunSameDay.sentCount).toBe(0);
    expect(rerunSameDay.skippedAlreadyDispatchedCount).toBe(1);

    // 4. VIP Draft-Only client mode creates draft instead of sending, then can be restored
    await updateClient(handle.db, ownerCtx, client.id, { reminderMode: 'draft_only' });
    const dueMorning = new Date('2026-12-16T06:00:00Z'); // Wednesday 11:30 IST (T0)
    const runDraftOnly = await runAutomatedPaymentDunning(handle.db, {
      now: dueMorning,
      forceOutsideHours: false,
    });
    expect(runDraftOnly.draftedCount).toBe(2); // Email + WhatsApp drafts created for T0

    // 5. Public 1-click Pay Link preview & UTR submission puts invoice on automatic hold
    const token = await getOrCreateInvoicePayToken(handle.db, inv.id, client.id);
    const preview = await getPublicInvoicePreviewByToken(handle.db, token);
    expect(preview.invoiceNo).toBe(inv.invoiceNo);
    expect(preview.outstandingPaise).toBe(1999900);

    await submitPublicProofByToken(handle.db, token, {
      amountPaise: 1000000,
      mode: 'upi',
      reference: 'UTR4321987654',
      paidAt: '2026-12-16',
      notes: 'Partial transfer via GPay',
    });

    const pausedWhileProofPending = await runAutomatedPaymentDunning(handle.db, {
      now: new Date('2026-12-19T06:00:00Z'), // Saturday T+3
      forceOutsideHours: false,
    });
    expect(pausedWhileProofPending.skippedPendingProofCount).toBe(1);
    expect(pausedWhileProofPending.sentCount).toBe(0);

    // 6. Owner approves partial proof -> outstanding becomes 9,99,900 paise
    const proofs = await listProofSubmissions(handle.db, ownerCtx, 'pending_review');
    expect(proofs).toHaveLength(1);
    const approvedProof = await reviewProofSubmission(handle.db, ownerCtx, proofs[0].id, {
      decision: 'approve',
    });
    expect(approvedProof.status).toBe('approved');

    // 7. Pause toggle on invoice skips dunning, then resuming allows T+7 when overdue
    await updateInvoiceReminderSettings(handle.db, ownerCtx, inv.id, {
      autoRemindersPaused: true,
      remindersPauseReason: 'Promised Friday',
    });
    const pausedByFlag = await runAutomatedPaymentDunning(handle.db, {
      now: new Date('2026-12-23T06:00:00Z'),
      forceOutsideHours: false,
    });
    expect(pausedByFlag.skippedPausedCount).toBe(1);

    await updateInvoiceReminderSettings(handle.db, ownerCtx, inv.id, {
      autoRemindersPaused: false,
    });

    // 8. Client pays remaining 9,99,900 paise online via 1-click Pay Link (Sandbox Mode)
    await updateClient(handle.db, ownerCtx, client.id, { reminderMode: 'auto_send' });
    const session = await createPublicGatewayOrderByToken(handle.db, token);
    expect(session.amountPaise).toBe(999900);
    const settled = await completePublicSandboxPaymentByToken(
      handle.db,
      token,
      session.providerOrderId,
    );
    expect(settled.settled).toBe(true);

    // Confirm all pending draft reminders for this invoice were automatically cancelled!
    const allDispatches = await handle.db
      .select()
      .from(reminderDispatches)
      .where(eq(reminderDispatches.invoiceId, inv.id));
    expect(allDispatches.some((d) => d.status === 'draft')).toBe(false);
    expect(allDispatches.some((d) => d.dunningStage === 'payment_received')).toBe(true);

    // Future cron runs evaluate 0 open invoices (completely stopped on pay!)
    const afterPaidRun = await runAutomatedPaymentDunning(handle.db, {
      now: new Date('2026-12-26T06:00:00Z'),
      forceOutsideHours: false,
    });
    expect(afterPaidRun.evaluatedInvoicesCount).toBe(0);
    expect(afterPaidRun.sentCount).toBe(0);
  });

  it('stores, enforces always-on voice alerts for clients, allows owner toggle, and deletes Web Push subscriptions', async () => {
    const { ownerCtx, clientCtx, client } = await setupEnv();

    const initial = await getPushStatusForUser(handle.db, clientCtx);
    expect(initial.subscriptionCount).toBe(0);
    expect(initial.soundEnabled).toBe(true);
    expect(initial.voiceMode).toBe('bilingual');

    // Voice mode preference persists per user even before registering a device push subscription
    const updatedMode = await updatePushSoundPreference(handle.db, clientCtx, { voiceMode: 'hi' });
    expect(updatedMode.voiceMode).toBe('hi');

    await savePushSubscription(handle.db, clientCtx, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/example-device-1',
      keys: {
        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
      userAgent: 'Test Browser',
      soundEnabled: false,
    });

    // Client users cannot mute voice reminders or downgrade to chime-only
    const active = await getPushStatusForUser(handle.db, clientCtx);
    expect(active.subscriptionCount).toBe(1);
    expect(active.soundEnabled).toBe(true);
    expect(active.voiceMode).toBe('hi');

    const blockedMute = await updatePushSoundPreference(handle.db, clientCtx, {
      soundEnabled: false,
      voiceMode: 'chime',
    });
    expect(blockedMute.soundEnabled).toBe(true);
    expect(blockedMute.voiceMode).toBe('bilingual');

    // Owners/admins keep ability to mute or choose chime
    const ownerMuted = await updatePushSoundPreference(handle.db, ownerCtx, {
      soundEnabled: false,
      voiceMode: 'chime',
    });
    expect(ownerMuted.soundEnabled).toBe(false);
    expect(ownerMuted.voiceMode).toBe('chime');

    // Issuing an invoice whose due date is today/overdue triggers immediate voice flag
    const todayIso = getIstTodayIso();
    const dueTodayInv = await createInvoice(handle.db, ownerCtx, {
      clientId: client.id,
      issueDate: todayIso,
      dueDate: todayIso,
      discountPaise: 0,
      lineItems: [
        {
          description: 'Due Today Package Fee',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 500000,
        },
      ],
    });
    const dueRes = await dispatchIssuedInvoiceNotification(handle.db, {
      invoiceId: dueTodayInv.id,
      invoiceNo: dueTodayInv.invoiceNo,
      clientId: client.id,
      status: dueTodayInv.status,
      dueDate: dueTodayInv.dueDate,
      outstandingPaise: dueTodayInv.outstandingPaise,
      actorUserId: ownerCtx.userId,
    });
    expect(dueRes.voiceTriggered).toBe(true);

    const futureRes = await dispatchIssuedInvoiceNotification(handle.db, {
      invoiceId: dueTodayInv.id,
      invoiceNo: dueTodayInv.invoiceNo,
      clientId: client.id,
      status: dueTodayInv.status,
      dueDate: '2099-12-31',
      outstandingPaise: dueTodayInv.outstandingPaise,
      actorUserId: ownerCtx.userId,
    });
    expect(futureRes.voiceTriggered).toBe(false);

    // Super Admin 1-click bell sends immediate payment voice notification & audit log
    const manualAlert = await sendManualClientVoiceAlert(handle.db, {
      clientId: client.id,
      actorUserId: ownerCtx.userId,
    });
    expect(manualAlert.clientId).toBe(client.id);
    expect(manualAlert.clientUsersCount).toBe(1);
    expect(manualAlert.outstandingPaise).toBe(500000);

    const clientNotifs = await handle.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, clientCtx.userId));
    expect(
      clientNotifs.some(
        (n) =>
          n.type === 'payment_due' &&
          n.body.includes('BizmaticX ke payment ka time ho chuka hai'),
      ),
    ).toBe(true);

    const auditRows = await handle.db.select().from(auditLogs);
    expect(auditRows.some((a) => a.action === 'client.manual_voice_alert')).toBe(true);

    // Client without an active portal login yields clear 422 NO_CLIENT_LOGIN error
    const noLoginClient = await createClient(handle.db, ownerCtx, {
      businessName: 'No Login Studio',
      contactName: 'No Portal',
      phone: '9800009999',
    });
    await expect(
      sendManualClientVoiceAlert(handle.db, {
        clientId: noLoginClient.id,
        actorUserId: ownerCtx.userId,
      }),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });

    const removed = await removePushSubscription(
      handle.db,
      clientCtx,
      'https://fcm.googleapis.com/fcm/send/example-device-1',
    );
    expect(removed.removedCount).toBe(1);
  });
});
