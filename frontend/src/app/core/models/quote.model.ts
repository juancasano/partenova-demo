import type { TaxRate } from './api.model';
import type { Client } from './client.model';

export interface PdfEmailReview {
  documented_client: {
    id: number;
    name: string;
    tax_id: string | null;
    email: string | null;
  } | null;
  suggested_recipient: string | null;
  stale: boolean;
}

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected';

export interface QuoteItem {
  id?: number;
  description: string;
  quantity: number;
  unit_price_cents: number;
  tax_rate: TaxRate;
  position: number;
}

export interface Quote {
  id: number;
  client_id: number;
  client?: Client;
  number: string;
  status: QuoteStatus;
  issue_date: string;
  valid_until: string | null;
  subtotal_cents: number;
  tax_cents: number;
  irpf_rate: number;
  irpf_cents: number;
  total_cents: number;
  notes: string | null;
  has_pdf: boolean;
  pdf_stale?: boolean;
  acceptance_revision?: string;
  email_revision?: string | null;
  email_review?: PdfEmailReview | null;
  work_order_id: number | null;
  items?: QuoteItem[];
}

export interface QuotePayload {
  client_id: number;
  issue_date: string;
  valid_until?: string | null;
  irpf_rate: number;
  notes?: string | null;
  items: QuoteItem[];
}

export interface UpdateQuoteStatusPayload {
  status: QuoteStatus;
  acceptance_revision?: string | null;
}

export interface PresignedPdfResponse {
  url: string;
  expires_in: number;
  email_revision?: string | null;
  email_review?: PdfEmailReview | null;
}
