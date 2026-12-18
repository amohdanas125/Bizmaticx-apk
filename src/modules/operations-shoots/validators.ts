import { z } from 'zod';
import { SHOOT_STATUSES, TASK_PRIORITIES, TASK_STATUSES } from './types';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const optionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const ChecklistItemInputSchema = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1, 'Checklist item cannot be empty').max(200),
  done: z.boolean().default(false),
});

export const CreateTaskSchema = z.object({
  projectId: z.string().uuid('Project is required'),
  workItemId: optionalUuid,
  title: z.string().trim().min(2, 'Task title is required').max(160),
  priority: z.enum(TASK_PRIORITIES).default('medium'),
  status: z.enum(TASK_STATUSES).default('todo'),
  startDate: z.string().regex(isoDateRegex, 'Start date must be YYYY-MM-DD'),
  dueDate: z.string().regex(isoDateRegex, 'Due date must be YYYY-MM-DD'),
  assignedUserId: optionalUuid,
  checklist: z.array(ChecklistItemInputSchema).max(30).default([]),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const UpdateTaskSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  startDate: z.string().regex(isoDateRegex).optional(),
  dueDate: z.string().regex(isoDateRegex).optional(),
  assignedUserId: optionalUuid,
  checklist: z.array(ChecklistItemInputSchema).max(30).optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const CreateTaskTemplateSchema = z.object({
  name: z.string().trim().min(2, 'Template name is required').max(140),
  description: z.string().trim().max(1000).optional().nullable(),
  defaultTasks: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160),
        priority: z.enum(TASK_PRIORITIES).default('medium'),
        offsetDueDays: z.number().int().min(0).max(90).default(3),
        checklistLabels: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
      }),
    )
    .min(1, 'Template must contain at least one task')
    .max(25),
});

export const ApplyTaskTemplateSchema = z.object({
  projectId: z.string().uuid('Target project is required'),
  startDate: z.string().regex(isoDateRegex, 'Start date must be YYYY-MM-DD'),
  assignedUserId: optionalUuid,
});

export const ShotItemInputSchema = z.object({
  id: z.string().trim().min(1).max(60),
  shot: z.string().trim().min(1, 'Shot description required').max(240),
  done: z.boolean().default(false),
});

export const CreateShootSchema = z.object({
  clientId: z.string().uuid('Client is required'),
  projectId: optionalUuid,
  title: z.string().trim().min(2, 'Shoot title is required').max(160),
  shootDate: z.string().regex(isoDateRegex, 'Shoot date must be YYYY-MM-DD'),
  shootTime: z.string().regex(timeRegex, 'Time must be HH:MM (24h IST)').default('10:00'),
  location: z.string().trim().min(2, 'Location is required').max(250),
  crewUserIds: z.array(z.string().uuid()).max(20).default([]),
  shotList: z.array(ShotItemInputSchema).max(40).default([]),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const UpdateShootSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  shootDate: z.string().regex(isoDateRegex).optional(),
  shootTime: z.string().regex(timeRegex).optional(),
  location: z.string().trim().min(2).max(250).optional(),
  crewUserIds: z.array(z.string().uuid()).max(20).optional(),
  shotList: z.array(ShotItemInputSchema).max(40).optional(),
  status: z.enum(SHOOT_STATUSES).optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
});
