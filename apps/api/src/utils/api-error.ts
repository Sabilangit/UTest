import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'STUDY_NOT_ACTIVE'
  | 'STUDY_QUOTA_REACHED'
  | 'SEGMENT_FULL'
  | 'SCREENED_OUT'
  | 'DEVICE_NOT_SUPPORTED'
  | 'RATE_LIMITED'
  | 'FIGMA_RATE_LIMIT'
  | 'INTERNAL_ERROR';

export function apiError(
  c: Context,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
  details: Record<string, unknown> = {},
) {
  return c.json(
    {
      error: {
        code,
        message,
        details,
      },
    },
    status,
  );
}
