import { HttpErrorResponse } from '@angular/common/http';
import type { ApiError } from '../models';

export interface ParsedApiError {
  status: number;
  message: string;
  code?: string;
  fieldErrors: Record<string, string[]>;
  workOrderId?: number;
}

export function extractApiError(
  error: unknown,
  fallbackMessage = 'No se ha podido completar la operación.',
): ParsedApiError {
  if (!(error instanceof HttpErrorResponse)) {
    return {
      status: 0,
      message: error instanceof Error && error.message ? error.message : fallbackMessage,
      fieldErrors: {},
    };
  }

  if (error.status === 0) {
    return {
      status: 0,
      message: 'Sin conexión con el servidor. Comprueba la red o el backend local.',
      fieldErrors: {},
    };
  }

  const payload =
    typeof error.error === 'object' && error.error !== null
      ? (error.error as Partial<ApiError>)
      : null;

  return {
    status: error.status,
    message:
      typeof payload?.message === 'string' && payload.message.trim() !== ''
        ? payload.message
        : fallbackMessage,
    code: typeof payload?.code === 'string' ? payload.code : undefined,
    fieldErrors:
      typeof payload?.errors === 'object' && payload.errors !== null ? payload.errors : {},
    workOrderId: typeof payload?.work_order_id === 'number' ? payload.work_order_id : undefined,
  };
}
