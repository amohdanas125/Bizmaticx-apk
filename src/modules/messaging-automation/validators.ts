import { z } from 'zod';
import {
  REMINDER_CHANNELS,
  REMINDER_DISPATCH_STATUSES,
  REMINDER_TRIGGER_TYPES,
} from './types';

const optionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const CreateMessageTemplateSchema = z.object({
  name: z.string().trim().min(3).max(120),
  triggerType: z.enum(REMINDER_TRIGGER_TYPES),
  channel: z.enum(REMINDER_CHANNELS),
  dunningStage: z.union([z.string().trim().max(40), z.literal(''), z.null()]).optional(),
  metaTemplateName: z.union([z.string().trim().max(120), z.literal(''), z.null()]).optional(),
  metaTemplateLanguage: z.string().trim().min(2).max(20).optional().default('en'),
  subject: z.string().trim().max(180).optional().nullable(),
  bodyTemplate: z.string().trim().min(5).max(3000),
  isActive: z.boolean().default(true),
});

export const UpdateMessageTemplateSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  dunningStage: z.union([z.string().trim().max(40), z.literal(''), z.null()]).optional(),
  metaTemplateName: z.union([z.string().trim().max(120), z.literal(''), z.null()]).optional(),
  metaTemplateLanguage: z.string().trim().min(2).max(20).optional(),
  subject: z.string().trim().max(180).optional().nullable(),
  bodyTemplate: z.string().trim().min(5).max(3000).optional(),
  isActive: z.boolean().optional(),
});

export const CreateCustomReminderSchema = z.object({
  clientId: z.string().uuid(),
  templateId: optionalUuid,
  triggerType: z.enum(REMINDER_TRIGGER_TYPES).default('custom'),
  channel: z.enum(REMINDER_CHANNELS),
  recipientName: z.string().trim().min(1).max(120).optional(),
  recipientContact: z.string().trim().min(3).max(160).optional(),
  subject: z.string().trim().max(180).optional().nullable(),
  renderedBody: z.string().trim().min(5).max(3000),
});

export const GenerateRemindersSchema = z.object({
  clientId: optionalUuid,
  channels: z.array(z.enum(REMINDER_CHANNELS)).min(1).default(['whatsapp', 'email']),
});

export const UpdateReminderDraftSchema = z.object({
  subject: z.string().trim().max(180).optional().nullable(),
  renderedBody: z.string().trim().min(5).max(3000).optional(),
  status: z.enum(['draft', 'cancelled'] satisfies readonly (typeof REMINDER_DISPATCH_STATUSES)[number][]).optional(),
});

export const RunDunningSchema = z.object({
  clientId: optionalUuid,
  invoiceId: optionalUuid,
  dryRun: z.boolean().optional().default(false),
  forceOutsideHours: z.boolean().optional().default(true),
});
