import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { clients, notifications } from '@/db/schema';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import { sendPaymentReceiptConfirmation } from '@/modules/messaging-automation/dunning';
import {
  resolveClientOwnerAndManagerUserIds,
  resolveClientPortalUserIds,
  sendWebPushToUsers,
} from '@/modules/support-notifications/push';

/**
 * Best-effort post-commit handler after any payment is recorded or captured.
 * Sends sound-enabled Web Push notifications to both Client & Agency Staff and dispatches a thank-you receipt.
 */
export async function handlePaymentSettlementSideEffects(
  db: AppDatabase,
  params: {
    clientId: string;
    invoiceId: string | null;
    invoiceNo: string | null;
    paymentId: string;
    amountPaise: number;
    mode: string;
    reference?: string | null;
    isFullyPaid: boolean;
    notifyStaff?: boolean;
  },
): Promise<void> {
  try {
    const [clientRow] = await db
      .select({ businessName: clients.businessName })
      .from(clients)
      .where(eq(clients.id, params.clientId))
      .limit(1);
    const amountFormatted = formatInrFromPaise(params.amountPaise);
    const clientName = clientRow?.businessName ?? 'Client';

    const clientUserIds = await resolveClientPortalUserIds(db, params.clientId);
    const staffUserIds = params.notifyStaff
      ? await resolveClientOwnerAndManagerUserIds(db, params.clientId)
      : [];

    if (staffUserIds.length > 0) {
      await db.insert(notifications).values(
        staffUserIds.map((uid) => ({
          userId: uid,
          type: 'payment_received',
          title: `Payment Received: ${amountFormatted} (${clientName})`,
          body: `${params.invoiceNo ? `Invoice ${params.invoiceNo} • ` : ''}${params.mode.toUpperCase()}${params.reference ? ` • Ref ${params.reference}` : ''}`,
        })),
      );
    }

    await Promise.allSettled([
      clientUserIds.length > 0
        ? sendWebPushToUsers(db, clientUserIds, {
            title: `Payment Confirmed: ${amountFormatted}`,
            body: params.invoiceNo
              ? `Thank you! Invoice ${params.invoiceNo} payment confirmed.`
              : 'Thank you! Your payment has been confirmed.',
            url: '/my-payments',
            tag: `payment-confirmed-${params.paymentId}`,
            soundCue: 'payment',
          })
        : Promise.resolve(),
      staffUserIds.length > 0
        ? sendWebPushToUsers(db, staffUserIds, {
            title: `Payment Received: ${amountFormatted}`,
            body: `${clientName}${params.invoiceNo ? ` (${params.invoiceNo})` : ''} paid via ${params.mode.toUpperCase()}.`,
            url: '/admin/payments',
            tag: `payment-received-${params.paymentId}`,
            soundCue: 'payment',
          })
        : Promise.resolve(),
      sendPaymentReceiptConfirmation(db, params),
    ]);
  } catch {
    // Never let post-commit notification errors break confirmed payment responses
  }
}
