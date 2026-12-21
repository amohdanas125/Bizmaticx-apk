'use client';

import {
  Check,
  ExternalLink,
  Mail,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Send,
  X,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  REMINDER_CHANNELS,
  REMINDER_TRIGGER_TYPES,
  type DunningRunSummary,
  type MessageTemplateRecord,
  type ReminderChannel,
  type ReminderDispatchRecord,
  type ReminderDispatchStatus,
  type ReminderTriggerType,
} from '@/modules/messaging-automation/types';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedMessageTemplate
  extends Omit<MessageTemplateRecord, 'createdAt' | 'updatedAt'> {
  createdAt: string;
  updatedAt: string;
}

export interface SerializedReminderDispatch
  extends Omit<ReminderDispatchRecord, 'sentAt' | 'createdAt' | 'updatedAt'> {
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const TRIGGER_LABELS: Record<ReminderTriggerType, string> = {
  payment_due: 'Payment Due',
  package_expiring: 'Package Expiring',
  shoot_reminder: 'Shoot Confirmation',
  work_review: 'Deliverable Review',
  custom: 'Custom',
};

const STATUS_BADGES: Record<ReminderDispatchStatus, string> = {
  draft: 'bg-amber-100 text-amber-800',
  sent: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-rose-100 text-rose-800',
  cancelled: 'bg-slate-200 text-slate-600',
};

export function RemindersManager({
  initialDispatches,
  initialTemplates,
  clients,
  currentUserRole,
}: {
  initialDispatches: SerializedReminderDispatch[];
  initialTemplates: SerializedMessageTemplate[];
  clients: { id: string; businessName: string }[];
  currentUserRole: Role;
}) {
  const isOwner = currentUserRole === 'super_admin';
  const [dispatches, setDispatches] = useState<SerializedReminderDispatch[]>(initialDispatches);
  const [templates, setTemplates] = useState<SerializedMessageTemplate[]>(initialTemplates);
  const [tab, setTab] = useState<'queue' | 'templates'>('queue');
  const [statusFilter, setStatusFilter] = useState<'all' | ReminderDispatchStatus>('draft');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customClientId, setCustomClientId] = useState(clients[0]?.id ?? '');
  const [customChannel, setCustomChannel] = useState<ReminderChannel>('whatsapp');
  const [customSubject, setCustomSubject] = useState('');
  const [customBody, setCustomBody] = useState('');

  const [tplName, setTplName] = useState('');
  const [tplTrigger, setTplTrigger] = useState<ReminderTriggerType>('payment_due');
  const [tplChannel, setTplChannel] = useState<ReminderChannel>('whatsapp');
  const [tplStage, setTplStage] = useState('');
  const [tplMetaName, setTplMetaName] = useState('');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');

  const [dunningReport, setDunningReport] = useState<DunningRunSummary | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const visibleDispatches = useMemo(() => {
    if (statusFilter === 'all') return dispatches;
    return dispatches.filter((d) => d.status === statusFilter);
  }, [dispatches, statusFilter]);

  async function refreshDispatches() {
    const res = await fetch('/api/reminders');
    const json = await res.json();
    if (res.ok && Array.isArray(json.data)) {
      setDispatches(json.data);
    }
  }

  async function handleGenerateDrafts() {
    setBusyKey('generate');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/reminders/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channels: ['whatsapp', 'email'] }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to generate drafts');
        return;
      }
      await refreshDispatches();
      setStatusFilter('draft');
      setSuccessMsg(
        `Generated ${json.data.createdCount} reminder draft(s) (${json.data.skippedDuplicateCount} existing skipped).`,
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRunDunning(dryRun: boolean) {
    setBusyKey(dryRun ? 'dunning-preview' : 'dunning-run');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/reminders/run-dunning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun, forceOutsideHours: true }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to execute automated dunning');
        return;
      }
      const summary = json.data as DunningRunSummary;
      setDunningReport(summary);
      if (!dryRun) {
        await refreshDispatches();
        setSuccessMsg(
          `Auto-Dunning completed: ${summary.sentCount} sent, ${summary.draftedCount} drafted, ${summary.pushSentCount} device push alert(s).`,
        );
      } else {
        setSuccessMsg(
          `Dry Run complete: evaluated ${summary.evaluatedInvoicesCount} unpaid invoice(s).`,
        );
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateCustom(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('custom');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: customClientId,
          channel: customChannel,
          subject: customChannel === 'email' ? customSubject : null,
          renderedBody: customBody,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to create draft');
        return;
      }
      setDispatches((prev) => [json.data, ...prev]);
      setCustomBody('');
      setCustomSubject('');
      setShowCustomForm(false);
      setStatusFilter('draft');
      setSuccessMsg('Custom reminder draft added for review.');
    } finally {
      setBusyKey(null);
    }
  }

  function startEdit(d: SerializedReminderDispatch) {
    setEditingId(d.id);
    setEditSubject(d.subject ?? '');
    setEditBody(d.renderedBody);
  }

  async function saveEdit(id: string) {
    setBusyKey(id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/reminders/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: editSubject || null,
          renderedBody: editBody,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Save failed');
        return;
      }
      setDispatches((prev) => prev.map((d) => (d.id === id ? json.data : d)));
      setEditingId(null);
      setSuccessMsg('Draft updated.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDispatch(id: string) {
    setBusyKey(id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/reminders/${id}/send`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Send failed');
        return;
      }
      const updated = json.data as SerializedReminderDispatch;
      setDispatches((prev) => prev.map((d) => (d.id === id ? updated : d)));
      setSuccessMsg(
        updated.status === 'sent'
          ? `Reminder dispatched via ${updated.deliveryMode}.`
          : `Dispatch failed: ${updated.errorMessage || 'Provider error'}`,
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCancelDraft(id: string) {
    setBusyKey(id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/reminders/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      const json = await res.json();
      if (res.ok) {
        setDispatches((prev) => prev.map((d) => (d.id === id ? json.data : d)));
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('tpl-create');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/reminders/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: tplName,
          triggerType: tplTrigger,
          channel: tplChannel,
          dunningStage: tplStage.trim() || null,
          metaTemplateName: tplChannel === 'whatsapp' && tplMetaName.trim() ? tplMetaName.trim() : null,
          subject: tplChannel === 'email' ? tplSubject : null,
          bodyTemplate: tplBody,
          isActive: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to create template');
        return;
      }
      setTemplates((prev) => [...prev, json.data]);
      setTplName('');
      setTplStage('');
      setTplMetaName('');
      setTplSubject('');
      setTplBody('');
      setSuccessMsg('Reminder template saved.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleTemplate(t: SerializedMessageTemplate) {
    const res = await fetch(`/api/reminders/templates/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !t.isActive }),
    });
    const json = await res.json();
    if (res.ok) {
      setTemplates((prev) => prev.map((item) => (item.id === t.id ? json.data : item)));
    }
  }

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="bmx-hero-mesh rounded-3xl p-6 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-200">
              <Zap className="h-3.5 w-3.5 text-amber-300" />
              Auto-Dunning Engine (Notify Until Paid)
            </div>
            <h2 className="mt-2.5 text-lg font-extrabold tracking-tight text-white">
              Automated Payment Follow-Ups & Alerts
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Polite-to-firm cadence: <span className="font-semibold text-white">T-3</span> (Courtesy) →{' '}
              <span className="font-semibold text-white">T0</span> (Due) →{' '}
              <span className="font-semibold text-white">T+3</span> (Follow-up) →{' '}
              <span className="font-semibold text-white">T+7 / +14 / +21</span> (Escalation) → Weekly until
              settled. Automatically holds on pending UTR proofs & stops on payment.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyKey === 'dunning-preview' || busyKey === 'dunning-run'}
              onClick={() => void handleRunDunning(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/15 disabled:opacity-50"
            >
              Preview Eligible
            </button>
            <button
              type="button"
              disabled={busyKey === 'dunning-run' || busyKey === 'dunning-preview'}
              onClick={() => void handleRunDunning(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-sky-400 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {busyKey === 'dunning-run' ? 'Dispatching...' : 'Run Auto-Dunning Now'}
            </button>
          </div>
        </div>

        {dunningReport && (
          <div className="tabular-nums mt-4 grid gap-2 rounded-2xl border border-white/15 bg-white/[0.06] p-3.5 text-xs text-slate-200 backdrop-blur-sm sm:grid-cols-3 lg:grid-cols-6">
            <div>Evaluated: <span className="font-bold text-white">{dunningReport.evaluatedInvoicesCount}</span></div>
            <div>Sent: <span className="font-bold text-emerald-300">{dunningReport.sentCount}</span></div>
            <div>Drafted (VIP): <span className="font-bold text-amber-300">{dunningReport.draftedCount}</span></div>
            <div>Paused: <span className="font-bold text-slate-300">{dunningReport.skippedPausedCount}</span></div>
            <div>UTR Hold: <span className="font-bold text-sky-300">{dunningReport.skippedPendingProofCount}</span></div>
            <div>Push Alerts: <span className="font-bold text-indigo-300">{dunningReport.pushSentCount}</span></div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
        <div className="bmx-tabs-strip">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === 'queue' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Review & Dispatch Queue ({dispatches.filter((d) => d.status === 'draft').length} draft)
          </button>
          <button
            type="button"
            onClick={() => setTab('templates')}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === 'templates' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Message Templates ({templates.length})
          </button>
        </div>

        {tab === 'queue' && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select
              aria-label="Filter dispatches by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ReminderDispatchStatus)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium sm:w-auto"
            >
              <option value="draft">Pending Review (Drafts)</option>
              <option value="sent">Sent</option>
              <option value="failed">Failed</option>
              <option value="all">All</option>
            </select>

            <button
              type="button"
              onClick={() => setShowCustomForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Custom Draft
            </button>

            <button
              type="button"
              disabled={busyKey === 'generate'}
              onClick={() => void handleGenerateDrafts()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {busyKey === 'generate' ? 'Scanning...' : 'Generate Due Drafts'}
            </button>
          </div>
        )}
      </div>

      {tab === 'queue' && showCustomForm && (
        <form
          onSubmit={handleCreateCustom}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-sm font-bold text-slate-900">Create Custom Reminder Draft</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={customClientId}
              onChange={(e) => setCustomClientId(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
            <select
              value={customChannel}
              onChange={(e) => setCustomChannel(e.target.value as ReminderChannel)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
            >
              {REMINDER_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          {customChannel === 'email' && (
            <input
              type="text"
              required
              value={customSubject}
              onChange={(e) => setCustomSubject(e.target.value)}
              placeholder="Email Subject"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          )}
          <textarea
            rows={3}
            required
            minLength={5}
            value={customBody}
            onChange={(e) => setCustomBody(e.target.value)}
            placeholder="Write message to preview before sending..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busyKey === 'custom'}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Draft to Queue
          </button>
        </form>
      )}

      {tab === 'queue' && (
        <div className="space-y-3">
          {visibleDispatches.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No reminders in this view. Click &ldquo;Generate Due Drafts&rdquo; to scan overdue
              invoices, expiring plans, shoots, and deliverable reviews.
            </div>
          ) : (
            visibleDispatches.map((d) => (
              <div
                key={d.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                        {d.channel === 'whatsapp' ? (
                          <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Mail className="h-3.5 w-3.5 text-sky-600" />
                        )}
                        {d.clientName}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {TRIGGER_LABELS[d.triggerType]}
                      </span>
                      {d.dunningStage && (
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                          {d.dunningStage}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                          STATUS_BADGES[d.status]
                        }`}
                      >
                        {d.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      To: {d.recipientName} ({d.recipientContact})
                      {d.deliveryMode ? ` • via ${d.deliveryMode}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(d.status === 'draft' || d.status === 'failed') && editingId !== d.id && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(d)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Edit Text
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === d.id}
                          onClick={() => void handleDispatch(d.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" /> Approve & Send
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === d.id}
                          onClick={() => void handleCancelDraft(d.id)}
                          aria-label="Cancel draft"
                          className="rounded-lg border border-rose-200 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    {d.waMeUrl && (
                      <a
                        href={d.waMeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <ExternalLink className="h-3 w-3" /> Open WhatsApp
                      </a>
                    )}
                  </div>
                </div>

                {editingId === d.id ? (
                  <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                    {d.channel === 'email' && (
                      <input
                        type="text"
                        value={editSubject}
                        onChange={(e) => setEditSubject(e.target.value)}
                        placeholder="Subject"
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    )}
                    <textarea
                      rows={3}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void saveEdit(d.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white"
                      >
                        <Check className="h-3 w-3" /> Save Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-slate-300 px-3 py-1 text-xs text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-800">
                    {d.subject && <p className="mb-1 font-semibold">Subject: {d.subject}</p>}
                    <p className="whitespace-pre-wrap">{d.renderedBody}</p>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'templates' && (
        <div className="space-y-5">
          {isOwner && (
            <form
              onSubmit={handleCreateTemplate}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h2 className="text-sm font-bold text-slate-900">
                Create Reusable Template (Owner Only)
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="Template Name"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={tplTrigger}
                  onChange={(e) => setTplTrigger(e.target.value as ReminderTriggerType)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {REMINDER_TRIGGER_TYPES.map((tr) => (
                    <option key={tr} value={tr}>
                      {TRIGGER_LABELS[tr]}
                    </option>
                  ))}
                </select>
                <select
                  value={tplChannel}
                  onChange={(e) => setTplChannel(e.target.value as ReminderChannel)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
                >
                  {REMINDER_CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              {tplChannel === 'email' && (
                <input
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  placeholder="Subject (supports {{business_name}}, {{invoice_no}})"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  aria-label="Dunning stage optional"
                  value={tplStage}
                  onChange={(e) => setTplStage(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">Any Stage (Default)</option>
                  <option value="T-3">T-3 (3 Days Before Due)</option>
                  <option value="T0">T0 (Due Today)</option>
                  <option value="T+3">T+3 (3 Days Overdue)</option>
                  <option value="T+7">T+7 (7 Days Overdue)</option>
                  <option value="T+14">T+14 (14 Days Overdue)</option>
                  <option value="T+21">T+21 (21 Days Overdue)</option>
                </select>
                {tplChannel === 'whatsapp' && (
                  <input
                    value={tplMetaName}
                    onChange={(e) => setTplMetaName(e.target.value)}
                    placeholder="Optional Meta Cloud Approved Template Name"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                )}
              </div>
              <textarea
                rows={3}
                required
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                placeholder="Template body (variables: {{contact_name}}, {{business_name}}, {{amount}}, {{invoice_no}}, {{due_date}}, {{pay_url}}, {{end_date}}, {{shoot_title}})"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={busyKey === 'tpl-create'}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Create Template
              </button>
            </form>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {templates.map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{t.name}</p>
                    <p className="text-xs uppercase text-slate-500">
                      {TRIGGER_LABELS[t.triggerType]} • {t.channel}
                    </p>
                  </div>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => void handleToggleTemplate(t)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        t.isActive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {t.isActive ? 'Active' : 'Paused'}
                    </button>
                  )}
                </div>
                {t.subject && (
                  <p className="mt-2 text-xs font-medium text-slate-700">Subject: {t.subject}</p>
                )}
                <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                  {t.bodyTemplate}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
