'use client';

import { MessageSquarePlus, Paperclip, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  type SupportCategory,
  type SupportPriority,
} from '@/modules/support-notifications/types';
import {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_PRIORITY_BADGES,
  SUPPORT_STATUS_BADGES,
  SUPPORT_STATUS_LABELS,
  type SerializedSupportReply,
  type SerializedSupportTicket,
} from '../support/support-labels';

interface MySupportViewProps {
  initialTickets: SerializedSupportTicket[];
}

export function MySupportView({ initialTickets }: MySupportViewProps) {
  const [tickets, setTickets] = useState<SerializedSupportTicket[]>(initialTickets);
  const [selectedId, setSelectedId] = useState<string>(initialTickets[0]?.id ?? '');
  const [replies, setReplies] = useState<SerializedSupportReply[]>([]);

  const [category, setCategory] = useState<SupportCategory>('general');
  const [priority, setPriority] = useState<SupportPriority>('medium');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedId) ?? tickets[0] ?? null,
    [tickets, selectedId],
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

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      let attachmentPayload: {
        attachmentStorageKey?: string;
        attachmentFilename?: string;
        attachmentMimeType?: string;
      } = {};

      if (attachmentFile) {
        const fd = new FormData();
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
          category,
          priority,
          subject,
          description,
          ...attachmentPayload,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Unable to submit ticket');
      }

      setSubject('');
      setDescription('');
      setAttachmentFile(null);
      await refreshTickets(json.data.id);
      setSuccessMsg('Support ticket submitted. Our team has been notified.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit ticket');
    } finally {
      setSubmitting(false);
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
          isInternalNote: false,
          body: replyBody,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Failed to send reply');
      }
      setReplies((prev) => [...prev, json.data]);
      setReplyBody('');
      await refreshTickets(selectedTicket.id);
      setSuccessMsg('Reply sent.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send reply');
    } finally {
      setSendingReply(false);
    }
  }

  return (
    <div className="space-y-6">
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

      <form
        onSubmit={handleSubmitTicket}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <MessageSquarePlus className="h-5 w-5 text-sky-600" />
          <h2 className="text-base font-semibold text-slate-900">Open a Support Request</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as SupportCategory)}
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
              value={priority}
              onChange={(e) => setPriority(e.target.value as SupportPriority)}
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
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="e.g. Reel audio adjustment or invoice query"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
          <textarea
            required
            minLength={5}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe how our team can help..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Attach Screenshot or PDF (Optional, max 10 MB)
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
          disabled={submitting}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {submitting ? 'Submitting...' : 'Submit Ticket'}
        </button>
      </form>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-5">
          <h3 className="text-sm font-semibold text-slate-900">Your Support Tickets</h3>
          {tickets.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              You have not submitted any support tickets yet.
            </div>
          ) : (
            tickets.map((t) => {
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
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500">
                      {SUPPORT_CATEGORY_LABELS[t.category]}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        SUPPORT_STATUS_BADGES[t.status]
                      }`}
                    >
                      {SUPPORT_STATUS_LABELS[t.status]}
                    </span>
                  </div>
                  <p className="mt-1 font-semibold text-slate-900">{t.subject}</p>
                  <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        SUPPORT_PRIORITY_BADGES[t.priority]
                      }`}
                    >
                      {t.priority}
                    </span>
                    <span>{new Date(t.createdAt).toLocaleDateString('en-IN')}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7">
          {!selectedTicket ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Select a ticket on the left to view replies.
            </div>
          ) : (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-900">{selectedTicket.subject}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      SUPPORT_STATUS_BADGES[selectedTicket.status]
                    }`}
                  >
                    {SUPPORT_STATUS_LABELS[selectedTicket.status]}
                  </span>
                </div>
                <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-sm text-slate-800">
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
                      View Attachment ({selectedTicket.attachmentFilename || 'file'})
                    </a>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-900">Replies</h3>
                {loadingReplies ? (
                  <p className="text-xs text-slate-500">Loading replies...</p>
                ) : replies.length === 0 ? (
                  <p className="text-xs text-slate-500">No replies yet.</p>
                ) : (
                  replies.map((r) => (
                    <div key={r.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">{r.authorName}</span>
                        <span className="text-slate-500">
                          {new Date(r.createdAt).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{r.body}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendReply} className="space-y-3 border-t border-slate-100 pt-4">
                <textarea
                  rows={2}
                  required
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write a reply to the BizmaticX team..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={sendingReply}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {sendingReply ? 'Sending...' : 'Send Reply'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
