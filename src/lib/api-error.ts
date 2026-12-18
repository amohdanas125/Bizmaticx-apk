import { ZodError } from 'zod';

export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'MFA_REQUIRED'
  | 'INTERNAL_ERROR';

export interface APIErrorPayload {
  error: {
    code: ApiErrorCode;
    message: string;
    details: unknown | null;
  };
}

/** Domain/boundary error mapped cleanly to standardized HTTP JSON responses. */
export class AppError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: unknown | null;

  constructor(status: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details ?? null;
  }
}

export function apiError(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: unknown,
  headers?: HeadersInit,
): Response {
  const body: APIErrorPayload = {
    error: {
      code,
      message,
      details: details ?? null,
    },
  };
  return Response.json(body, { status, headers });
}

/** Converts unknown thrown errors into safe API responses without leaking internals. */
export function handleRouteError(error: unknown): Response {
  if (error instanceof AppError) {
    return apiError(error.status, error.code, error.message, error.details);
  }
  if (error instanceof ZodError) {
    return apiError(422, 'VALIDATION_ERROR', 'Invalid request payload', error.flatten());
  }
  console.error('[API_ERROR]', error);
  return apiError(500, 'INTERNAL_ERROR', 'An unexpected server error occurred');
}
