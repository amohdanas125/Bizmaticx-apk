import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { sendWebPushToUsers } from '@/modules/support-notifications/push';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const targetUrl = ctx.role === 'client' ? '/my-payments' : '/admin/reminders';
    const summary = await sendWebPushToUsers(getDb(), [ctx.userId], {
      title: 'BizmaticX Payment Reminder',
      body: "It's time to pay BizmaticX — BizmaticX ke payment ka time aa chuka hai, kripya payment poora karein.",
      url: targetUrl,
      tag: 'bizmaticx-test-alert',
      soundCue: 'payment',
      voiceCue: 'payment_due',
    });

    return Response.json({ data: summary });
  } catch (error) {
    return handleRouteError(error);
  }
}
