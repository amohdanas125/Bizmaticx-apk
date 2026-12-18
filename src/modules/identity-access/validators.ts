import { z } from 'zod';
import { ROLES, USER_STATUSES } from './types';

export const LoginSchema = z.object({
  identifier: z.string().trim().min(2, 'User ID or email is required').max(120),
  password: z.string().min(1, 'Password is required').max(200),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(200),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
});

export const VerifyMfaSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

export const CreateUserSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  username: z
    .string()
    .trim()
    .min(3, 'User ID must be at least 3 characters')
    .max(64)
    .regex(
      /^[a-zA-Z0-9._@-]+$/,
      'User ID can contain only letters, numbers, dots, underscores, @, and hyphens',
    ),
  email: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional(),
  phone: z.union([z.string().trim().max(30), z.null()]).optional(),
  role: z.enum(ROLES),
  clientId: z.union([z.string().uuid('Invalid clientId UUID'), z.literal(''), z.null()]).optional(),
  temporaryPassword: z.union([z.string().min(8).max(128), z.literal('')]).optional(),
});

export const ResetPasswordSchema = z.object({
  temporaryPassword: z.union([z.string().min(8).max(128), z.literal('')]).optional(),
});

export const UpdateUserStatusSchema = z.object({
  status: z.enum(USER_STATUSES),
});
