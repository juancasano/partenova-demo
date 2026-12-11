import type { TaxRate } from './api.model';

export interface BusinessProfile {
  business_name: string | null;
  tax_id: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  default_tax_rate: TaxRate;
  default_irpf_rate: number;
  legal_footer: string | null;
  logo_url: string | null;
}

export interface UpdateBusinessProfileRequest {
  business_name?: string | null;
  tax_id?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  default_tax_rate: TaxRate;
  default_irpf_rate: number;
  legal_footer?: string | null;
}
