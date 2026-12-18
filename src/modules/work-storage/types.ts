import type { Role } from '@/modules/identity-access/types';

export const PROJECT_STATUSES = ['active', 'on_hold', 'completed', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const WORK_CONTENT_TYPES = [
  'reel',
  'poster',
  'story',
  'shoot',
  'ad_creative',
  'other',
] as const;
export type WorkContentType = (typeof WORK_CONTENT_TYPES)[number];

export const WORK_STAGES = [
  'brief_received',
  'shoot_planned',
  'shot',
  'editing',
  'review',
  'changes',
  'approved',
  'delivered',
  'published',
] as const;
export type WorkStage = (typeof WORK_STAGES)[number];

export const WORK_COMMENT_TYPES = ['note', 'revision_request', 'approval'] as const;
export type WorkCommentType = (typeof WORK_COMMENT_TYPES)[number];

export const FILE_FOLDERS = [
  'brand_assets',
  'reels',
  'creatives',
  'reports',
  'invoices',
  'agreements',
] as const;
export type FileFolder = (typeof FILE_FOLDERS)[number];

export const FILE_VISIBILITIES = ['client_visible', 'internal_only'] as const;
export type FileVisibility = (typeof FILE_VISIBILITIES)[number];

export interface ProjectRecord {
  id: string;
  clientId: string;
  clientName: string;
  contractId: string | null;
  name: string;
  description: string | null;
  startDate: string;
  dueDate: string | null;
  status: ProjectStatus;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkItemRecord {
  id: string;
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  deliverableId: string | null;
  title: string;
  platform: string | null;
  contentType: WorkContentType;
  stage: WorkStage;
  plannedShootDate: string | null;
  draftReviewDate: string | null;
  dueDate: string | null;
  publishDate: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  revisionCount: number;
  approvedByUserId: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  externalPreviewUrl: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkCommentRecord {
  id: string;
  workItemId: string;
  clientId: string;
  authorUserId: string;
  authorName: string;
  authorRole: Role;
  commentType: WorkCommentType;
  body: string;
  createdAt: Date;
}

export interface ClientFileRecord {
  id: string;
  clientId: string;
  clientName: string;
  projectId: string | null;
  workItemId: string | null;
  folder: FileFolder;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  visibility: FileVisibility;
  uploadedBy: string;
  uploadedByName: string;
  createdAt: Date;
}

export interface ClientWorkPortalView {
  client: {
    id: string;
    businessName: string;
    contactName: string;
  };
  projects: ProjectRecord[];
  workItems: WorkItemRecord[];
  comments: WorkCommentRecord[];
  files: ClientFileRecord[];
}
