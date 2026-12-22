'use client';

import { BellRing, Loader2 } from 'lucide-react';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';

export interface VoiceAlertResultPayload {
  clientId: string;
  businessName: string;
  clientUsersCount: number;
  pushSentCount: number;
  outstandingPaise: number;
}

export async function triggerClientVoiceAlertRequest(
  clientId: string,
  businessName: string,
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(`/api/clients/${clientId}/voice-alert`, { method: 'POST' });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        message: json?.error?.message ?? `Failed to send voice alert to ${businessName}`,
      };
    }
    const data = json?.data as VoiceAlertResultPayload | undefined;
    const pushCount = data?.pushSentCount ?? 0;
    const usersCount = data?.clientUsersCount ?? 1;
    const dueLabel =
      (data?.outstandingPaise ?? 0) > 0
        ? ` (Unpaid ${formatInrFromPaise(data!.outstandingPaise)})`
        : '';
    return {
      ok: true,
      message:
        pushCount > 0
          ? `Voice payment alert sent to ${businessName}${dueLabel}: ${pushCount} device push(es) & ${usersCount} portal alert(s).`
          : `Payment voice notification sent to ${businessName}${dueLabel} (${usersCount} portal login). Client device push rings once enabled or APK signed in.`,
    };
  } catch {
    return { ok: false, message: `Network error while alerting ${businessName}` };
  }
}

/**
 * Displays Monthly (Blue), Paid (Green), and Unpaid (Red) billing metrics
 * consistently across client cards, table rows, and detail profiles.
 */
export function ClientFinanceSummaryStrip({
  monthlyPaise,
  paidPaise,
  unpaidPaise,
  compact = false,
}: {
  monthlyPaise: number;
  paidPaise: number;
  unpaidPaise: number;
  compact?: boolean;
}) {
  const items = [
    {
      label: 'Monthly',
      value: formatInrFromPaise(monthlyPaise),
      boxCls: 'bmx-stat-monthly',
      valCls: 'bmx-amt-monthly',
    },
    {
      label: 'Paid',
      value: formatInrFromPaise(paidPaise),
      boxCls: 'bmx-stat-paid',
      valCls: 'bmx-amt-paid',
    },
    {
      label: 'Unpaid',
      value: formatInrFromPaise(unpaidPaise),
      boxCls: 'bmx-stat-unpaid',
      valCls: 'bmx-amt-unpaid',
    },
  ] as const;

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {items.map((item) => (
          <span
            key={item.label}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${item.boxCls}`}
          >
            <span className="text-[10px] font-medium text-[var(--bmx-ink-muted)]">{item.label}:</span>
            <span data-bmx-keep="true" className={`tabular-nums font-bold ${item.valCls}`}>
              {item.value}
            </span>
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 gap-1.5">
      {items.map((item) => (
        <div
          key={item.label}
          className={`rounded-xl border px-2 py-1.5 text-center ${item.boxCls}`}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--bmx-ink-muted)]">
            {item.label}
          </p>
          <p
            data-bmx-keep="true"
            className={`tabular-nums mt-0.5 truncate text-xs font-extrabold ${item.valCls}`}
          >
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * Super Admin 1-click Bell button to dispatch an instant payment voice reminder
 * ("BizmaticX ke payment ka time ho chuka hai...") to all portal logins & devices for a client.
 */
export function SendClientVoiceAlertButton({
  clientId,
  businessName,
  busy = false,
  showLabel = false,
  onSend,
}: {
  clientId: string;
  businessName: string;
  busy?: boolean;
  showLabel?: boolean;
  onSend: (clientId: string, businessName: string) => void;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onSend(clientId, businessName)}
      aria-label={`Send voice payment alert to ${businessName}`}
      title={`Send payment voice alert to ${businessName}`}
      className="bmx-stat-unpaid bmx-amt-unpaid inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition hover:brightness-95 disabled:opacity-55"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
      {showLabel && <span>{busy ? 'Sending...' : 'Send Voice Alert'}</span>}
    </button>
  );
}
