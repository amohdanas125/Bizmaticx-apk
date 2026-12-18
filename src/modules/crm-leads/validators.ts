import { z } from 'zod';
import { LEAD_ACTIVITY_TYPES, LEAD_STAGES } from './types';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalIsoDate = z
  .union([z.string().regex(isoDateRegex, 'Date must be YYYY-MM-DD'), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

const optionalEmail = z
  .union([z.string().trim().email('Invalid email'), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim().toLowerCase() : null));

const optionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const CreateLeadSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required').max(140),
  contactName: z.string().trim().min(2, 'Contact name is required').max(120),
  phone: z.string().trim().min(7, 'Phone is required').max(32),
  email: optionalEmail,
  source: z.string().trim().min(1).max(80).default('Manual'),
  stage: z.enum(LEAD_STAGES).default('new'),
  followUpDate: optionalIsoDate,
  estimatedValuePaise: z.number().int().min(0).default(0),
  notes: z.string().trim().max(2000).optional().nullable(),
  assignedToUserId: optionalUuid,
});

export const UpdateLeadSchema = z.object({
  businessName: z.string().trim().min(2).max(140).optional(),
  contactName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(32).optional(),
  email: optionalEmail,
  source: z.string().trim().min(1).max(80).optional(),
  stage: z.enum(LEAD_STAGES).optional(),
  followUpDate: optionalIsoDate,
  estimatedValuePaise: z.number().int().min(0).optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
  lostReason: z.string().trim().max(500).optional().nullable(),
  assignedToUserId: optionalUuid,
});

export const AddLeadActivitySchema = z.object({
  activityType: z.enum(LEAD_ACTIVITY_TYPES).default('note'),
  body: z.string().trim().min(1, 'Activity note cannot be empty').max(2000),
});

export const ConvertLeadSchema = z.object({
  clientStatus: z.enum(['prospect', 'active']).default('active'),
  billingAddress: z.string().trim().max(500).optional().nullable(),
});
