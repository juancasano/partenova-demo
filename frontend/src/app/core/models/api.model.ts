export type TaxRate = 21 | 10 | 4 | 0;

export interface ApiResponse<T> {
  data: T;
}

export interface PaginationMeta {
  current_page: number;
  from: number | null;
  last_page: number;
  per_page: number;
  to: number | null;
  total: number;
}

export interface PaginationLinks {
  first: string | null;
  last: string | null;
  prev: string | null;
  next: string | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
  links: PaginationLinks;
}

export interface ApiError {
  message: string;
  code?: 'PLAN_LIMIT_REACHED' | string;
  errors?: Record<string, string[]>;
  work_order_id?: number;
}

export interface HealthStatus {
  status: 'ok' | 'error';
  db: 'ok' | 'error';
  s3: 'ok' | 'error';
}
