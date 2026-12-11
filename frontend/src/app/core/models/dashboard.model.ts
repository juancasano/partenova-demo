import type { User } from './auth.model';
import type { QuoteStatus } from './quote.model';
import type { WorkOrderStatus } from './work-order.model';

interface DocumentUsage {
  used: number;
  limit: number;
}

export interface PlanUsage {
  billing_test_enabled?: boolean;
  plan: User['plan'];
  limits_enabled: boolean;
  resets_on: string;
  quotes: DocumentUsage;
  work_orders: DocumentUsage;
}

export interface DashboardSummary {
  quotes_by_status: Record<QuoteStatus, number>;
  work_orders_by_status: Record<WorkOrderStatus, number>;
  accepted_quotes_monthly_total_cents: number;
  plan_usage?: PlanUsage;
}
