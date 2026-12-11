import type { TaxRate } from './api.model';
import type { Client } from './client.model';
import type { PdfEmailReview } from './quote.model';

export type WorkOrderStatus = 'open' | 'signed';
export type PhotoPhase = 'before' | 'during' | 'after';

export interface WorkOrderItem {
  id?: number;
  description: string;
  quantity: number;
  unit_price_cents: number;
  tax_rate: TaxRate;
  position: number;
}

export interface WorkOrderPhoto {
  id: number;
  phase: PhotoPhase;
  caption: string | null;
  mime_type: string;
  size_bytes: number;
  url: string;
}

export interface WorkOrder {
  id: number;
  client_id: number;
  client?: Client;
  quote_id: number | null;
  number: string;
  status: WorkOrderStatus;
  work_date: string;
  summary: string | null;
  subtotal_cents: number;
  tax_cents: number;
  irpf_rate: number;
  irpf_cents: number;
  total_cents: number;
  signed_by_name: string | null;
  signed_at: string | null;
  signing_revision?: string;
  signing_issuer?: {
    name: string;
    tax_id: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    legal_footer: string | null;
    logo_url: string | null;
  };
  signature_url?: string | null;
  has_pdf: boolean;
  email_revision?: string | null;
  email_review?: PdfEmailReview | null;
  items?: WorkOrderItem[];
  photos?: WorkOrderPhoto[];
}

export interface WorkOrderPayload {
  client_id: number;
  work_date: string;
  summary?: string | null;
  irpf_rate: number;
  items: WorkOrderItem[];
}

export interface SignWorkOrderPayload {
  signed_by_name: string;
  signature: File | Blob | string;
}
