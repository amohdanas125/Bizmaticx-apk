import type {
  ClientFileRecord,
  FileFolder,
  ProjectRecord,
  ProjectStatus,
  WorkCommentRecord,
  WorkContentType,
  WorkItemRecord,
  WorkStage,
} from '@/modules/work-storage/types';

export interface SerializedProject extends Omit<ProjectRecord, 'createdAt' | 'updatedAt'> {
  createdAt: string;
  updatedAt: string;
}

export interface SerializedWorkItem
  extends Omit<WorkItemRecord, 'approvedAt' | 'createdAt' | 'updatedAt'> {
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedWorkComment extends Omit<WorkCommentRecord, 'createdAt'> {
  createdAt: string;
}

export interface SerializedClientFile extends Omit<ClientFileRecord, 'createdAt'> {
  createdAt: string;
}

export function serializeProject(p: ProjectRecord): SerializedProject {
  return {
    ...p,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function serializeWorkItem(w: WorkItemRecord): SerializedWorkItem {
  return {
    ...w,
    approvedAt: w.approvedAt ? w.approvedAt.toISOString() : null,
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
  };
}

export function serializeWorkComment(c: WorkCommentRecord): SerializedWorkComment {
  return {
    ...c,
    createdAt: c.createdAt.toISOString(),
  };
}

export function serializeClientFile(f: ClientFileRecord): SerializedClientFile {
  return {
    ...f,
    createdAt: f.createdAt.toISOString(),
  };
}

export const WORK_STAGE_META: Record<WorkStage, { label: string; badgeClass: string }> = {
  brief_received: { label: 'Brief Received', badgeClass: 'bg-slate-100 text-slate-700' },
  shoot_planned: { label: 'Shoot Planned', badgeClass: 'bg-indigo-50 text-indigo-700' },
  shot: { label: 'Shot', badgeClass: 'bg-violet-50 text-violet-700' },
  editing: { label: 'Editing', badgeClass: 'bg-sky-50 text-sky-700' },
  review: { label: 'Ready for Review', badgeClass: 'bg-amber-50 text-amber-800' },
  changes: { label: 'Changes Requested', badgeClass: 'bg-rose-50 text-rose-700' },
  approved: { label: 'Approved', badgeClass: 'bg-emerald-50 text-emerald-700' },
  delivered: { label: 'Delivered', badgeClass: 'bg-teal-50 text-teal-700' },
  published: { label: 'Published', badgeClass: 'bg-emerald-100 text-emerald-800' },
};

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; badgeClass: string }> = {
  active: { label: 'Active', badgeClass: 'bg-emerald-50 text-emerald-700' },
  on_hold: { label: 'On Hold', badgeClass: 'bg-amber-50 text-amber-800' },
  completed: { label: 'Completed', badgeClass: 'bg-sky-50 text-sky-700' },
  archived: { label: 'Archived', badgeClass: 'bg-slate-100 text-slate-600' },
};

export const CONTENT_TYPE_LABELS: Record<WorkContentType, string> = {
  reel: 'Reel',
  poster: 'Poster',
  story: 'Story',
  shoot: 'Shoot',
  ad_creative: 'Ad Creative',
  other: 'Other',
};

export const FOLDER_LABELS: Record<FileFolder, string> = {
  brand_assets: 'Brand Assets',
  reels: 'Reels',
  creatives: 'Creatives',
  reports: 'Reports',
  invoices: 'Invoices',
  agreements: 'Agreements',
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Shared client-side 3-step file upload handshake:
 * 1) POST /api/files/presign-upload
 * 2) Direct B2 PUT or authenticated /api/files/local-upload
 * 3) POST /api/files/complete
 */
export async function performAssetUpload(params: {
  file: File;
  clientId: string;
  folder: FileFolder;
  projectId?: string | null;
  workItemId?: string | null;
  visibility?: 'client_visible' | 'internal_only';
}): Promise<SerializedClientFile> {
  const mimeType = params.file.type || 'application/octet-stream';

  const presignRes = await fetch('/api/files/presign-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: params.clientId,
      projectId: params.projectId || null,
      workItemId: params.workItemId || null,
      folder: params.folder,
      filename: params.file.name,
      mimeType,
      sizeBytes: params.file.size,
      visibility: params.visibility ?? 'client_visible',
    }),
  });
  const presignJson = await presignRes.json();
  if (!presignRes.ok) {
    throw new Error(presignJson.error?.message || 'Failed to prepare upload');
  }

  const ticket = presignJson.data as {
    uploadMode: 'b2_presigned' | 'local';
    uploadUrl: string;
    uploadToken: string;
  };

  if (ticket.uploadMode === 'b2_presigned') {
    const putRes = await fetch(ticket.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: params.file,
    });
    if (!putRes.ok) {
      throw new Error('Direct cloud storage upload failed');
    }
  } else {
    const fd = new FormData();
    fd.set('uploadToken', ticket.uploadToken);
    fd.set('file', params.file);
    const localRes = await fetch(ticket.uploadUrl, {
      method: 'POST',
      body: fd,
    });
    const localJson = await localRes.json().catch(() => ({}));
    if (!localRes.ok) {
      throw new Error(localJson.error?.message || 'Local file upload failed');
    }
  }

  const completeRes = await fetch('/api/files/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uploadToken: ticket.uploadToken }),
  });
  const completeJson = await completeRes.json();
  if (!completeRes.ok) {
    throw new Error(completeJson.error?.message || 'Failed to finalize uploaded file');
  }

  return completeJson.data as SerializedClientFile;
}
