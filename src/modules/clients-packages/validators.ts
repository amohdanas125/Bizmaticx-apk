import { z } from 'zod';
import {
  CLIENT_STATUSES,
  CONTRACT_LIFECYCLE_STATUSES,
  CONTRACT_REQUEST_STATUSES,
  CONTRACT_REQUEST_TYPES,
  DELIVERABLE_PERIODS,
  REMINDER_MODES,
} from './types';

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format');

export const DeliverableTemplateSchema = z.object({
  serviceName: z.string().trim().min(2, 'Service name is required').max(120),
  quantity: z.number().int().min(1).max(10000).nullable(),
  period: z.enum(DELIVERABLE_PERIODS).default('monthly'),
});

export const CreateClientSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required').max(160),
  contactName: z.string().trim().min(2, 'Contact name is required').max(120),
  phone: z.string().trim().min(6, 'Valid phone number is required').max(30),
  email: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional(),
  billingAddress: z.union([z.string().trim().max(400), z.null()]).optional(),
  gstin: z.union([z.string().trim().max(20), z.null()]).optional(),
  status: z.enum(CLIENT_STATUSES).default('active'),
  ownerUserId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
  notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
  autoRemindersEnabled: z.boolean().optional(),
  reminderMode: z.enum(REMINDER_MODES).optional(),
  remindersPausedUntil: z.union([IsoDateSchema, z.literal(''), z.null()]).optional(),
  remindersPauseReason: z.union([z.string().trim().max(300), z.null()]).optional(),
});

export const UpdateClientSchema = CreateClientSchema.partial();

export const AssignClientUserSchema = z.object({
  userId: z.string().uuid('Valid userId is required'),
});

export const CreatePackageSchema = z.object({
  name: z.string().trim().min(2, 'Package name is required').max(140),
  description: z.union([z.string().trim().max(1000), z.null()]).optional(),
  durationDays: z.number().int().min(1).max(1825),
  templatePricePaise: z.number().int().min(0),
  adManagementFeePaise: z.number().int().min(0).default(0),
  includedAdBudgetPaise: z.number().int().min(0).default(0),
  platforms: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  defaultDeliverables: z.array(DeliverableTemplateSchema).max(40).default([]),
  exclusions: z.union([z.string().trim().max(1000), z.null()]).optional(),
  paymentSchedule: z.union([z.string().trim().max(300), z.null()]).optional(),
  active: z.boolean().default(true),
});

export const UpdatePackageSchema = CreatePackageSchema.partial();

export const AssignContractSchema = z.object({
  clientId: z.string().uuid('Valid clientId is required'),
  packageId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
  packageName: z.string().trim().min(2).max(140).optional(),
  agreedPricePaise: z.number().int().min(0).optional(),
  discountPaise: z.number().int().min(0).default(0),
  adManagementFeePaise: z.number().int().min(0).optional(),
  includedAdBudgetPaise: z.number().int().min(0).optional(),
  durationDays: z.number().int().min(1).max(1825).optional(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema.optional(),
  renewalDate: z.union([IsoDateSchema, z.literal(''), z.null()]).optional(),
  platforms: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  exclusions: z.union([z.string().trim().max(1000), z.null()]).optional(),
  paymentSchedule: z.union([z.string().trim().max(300), z.null()]).optional(),
  deliverables: z.array(DeliverableTemplateSchema).max(40).optional(),
});

export const UpdateContractSchema = z.object({
  packageName: z.string().trim().min(2).max(140).optional(),
  agreedPricePaise: z.number().int().min(0).optional(),
  discountPaise: z.number().int().min(0).optional(),
  adManagementFeePaise: z.number().int().min(0).optional(),
  includedAdBudgetPaise: z.number().int().min(0).optional(),
  durationDays: z.number().int().min(1).max(1825).optional(),
  startDate: IsoDateSchema.optional(),
  endDate: IsoDateSchema.optional(),
  renewalDate: z.union([IsoDateSchema, z.literal(''), z.null()]).optional(),
  platforms: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  exclusions: z.union([z.string().trim().max(1000), z.null()]).optional(),
  paymentSchedule: z.union([z.string().trim().max(300), z.null()]).optional(),
  lifecycleStatus: z.enum(CONTRACT_LIFECYCLE_STATUSES).optional(),
  statusReason: z.union([z.string().trim().max(500), z.null()]).optional(),
  deliverables: z.array(DeliverableTemplateSchema).max(40).optional(),
});

export const ContractApprovalDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.union([z.string().trim().max(500), z.null()]).optional(),
});

export const UpdateDeliverableUsageSchema = z.object({
  usageCount: z.number().int().min(0).max(100000),
});

export const CreateContractRequestSchema = z.object({
  contractId: z.string().uuid('Valid contractId is required'),
  requestType: z.enum(CONTRACT_REQUEST_TYPES),
  details: z.string().trim().min(5, 'Please describe your request').max(1500),
});

export const ReviewContractRequestSchema = z.object({
  status: z.enum(CONTRACT_REQUEST_STATUSES).refine((v) => v !== 'open', {
    message: 'Review status must be approved, rejected, or completed',
  }),
  reviewNotes: z.union([z.string().trim().max(1000), z.null()]).optional(),
});
