'use client';

import { useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Download,
  ExternalLink,
  Folder,
  MessageSquare,
  Send,
} from 'lucide-react';
import type { SerializedShoot } from '@/components/operations/operations-labels';
import { FILE_FOLDERS, type FileFolder } from '@/modules/work-storage/types';
import {
  CONTENT_TYPE_LABELS,
  FOLDER_LABELS,
  PROJECT_STATUS_META,
  WORK_STAGE_META,
  formatBytes,
  type SerializedClientFile,
  type SerializedProject,
  type SerializedWorkComment,
  type SerializedWorkItem,
} from '@/components/work/work-labels';

export function MyWorkView({
  businessName,
  initialProjects,
  initialWorkItems,
  initialComments,
  initialFiles,
  initialShoots = [],
}: {
  businessName: string;
  initialProjects: SerializedProject[];
  initialWorkItems: SerializedWorkItem[];
  initialComments: SerializedWorkComment[];
  initialFiles: SerializedClientFile[];
  initialShoots?: SerializedShoot[];
}) {
  const [workItems, setWorkItems] = useState<SerializedWorkItem[]>(initialWorkItems);
  const [shoots, setShoots] = useState<SerializedShoot[]>(initialShoots);
  const [comments, setComments] = useState<SerializedWorkComment[]>(initialComments);
  const [draftCommentByItem, setDraftCommentByItem] = useState<Record<string, string>>({});
  const [folderFilter, setFolderFilter] = useState<'' | FileFolder>('');
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const visibleFiles = initialFiles.filter(
    (f) => !folderFilter || f.folder === folderFilter,
  );

  async function submitComment(workItemId: string, commentType: 'note' | 'revision_request') {
    const body = (draftCommentByItem[workItemId] ?? '').trim();
    if (!body) {
      setErrorMsg('Please enter your feedback or note before submitting.');
      return;
    }
    setBusyItemId(workItemId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/work-items/${workItemId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentType, body }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to submit feedback');
        return;
      }
      const data = json.data as {
        comment: SerializedWorkComment;
        workItem: SerializedWorkItem;
      };
      setComments((prev) => [...prev, data.comment]);
      setWorkItems((prev) => prev.map((w) => (w.id === data.workItem.id ? data.workItem : w)));
      setDraftCommentByItem((prev) => ({ ...prev, [workItemId]: '' }));
      setSuccessMsg(
        commentType === 'revision_request'
          ? 'Revision request sent to your agency team.'
          : 'Note added successfully.',
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleApprove(item: SerializedWorkItem) {
    setBusyItemId(item.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const note = (draftCommentByItem[item.id] ?? '').trim();
      const res = await fetch(`/api/work-items/${item.id}/client-approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: note || null }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to record approval');
        return;
      }
      const updated = json.data as SerializedWorkItem;
      setWorkItems((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
      setDraftCommentByItem((prev) => ({ ...prev, [item.id]: '' }));

      // Reload comments cleanly so the recorded approval message displays immediately
      const cRes = await fetch(`/api/work-items/${item.id}/comments`);
      if (cRes.ok) {
        const cJson = await cRes.json();
        const refreshed = cJson.data as SerializedWorkComment[];
        setComments((prev) => [
          ...prev.filter((c) => c.workItemId !== item.id),
          ...refreshed,
        ]);
      }

      setSuccessMsg(`Approved "${updated.title}".`);
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleConfirmShoot(shootId: string) {
    setBusyItemId(`shoot-${shootId}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/shoots/${shootId}/confirm`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to confirm shoot');
        return;
      }
      const updated = json.data as SerializedShoot;
      setShoots((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setSuccessMsg(`Shoot "${updated.title}" confirmed.`);
    } finally {
      setBusyItemId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          {businessName} — Active Campaigns ({initialProjects.length})
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          Live visibility across every production stage from brief & shoot to review and final delivery.
        </p>

        {initialProjects.length > 0 && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {initialProjects.map((proj) => (
              <div key={proj.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{proj.name}</h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${PROJECT_STATUS_META[proj.status].badgeClass}`}
                  >
                    {PROJECT_STATUS_META[proj.status].label}
                  </span>
                </div>
                {proj.description && (
                  <p className="mt-1 text-xs text-slate-600">{proj.description}</p>
                )}
                <p className="mt-2 text-[11px] text-slate-500">
                  Started {proj.startDate}
                  {proj.dueDate ? ` • Target ${proj.dueDate}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {shoots.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-sky-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Upcoming Shoot Calendar ({shoots.length})
            </h2>
          </div>
          <div className="mt-4 space-y-3">
            {shoots.map((shoot) => (
              <div
                key={shoot.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs"
              >
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{shoot.title}</h3>
                  <p className="mt-1 text-slate-600">
                    {shoot.shootDate} at {shoot.shootTime} IST • {shoot.location}
                  </p>
                  {shoot.shotListJson.length > 0 && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Shot List: {shoot.shotListJson.map((s) => s.shot).join(', ')}
                    </p>
                  )}
                </div>
                {shoot.clientConfirmed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Confirmed
                  </span>
                ) : (
                  shoot.status !== 'cancelled' &&
                  shoot.status !== 'completed' && (
                    <button
                      type="button"
                      disabled={busyItemId === `shoot-${shoot.id}`}
                      onClick={() => void handleConfirmShoot(shoot.id)}
                      className="rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      Confirm Shoot
                    </button>
                  )
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {successMsg}
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Deliverables & Content Calendar ({workItems.length})
        </h2>
        {workItems.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
            No deliverables scheduled yet. Your BizmaticX team will add campaign items here.
          </div>
        ) : (
          workItems.map((item) => {
            const itemFiles = initialFiles.filter((f) => f.workItemId === item.id);
            const itemComments = comments.filter((c) => c.workItemId === item.id);
            const isBusy = busyItemId === item.id;

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-slate-500">{item.projectName}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                        {CONTENT_TYPE_LABELS[item.contentType]}
                      </span>
                      {item.platform && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                          {item.platform}
                        </span>
                      )}
                      {item.revisionCount > 0 && (
                        <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          Revisions: {item.revisionCount}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-slate-900">{item.title}</h3>
                  </div>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${WORK_STAGE_META[item.stage].badgeClass}`}
                  >
                    {WORK_STAGE_META[item.stage].label}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
                  {item.plannedShootDate && <span>Shoot Date: {item.plannedShootDate}</span>}
                  {item.draftReviewDate && <span>Draft Review: {item.draftReviewDate}</span>}
                  {item.dueDate && <span>Target Due: {item.dueDate}</span>}
                  {item.publishDate && <span>Publish Date: {item.publishDate}</span>}
                  {item.approvedAt && (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approved on {new Date(item.approvedAt).toLocaleDateString('en-IN')}
                    </span>
                  )}
                </div>

                {(item.externalPreviewUrl || itemFiles.length > 0) && (
                  <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Deliverable Files & Previews
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {item.externalPreviewUrl && (
                        <a
                          href={item.externalPreviewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open External Preview
                        </a>
                      )}
                      {itemFiles.map((file) => (
                        <a
                          key={file.id}
                          href={`/api/files/${file.id}/download`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Download className="h-3.5 w-3.5 text-slate-500" />
                          {file.filename} ({formatBytes(file.sizeBytes)})
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {itemComments.length > 0 && (
                  <div className="mt-4 space-y-2">
                    <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <MessageSquare className="h-3.5 w-3.5" />
                      Feedback History
                    </p>
                    {itemComments.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-slate-800">{c.authorName}:</span>{' '}
                        <span className="text-slate-700">{c.body}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    value={draftCommentByItem[item.id] ?? ''}
                    onChange={(e) =>
                      setDraftCommentByItem((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    placeholder="Add feedback, revision instructions, or approval note..."
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void submitComment(item.id, 'note')}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Add Note
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void submitComment(item.id, 'revision_request')}
                      className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Request Changes
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleApprove(item)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Your Files & Brand Vault</h2>
            <p className="text-xs text-slate-500">
              Signed, expiring download links managed by BizmaticX.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFolderFilter('')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                folderFilter === ''
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All ({initialFiles.length})
            </button>
            {FILE_FOLDERS.map((folder) => (
              <button
                key={folder}
                type="button"
                onClick={() => setFolderFilter(folder)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ${
                  folderFilter === folder
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Folder className="h-3 w-3" />
                {FOLDER_LABELS[folder]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 divide-y divide-slate-100">
          {visibleFiles.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No files available in this folder yet.
            </p>
          ) : (
            visibleFiles.map((file) => (
              <div
                key={file.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">{file.filename}</p>
                  <p className="text-[11px] text-slate-500">
                    {FOLDER_LABELS[file.folder]} • {formatBytes(file.sizeBytes)} • Added{' '}
                    {new Date(file.createdAt).toLocaleDateString('en-IN')}
                  </p>
                </div>
                <div className="flex gap-2">
                  <a
                    href={`/api/files/${file.id}/download`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Preview
                  </a>
                  <a
                    href={`/api/files/${file.id}/download?download=1`}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
