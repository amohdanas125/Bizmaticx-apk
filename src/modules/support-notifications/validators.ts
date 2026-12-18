import { z } from 'zod';
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES } from './types';

const optionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const CreateSupportTicketSchema = z.object({
  clientId: optionalUuid,
  category: z.enum(SUPPORT_CATEGORIES).default('general'),
  priority: z.enum(SUPPORT_PRIORITIES).default('medium'),
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters').max(160),
  description: z.string().trim().min(5, 'Description must be at least 5 characters').max(3000),
  attachmentStorageKey: z.string().trim().max(300).optional().nullable(),
  attachmentFilename: z.string().trim().max(200).optional().nullable(),
  attachmentMimeType: z.string().trim().max(120).optional().nullable(),
});

export const UpdateSupportTicketSchema = z.object({
  status: z.enum(SUPPORT_STATUSES).optional(),
  priority: z.enum(SUPPORT_PRIORITIES).optional(),
  assignedToUserId: optionalUuid,
});

export const AddSupportReplySchema = z.object({
  isInternalNote: z.boolean().default(false),
  body: z.string().trim().min(1, 'Reply cannot be empty').max(3000),
});
