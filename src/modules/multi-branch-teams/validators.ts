import { z } from 'zod';
import { TEAM_DEPARTMENTS } from './types';

const optionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const CreateBranchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required').max(100),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,16}$/, 'Branch code must be 2-16 uppercase letters, digits, or hyphens'),
  city: z.string().trim().min(2, 'City is required').max(80),
  address: z.string().trim().max(300).optional().nullable(),
  gstin: z.string().trim().max(24).optional().nullable(),
  isHeadquarters: z.boolean().default(false),
});

export const UpdateBranchSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().max(300).optional().nullable(),
  gstin: z.string().trim().max(24).optional().nullable(),
  isHeadquarters: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const CreateTeamSchema = z.object({
  branchId: z.string().uuid('Valid branchId is required'),
  name: z.string().trim().min(2, 'Team name is required').max(100),
  department: z.enum(TEAM_DEPARTMENTS),
  leadUserId: optionalUuid,
});

export const UpdateTeamSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  department: z.enum(TEAM_DEPARTMENTS).optional(),
  leadUserId: optionalUuid,
  isActive: z.boolean().optional(),
});

export const AssignBranchEntitySchema = z.object({
  entityType: z.enum(['user', 'client', 'lead']),
  branchId: z.string().uuid('Valid branchId is required'),
  targetId: z.string().uuid('Valid targetId is required'),
  teamId: optionalUuid,
});
