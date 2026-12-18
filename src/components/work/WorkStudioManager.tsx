'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileUp,
  FolderOpen,
  MessageSquare,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import type { Role } from '@/modules/identity-access/types';
import {
  FILE_FOLDERS,
  FILE_VISIBILITIES,
  WORK_CONTENT_TYPES,
  WORK_STAGES,
  type FileFolder,
  type FileVisibility,
  type WorkContentType,
  type WorkStage,
} from '@/modules/work-storage/types';
import {
  CONTENT_TYPE_LABELS,
  FOLDER_LABELS,
  PROJECT_STATUS_META,
  WORK_STAGE_META,
  formatBytes,
  performAssetUpload,
  type SerializedClientFile,
  type SerializedProject,
  type SerializedWorkComment,
  type SerializedWorkItem,
} from './work-labels';

interface ClientOption {
  id: string;
  businessName: string;
}

interface StaffOption {
  id: string;
  name: string;
  role: Role;
}

export function WorkStudioManager({
  initialProjects,
  initialWorkItems,
  initialFiles,
  clients,
  staffOptions,
  currentUserRole,
}: {
  initialProjects: SerializedProject[];
  initialWorkItems: SerializedWorkItem[];
  initialFiles: SerializedClientFile[];
  clients: ClientOption[];
  staffOptions: StaffOption[];
  currentUserRole: Role;
}) {
  const isAdmin = currentUserRole === 'super_admin' || currentUserRole === 'admin_manager';

  const [projectsList, setProjectsList] = useState<SerializedProject[]>(initialProjects);
  const [workItemsList, setWorkItemsList] = useState<SerializedWorkItem[]>(initialWorkItems);
  const [filesList, setFilesList] = useState<SerializedClientFile[]>(initialFiles);
  const [filterClientId, setFilterClientId] = useState('');
  const [filterStage, setFilterStage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Project creation form state
  const [showNewProject, setShowNewProject] = useState(false);
  const [projClientId, setProjClientId] = useState(clients[0]?.id ?? '');
  const [projName, setProjName] = useState('');
  const [projDescription, setProjDescription] = useState('');
  const [projStartDate, setProjStartDate] = useState(getIstTodayIso());
  const [projDueDate, setProjDueDate] = useState('');

  // Work Item creation form state
  const [showNewWork, setShowNewWork] = useState(false);
  const [workProjectId, setWorkProjectId] = useState(initialProjects[0]?.id ?? '');
  const [workTitle, setWorkTitle] = useState('');
  const [workPlatform, setWorkPlatform] = useState('Instagram Reels');
  const [workContentType, setWorkContentType] = useState<WorkContentType>('reel');
  const [workStage, setWorkStage] = useState<WorkStage>('brief_received');
  const [workShootDate, setWorkShootDate] = useState('');
  const [workReviewDate, setWorkReviewDate] = useState('');
  const [workDueDate, setWorkDueDate] = useState('');
  const [workAssigneeId, setWorkAssigneeId] = useState('');
  const [workPreviewUrl, setWorkPreviewUrl] = useState('');

  // Comments Drawer state
  const [activeCommentItem, setActiveCommentItem] = useState<SerializedWorkItem | null>(null);
  const [commentsList, setCommentsList] = useState<SerializedWorkComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newCommentBody, setNewCommentBody] = useState('');

  // File Upload Drawer state (Admin only)
  const [uploadTargetItem, setUploadTargetItem] = useState<SerializedWorkItem | null>(null);
  const [uploadFolder, setUploadFolder] = useState<FileFolder>('reels');
  const [uploadVisibility, setUploadVisibility] = useState<FileVisibility>('client_visible');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  const visibleProjects = projectsList.filter(
    (p) => !filterClientId || p.clientId === filterClientId,
  );
  const visibleWorkItems = workItemsList.filter((item) => {
    if (filterClientId && item.clientId !== filterClientId) return false;
    if (filterStage && item.stage !== filterStage) return false;
    return true;
  });

  const allowedStagesForUser: readonly WorkStage[] = isAdmin
    ? WORK_STAGES
    : WORK_STAGES.filter((s) => s !== 'published');

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyId('create-project');
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: projClientId,
          name: projName,
          description: projDescription || null,
          startDate: projStartDate,
          dueDate: projDueDate || null,
          status: 'active',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to create project');
        return;
      }
      const created = json.data as SerializedProject;
      setProjectsList((prev) => [created, ...prev]);
      setWorkProjectId((prev) => prev || created.id);
      setProjName('');
      setProjDescription('');
      setProjDueDate('');
      setShowNewProject(false);
      setSuccessMsg(`Project "${created.name}" created.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateWorkItem(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyId('create-work');
    try {
      const res = await fetch('/api/work-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: workProjectId,
          title: workTitle,
          platform: workPlatform || null,
          contentType: workContentType,
          stage: workStage,
          plannedShootDate: workShootDate || null,
          draftReviewDate: workReviewDate || null,
          dueDate: workDueDate || null,
          assignedUserId: workAssigneeId || null,
          externalPreviewUrl: workPreviewUrl || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to create work item');
        return;
      }
      const created = json.data as SerializedWorkItem;
      setWorkItemsList((prev) => [created, ...prev]);
      setWorkTitle('');
      setWorkShootDate('');
      setWorkReviewDate('');
      setWorkDueDate('');
      setWorkPreviewUrl('');
      setShowNewWork(false);
      setSuccessMsg(`Work item "${created.title}" added.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleStageChange(item: SerializedWorkItem, nextStage: WorkStage) {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/work-items/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: nextStage }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to update work stage');
        return;
      }
      const updated = json.data as SerializedWorkItem;
      setWorkItemsList((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
      setSuccessMsg(`Updated "${updated.title}" to ${WORK_STAGE_META[updated.stage].label}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function openComments(item: SerializedWorkItem) {
    setActiveCommentItem(item);
    setCommentsList([]);
    setLoadingComments(true);
    try {
      const res = await fetch(`/api/work-items/${item.id}/comments`);
      const json = await res.json();
      if (res.ok) {
        setCommentsList(json.data as SerializedWorkComment[]);
      }
    } finally {
      setLoadingComments(false);
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCommentItem || !newCommentBody.trim()) return;
    setBusyId(`comment-${activeCommentItem.id}`);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/work-items/${activeCommentItem.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentType: 'note', body: newCommentBody }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to post note');
        return;
      }
      const data = json.data as {
        comment: SerializedWorkComment;
        workItem: SerializedWorkItem;
      };
      setCommentsList((prev) => [...prev, data.comment]);
      setWorkItemsList((prev) =>
        prev.map((w) => (w.id === data.workItem.id ? data.workItem : w)),
      );
      setNewCommentBody('');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUploadForWorkItem(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadTargetItem || !uploadFile) return;
    setBusyId(`upload-${uploadTargetItem.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const uploaded = await performAssetUpload({
        file: uploadFile,
        clientId: uploadTargetItem.clientId,
        projectId: uploadTargetItem.projectId,
        workItemId: uploadTargetItem.id,
        folder: uploadFolder,
        visibility: uploadVisibility,
      });
      setFilesList((prev) => [uploaded, ...prev]);
      setUploadFile(null);
      setUploadTargetItem(null);
      setSuccessMsg(`Uploaded "${uploaded.filename}" to ${FOLDER_LABELS[uploaded.folder]}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={filterClientId}
            onChange={(e) => setFilterClientId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none"
          >
            <option value="">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.businessName}
              </option>
            ))}
          </select>

          <select
            value={filterStage}
            onChange={(e) => setFilterStage(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none"
          >
            <option value="">All 9 Stages</option>
            {WORK_STAGES.map((st) => (
              <option key={st} value={st}>
                {WORK_STAGE_META[st].label}
              </option>
            ))}
          </select>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setShowNewProject((v) => !v);
                setShowNewWork(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FolderOpen className="h-4 w-4" />
              New Project
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewWork((v) => !v);
                setShowNewProject(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              New Work Item
            </button>
          </div>
        )}
      </div>

      {isAdmin && showNewProject && (
        <form
          onSubmit={handleCreateProject}
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2"
        >
          <div className="sm:col-span-2 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Create Client Project</h2>
            <button
              type="button"
              onClick={() => setShowNewProject(false)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Client</label>
            <select
              required
              value={projClientId}
              onChange={(e) => setProjClientId(e.target.value)}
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
            <label className="mb-1 block text-xs font-medium text-slate-700">Project Name</label>
            <input
              required
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="e.g. December Reels Campaign"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Start Date</label>
            <input
              type="date"
              required
              value={projStartDate}
              onChange={(e) => setProjStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Due Date (Optional)
            </label>
            <input
              type="date"
              value={projDueDate}
              onChange={(e) => setProjDueDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
            <input
              value={projDescription}
              onChange={(e) => setProjDescription(e.target.value)}
              placeholder="Campaign goals & notes"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={busyId === 'create-project' || clients.length === 0}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busyId === 'create-project' ? 'Saving...' : 'Save Project'}
            </button>
          </div>
        </form>
      )}

      {isAdmin && showNewWork && (
        <form
          onSubmit={handleCreateWorkItem}
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3"
        >
          <div className="sm:col-span-3 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Create Deliverable / Work Item</h2>
            <button
              type="button"
              onClick={() => setShowNewWork(false)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Project</label>
            <select
              required
              value={workProjectId}
              onChange={(e) => setWorkProjectId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select project...</option>
              {projectsList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.clientName} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Title</label>
            <input
              required
              value={workTitle}
              onChange={(e) => setWorkTitle(e.target.value)}
              placeholder="e.g. Reel #1 — Offer Launch"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Content Type</label>
            <select
              value={workContentType}
              onChange={(e) => setWorkContentType(e.target.value as WorkContentType)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {WORK_CONTENT_TYPES.map((ct) => (
                <option key={ct} value={ct}>
                  {CONTENT_TYPE_LABELS[ct]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Platform</label>
            <input
              value={workPlatform}
              onChange={(e) => setWorkPlatform(e.target.value)}
              placeholder="Instagram Reels / Meta Ads"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Initial Stage</label>
            <select
              value={workStage}
              onChange={(e) => setWorkStage(e.target.value as WorkStage)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {WORK_STAGES.map((st) => (
                <option key={st} value={st}>
                  {WORK_STAGE_META[st].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Assign Staff</label>
            <select
              value={workAssigneeId}
              onChange={(e) => setWorkAssigneeId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Unassigned</option>
              {staffOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.role})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Shoot Date</label>
            <input
              type="date"
              value={workShootDate}
              onChange={(e) => setWorkShootDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Draft Review</label>
            <input
              type="date"
              value={workReviewDate}
              onChange={(e) => setWorkReviewDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Due Date</label>
            <input
              type="date"
              value={workDueDate}
              onChange={(e) => setWorkDueDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              External Preview URL (Optional, https:// only)
            </label>
            <input
              type="url"
              value={workPreviewUrl}
              onChange={(e) => setWorkPreviewUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={busyId === 'create-work' || !workProjectId}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busyId === 'create-work' ? 'Adding...' : 'Add Work Item'}
            </button>
          </div>
        </form>
      )}

      {visibleProjects.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleProjects.map((proj) => (
            <div
              key={proj.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">{proj.clientName}</p>
                  <h3 className="font-semibold text-slate-900">{proj.name}</h3>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${PROJECT_STATUS_META[proj.status].badgeClass}`}
                >
                  {PROJECT_STATUS_META[proj.status].label}
                </span>
              </div>
              {proj.description && (
                <p className="mt-1.5 text-xs text-slate-600">{proj.description}</p>
              )}
              <p className="mt-2 text-[11px] text-slate-400">
                Start {proj.startDate}
                {proj.dueDate ? ` • Due ${proj.dueDate}` : ''}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Work Item</th>
                <th className="px-4 py-3">Client / Project</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Dates & Assignee</th>
                <th className="px-4 py-3">Files & Preview</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleWorkItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                    No work items found for the current filter.
                  </td>
                </tr>
              ) : (
                visibleWorkItems.map((item) => {
                  const attachedFiles = filesList.filter((f) => f.workItemId === item.id);
                  const stageLockedForEmployee =
                    !isAdmin && item.stage === 'published';

                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-slate-900">{item.title}</div>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-slate-500">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5">
                            {CONTENT_TYPE_LABELS[item.contentType]}
                          </span>
                          {item.platform && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5">
                              {item.platform}
                            </span>
                          )}
                          {item.revisionCount > 0 && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                              Revisions: {item.revisionCount}
                            </span>
                          )}
                          {item.approvedAt && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              Approved {item.approvedByName ? `by ${item.approvedByName}` : ''}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-slate-800">{item.clientName}</div>
                        <div className="text-[11px] text-slate-500">{item.projectName}</div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <select
                          aria-label={`Stage for ${item.title}`}
                          disabled={busyId === item.id || stageLockedForEmployee}
                          value={item.stage}
                          onChange={(e) => void handleStageChange(item, e.target.value as WorkStage)}
                          className={`rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium ${WORK_STAGE_META[item.stage].badgeClass}`}
                        >
                          {allowedStagesForUser.map((st) => (
                            <option key={st} value={st}>
                              {WORK_STAGE_META[st].label}
                            </option>
                          ))}
                          {stageLockedForEmployee && (
                            <option value="published">{WORK_STAGE_META.published.label}</option>
                          )}
                        </select>
                      </td>

                      <td className="px-4 py-3 align-top text-[11px] text-slate-600">
                        <div>Assignee: {item.assignedUserName ?? 'Unassigned'}</div>
                        {item.plannedShootDate && <div>Shoot: {item.plannedShootDate}</div>}
                        {item.draftReviewDate && <div>Review: {item.draftReviewDate}</div>}
                        {item.dueDate && <div>Due: {item.dueDate}</div>}
                        {item.publishDate && <div>Publish: {item.publishDate}</div>}
                      </td>

                      <td className="px-4 py-3 align-top space-y-1">
                        {item.externalPreviewUrl && (
                          <a
                            href={item.externalPreviewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            External Preview
                          </a>
                        )}
                        {attachedFiles.map((file) => (
                          <div key={file.id} className="text-[11px]">
                            <a
                              href={`/api/files/${file.id}/download`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-slate-700 hover:text-sky-700 hover:underline"
                            >
                              {file.filename} ({formatBytes(file.sizeBytes)})
                            </a>
                            {file.visibility === 'internal_only' && (
                              <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] text-slate-700">
                                Internal
                              </span>
                            )}
                          </div>
                        ))}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openComments(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Notes
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setUploadTargetItem(item);
                                setUploadFile(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-100"
                            >
                              <FileUp className="h-3.5 w-3.5" />
                              Upload
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {activeCommentItem && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-semibold text-slate-900">
                Comments & Feedback — {activeCommentItem.title}
              </h3>
              <p className="text-xs text-slate-500">{activeCommentItem.clientName}</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveCommentItem(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 space-y-2.5">
            {loadingComments ? (
              <p className="text-xs text-slate-500">Loading comments...</p>
            ) : commentsList.length === 0 ? (
              <p className="text-xs text-slate-500">No comments yet.</p>
            ) : (
              commentsList.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">
                      {c.authorName}{' '}
                      <span className="font-normal text-slate-500">({c.authorRole})</span>
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        c.commentType === 'revision_request'
                          ? 'bg-amber-100 text-amber-800'
                          : c.commentType === 'approval'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {c.commentType === 'revision_request'
                        ? 'Revision Request'
                        : c.commentType === 'approval'
                          ? 'Approved'
                          : 'Note'}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{c.body}</p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddComment} className="mt-4 flex gap-2">
            <input
              required
              value={newCommentBody}
              onChange={(e) => setNewCommentBody(e.target.value)}
              placeholder="Write a production note or update..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none"
            />
            <button
              type="submit"
              disabled={busyId === `comment-${activeCommentItem.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Post
            </button>
          </form>
        </div>
      )}

      {isAdmin && uploadTargetItem && (
        <form
          onSubmit={handleUploadForWorkItem}
          className="grid gap-3 rounded-2xl border border-sky-200 bg-white p-5 shadow-sm sm:grid-cols-3"
        >
          <div className="sm:col-span-3 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-900">
                Upload File for {uploadTargetItem.title}
              </h3>
              <p className="text-xs text-slate-500">
                Owner / Manager Upload • Videos up to 500 MB (B2) • Images/PDF/ZIP up to 50 MB
              </p>
            </div>
            <button
              type="button"
              onClick={() => setUploadTargetItem(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Folder</label>
            <select
              value={uploadFolder}
              onChange={(e) => setUploadFolder(e.target.value as FileFolder)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {FILE_FOLDERS.map((f) => (
                <option key={f} value={f}>
                  {FOLDER_LABELS[f]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Visibility</label>
            <select
              value={uploadVisibility}
              onChange={(e) => setUploadVisibility(e.target.value as FileVisibility)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {FILE_VISIBILITIES.map((vis) => (
                <option key={vis} value={vis}>
                  {vis === 'client_visible' ? 'Client Visible' : 'Internal Staff Only'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">File</label>
            <input
              type="file"
              required
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={!uploadFile || busyId === `upload-${uploadTargetItem.id}`}
              className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              {busyId === `upload-${uploadTargetItem.id}` ? 'Uploading...' : 'Upload File'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
