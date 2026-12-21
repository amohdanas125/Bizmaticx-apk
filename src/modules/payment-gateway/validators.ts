import { z } from 'zod';

export const CreateGatewayOrderSchema = z.object({
  invoiceId: z.string().uuid('Valid invoiceId is required'),
  amountPaise: z.number().int().positive('Amount must be positive').optional(),
});

export const VerifyGatewayPaymentSchema = z.object({
  orderId: z.string().trim().min(4, 'Gateway orderId is required').max(120),
  paymentId: z.string().trim().min(4, 'Gateway paymentId is required').max(120).optional(),
  signature: z.string().trim().min(16, 'Gateway signature is required').max(256).optional(),
});

export const SandboxCompleteOrderSchema = z.object({
  orderId: z.string().trim().min(4, 'Gateway orderId is required').max(120),
  simulateFailure: z.boolean().default(false),
  failureReason: z.string().trim().max(240).optional().nullable(),
});
