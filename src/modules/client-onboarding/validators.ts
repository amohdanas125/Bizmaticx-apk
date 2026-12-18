import { z } from 'zod';

const optionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const CreateOnboardingInviteSchema = z.object({
  clientId: optionalUuid,
  leadId: optionalUuid,
  branchId: optionalUuid,
  inviteeName: z.string().trim().min(2, 'Contact name is required').max(120),
  inviteeEmail: z.string().trim().email('Valid email is required').max(160),
  inviteePhone: z.string().trim().min(8, 'Valid phone number is required').max(30),
  suggestedPackageId: optionalUuid,
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

export const SubmitPublicOnboardingSchema = z.object({
  businessName: z.string().trim().min(2, 'Business / Brand name is required').max(140),
  contactName: z.string().trim().min(2, 'Contact name is required').max(120),
  phone: z.string().trim().min(8, 'Phone number is required').max(30),
  email: z.string().trim().email('Valid email is required').max(160),
  billingAddress: z.string().trim().max(300).optional().nullable(),
  gstin: z.string().trim().max(24).optional().nullable(),
  brandBrief: z.string().trim().min(5, 'Brand brief is required').max(2000),
  targetAudience: z.string().trim().max(400).optional().nullable(),
  instagramHandle: z.string().trim().max(100).optional().nullable(),
  websiteUrl: z.string().trim().max(240).optional().nullable(),
  username: z
    .string()
    .trim()
    .min(3, 'User ID must be at least 3 characters')
    .max(64)
    .regex(
      /^[a-zA-Z0-9._@-]+$/,
      'User ID can contain only letters, numbers, dots, underscores, @, and hyphens',
    ),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  requestedPackageId: optionalUuid,
});
