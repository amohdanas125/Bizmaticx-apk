import { z } from 'zod';
import {
  FILE_FOLDERS,
  FILE_VISIBILITIES,
  PROJECT_STATUSES,
  WORK_COMMENT_TYPES,
  WORK_CONTENT_TYPES,
  WORK_STAGES,
} from './types';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

function isSafeHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const optionalHttpsUrl = z
  .union([
    z
      .string()
      .trim()
      .max(1000)
      .refine((v) => v === '' || isSafeHttpsUrl(v), {
        message: 'External preview URL must start with https://',
      }),
    z.null(),
  ])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

const optionalIsoDate = z
  .union([z.string().regex(isoDateRegex, 'Date must be YYYY-MM-DD'), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

const optionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const CreateProjectSchema = z.object({
  clientId: z.string().uuid('Client is required'),
  contractId: optionalUuid,
  name: z.string().trim().min(2, 'Project name is required').max(140),
  description: z.string().trim().max(1500).optional().nullable(),
  startDate: z.string().regex(isoDateRegex, 'Start date must be YYYY-MM-DD'),
  dueDate: optionalIsoDate,
  status: z.enum(PROJECT_STATUSES).default('active'),
});

export const UpdateProjectSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(1500).optional().nullable(),
  startDate: z.string().regex(isoDateRegex, 'Start date must be YYYY-MM-DD').optional(),
  dueDate: optionalIsoDate,
  status: z.enum(PROJECT_STATUSES).optional(),
});

export const CreateWorkItemSchema = z.object({
  projectId: z.string().uuid('Project is required'),
  deliverableId: optionalUuid,
  title: z.string().trim().min(2, 'Work item title is required').max(160),
  platform: z.string().trim().max(80).optional().nullable(),
  contentType: z.enum(WORK_CONTENT_TYPES).default('reel'),
  stage: z.enum(WORK_STAGES).default('brief_received'),
  plannedShootDate: optionalIsoDate,
  draftReviewDate: optionalIsoDate,
  dueDate: optionalIsoDate,
  publishDate: optionalIsoDate,
  assignedUserId: optionalUuid,
  externalPreviewUrl: optionalHttpsUrl,
});

export const UpdateWorkItemSchema = z.object({
  deliverableId: optionalUuid,
  title: z.string().trim().min(2).max(160).optional(),
  platform: z.string().trim().max(80).optional().nullable(),
  contentType: z.enum(WORK_CONTENT_TYPES).optional(),
  stage: z.enum(WORK_STAGES).optional(),
  plannedShootDate: optionalIsoDate,
  draftReviewDate: optionalIsoDate,
  dueDate: optionalIsoDate,
  publishDate: optionalIsoDate,
  assignedUserId: optionalUuid,
  externalPreviewUrl: optionalHttpsUrl,
});

export const AddWorkCommentSchema = z.object({
  commentType: z.enum(WORK_COMMENT_TYPES).default('note'),
  body: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
});

export const ClientApproveWorkSchema = z.object({
  note: z.string().trim().max(1000).optional().nullable(),
});

export const PresignFileUploadSchema = z.object({
  clientId: z.string().uuid('Client is required'),
  projectId: optionalUuid,
  workItemId: optionalUuid,
  folder: z.enum(FILE_FOLDERS),
  filename: z.string().trim().min(1, 'Filename is required').max(180),
  mimeType: z.string().trim().min(3).max(120),
  sizeBytes: z.number().int().positive('File size must be greater than 0'),
  visibility: z.enum(FILE_VISIBILITIES).default('client_visible'),
});

export const CompleteFileUploadSchema = z.object({
  uploadToken: z.string().trim().min(20, 'Upload token is required'),
});
