'use client';

import { Lock, MessageSquarePlus, Paperclip, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  type SupportCategory,
  type SupportPriority,
  type SupportStatus,
} from '@/modules/support-notifications/types';
import {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_PRIORITY_BADGES,
  SUPPORT_STATUS_BADGES,
  SUPPORT_STATUS_LABELS,
  type SerializedSupportReply,
  type SerializedSupportTicket,
} from './support-labels';

interface SupportDeskManagerProps {
  initialTickets: SerializedSupportTicket[];
  clients: { id: string; businessName: string }[];
  staff: { id: string; name: string; role: string }[];
  canCreateTicket: boolean;
  canTriageTicket: boolean;
}

export function SupportDeskManager({
  initialTickets,
  clients,
  staff,
  canCreateTicket,
  canTriageTicket,
}: SupportDeskManagerProps) {
  const [tickets, setTickets] = useState<SerializedSupportTicket[]>(initialTickets);
  const [statusFilter, setStatusFilter] = useState<'all' | SupportStatus>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string>(initialTickets[0]?.id ?? '');
  const [replies, setReplies] = useState<SerializedSupportReply[]>([]);

  const [replyBody, setReplyBody] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newClientId, setNewClientId] = useState(clients[0]?.id ?? '');
  const [newCategory, setNewCategory] = useState<SupportCategory>('general');
  const [newPriority, setNewPriority] = useState<SupportPriority>('medium');
  const [newSubject, setNewSubject] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (clientFilter !== 'all' && t.clientId !== clientFilter) return false;
      return true;
    });
  }, [tickets, statusFilter, clientFilter]);

  const selectedTicket = useMemo(
    () =>
      filteredTickets.find((t) => t.id === selectedId) ??
      tickets.find((t) => t.id === selectedId) ??
      filteredTickets[0] ??
      null,
    [filteredTickets, tickets, selectedId],
  );
  const selectedTicketId = selectedTicket?.id ?? '';
  const [loadedTicketId, setLoadedTicketId] = useState<string>('');
  const loadingReplies = Boolean(selectedTicketId && loadedTicketId !== selectedTicketId);

  useEffect(() => {
    if (!selectedTicketId) return;
    let active = true;
    fetch(`/api/support-tickets/${selectedTicketId}/replies`)
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        setReplies(Array.isArray(json.data) ? json.data : []);
        setLoadedTicketId(selectedTicketId);
      })
      .catch(() => {
        if (!active) return;
        setReplies([]);
        setLoadedTicketId(selectedTicketId);
      });
    return () => {
      active = false;
    };
  }, [selectedTicketId]);

  async function refreshTickets(preserveId?: string) {
    const res = await fetch('/api/support-tickets');
    const json = await res.json();
    if (res.ok && Array.isArray(json.data)) {
      setTickets(json.data);
      if (preserveId) setSelectedId(preserveId);
    }
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!newClientId) {
      setErrorMsg('Please select a client.');
      return;
    }
    setCreating(true);
    try {
      let attachmentPayload: {
        attachmentStorageKey?: string;
        attachmentFilename?: string;
        attachmentMimeType?: string;
      } = {};

      if (attachmentFile) {
        const fd = new FormData();
        fd.append('clientId', newClientId);
        fd.append('file', attachmentFile);
        const upRes = await fetch('/api/support-tickets/attachment-upload', {
          method: 'POST',
          body: fd,
        });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          throw new Error(upJson.error?.message || 'Attachment upload failed');
        }
        attachmentPayload = {
          attachmentStorageKey: upJson.data.attachmentStorageKey,
          attachmentFilename: upJson.data.attachmentFilename,
          attachmentMimeType: upJson.data.attachmentMimeType,
        };
      }

      const res = await fetch('/api/support-tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: newClientId,
          category: newCategory,
          priority: newPriority,
          subject: newSubject,
          description: newDescription,
          ...attachmentPayload,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Failed to create ticket');
      }

      await refreshTickets(json.data.id);
      setNewSubject('');
      setNewDescription('');
      setAttachmentFile(null);
      setShowCreateForm(false);
      setSuccessMsg('Support ticket opened.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create ticket');
    } finally {
      setCreating(false);
    }
  }

  async function handleTriagePatch(
    ticketId: string,
    patch: { status?: SupportStatus; priority?: SupportPriority; assignedToUserId?: string | null },
  ) {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/support-tickets/${ticketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Update failed');
      }
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? json.data : t)));
      setSuccessMsg('Ticket updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update ticket');
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTicket || !replyBody.trim()) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSendingReply(true);
    try {
      const res = await fetch(`/api/support-tickets/${selectedTicket.id}/replies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isInternalNote,
          body: replyBody,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Failed to post reply');
      }
      setReplies((prev) => [...prev, json.data]);
      setReplyBody('');
      setIsInternalNote(false);
      await refreshTickets(selectedTicket.id);
      setSuccessMsg(isInternalNote ? 'Internal note added.' : 'Reply sent to client.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send reply');
    } finally {
      setSendingReply(false);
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportStatus)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-800"
          >
            <option value="all">All Statuses</option>
            {SUPPORT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {SUPPORT_STATUS_LABELS[s]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by client"
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-800"
          >
            <option value="all">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.businessName}
              </option>
            ))}
          </select>
        </div>

        {canCreateTicket && (
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <MessageSquarePlus className="h-4 w-4" />
            {showCreateForm ? 'Cancel' : 'New Support Ticket'}
          </button>
        )}
      </div>

      {showCreateForm && canCreateTicket && (
        <form
          onSubmit={handleCreateTicket}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-base font-semibold text-slate-900">Open Ticket for Client</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Client</label>
              <select
                value={newClientId}
                onChange={(e) => setNewClientId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.businessName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as SupportCategory)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {SUPPORT_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Priority</label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as SupportPriority)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              >
                {SUPPORT_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Subject</label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={160}
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="Short summary of issue or request"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Details..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Optional Attachment (JPEG, PNG, WebP, PDF up to 10 MB)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => setAttachmentFile(e.target.files?.[0] ?? null)}
              className="block text-sm text-slate-600"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {creating ? 'Creating...' : 'Create Support Ticket'}
          </button>
        </form>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-5">
          {filteredTickets.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              No support tickets match your current filter.
            </div>
          ) : (
            filteredTickets.map((t) => {
              const active = selectedTicket?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-sky-500 bg-sky-50/40 shadow-sm'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">{t.clientName}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        SUPPORT_STATUS_BADGES[t.status]
                      }`}
                    >
                      {SUPPORT_STATUS_LABELS[t.status]}
                    </span>
                  </div>
                  <p className="mt-1 font-semibold text-slate-900">{t.subject}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        SUPPORT_PRIORITY_BADGES[t.priority]
                      }`}
                    >
                      {t.priority}
                    </span>
                    <span>{SUPPORT_CATEGORY_LABELS[t.category]}</span>
                    {t.attachmentFilename && (
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Paperclip className="h-3 w-3" /> Attachment
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7">
          {!selectedTicket ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Select a support ticket to view details and replies.
            </div>
          ) : (
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {selectedTicket.clientName} • {SUPPORT_CATEGORY_LABELS[selectedTicket.category]}
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-slate-900">
                      {selectedTicket.subject}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Opened by {selectedTicket.createdByName} on{' '}
                      {new Date(selectedTicket.createdAt).toLocaleString('en-IN')}
                    </p>
                  </div>

                  {canTriageTicket && (
                    <div className="flex flex-wrap gap-2">
                      <select
                        aria-label="Ticket status"
                        value={selectedTicket.status}
                        onChange={(e) =>
                          handleTriagePatch(selectedTicket.id, {
                            status: e.target.value as SupportStatus,
                          })
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium"
                      >
                        {SUPPORT_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {SUPPORT_STATUS_LABELS[s]}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Ticket priority"
                        value={selectedTicket.priority}
                        onChange={(e) =>
                          handleTriagePatch(selectedTicket.id, {
                            priority: e.target.value as SupportPriority,
                          })
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium uppercase"
                      >
                        {SUPPORT_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Assigned staff"
                        value={selectedTicket.assignedToUserId ?? ''}
                        onChange={(e) =>
                          handleTriagePatch(selectedTicket.id, {
                            assignedToUserId: e.target.value || null,
                          })
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium"
                      >
                        <option value="">Unassigned</option>
                        {staff.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <p className="mt-4 whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-sm text-slate-800">
                  {selectedTicket.description}
                </p>

                {selectedTicket.attachmentStorageKey && (
                  <div className="mt-3">
                    <a
                      href={`/api/support-tickets/${selectedTicket.id}/attachment`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                      Download Attachment ({selectedTicket.attachmentFilename || 'file'})
                    </a>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Conversation Thread</h3>
                {loadingReplies ? (
                  <p className="text-xs text-slate-500">Loading thread...</p>
                ) : replies.length === 0 ? (
                  <p className="text-xs text-slate-500">No replies yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {replies.map((r) => (
                      <div
                        key={r.id}
                        className={`rounded-xl border p-3 text-sm ${
                          r.isInternalNote
                            ? 'border-amber-200 bg-amber-50/70'
                            : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-800">{r.authorName}</span>
                          <div className="flex items-center gap-2">
                            {r.isInternalNote && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                <Lock className="h-3 w-3" /> Internal Note (Hidden from Client)
                              </span>
                            )}
                            <span className="text-slate-500">
                              {new Date(r.createdAt).toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{r.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form onSubmit={handleSendReply} className="space-y-3 border-t border-slate-100 pt-4">
                <textarea
                  rows={3}
                  required
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder={
                    isInternalNote
                      ? 'Write an internal staff note (clients never see this)...'
                      : 'Write a reply visible to the client...'
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={isInternalNote}
                      onChange={(e) => setIsInternalNote(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Internal Staff Note (hidden from client)
                  </label>
                  <button
                    type="submit"
                    disabled={sendingReply}
                    className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                      isInternalNote
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-sky-600 hover:bg-sky-700'
                    }`}
                  >
                    <Send className="h-4 w-4" />
                    {sendingReply
                      ? 'Sending...'
                      : isInternalNote
                        ? 'Save Internal Note'
                        : 'Send Reply'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
