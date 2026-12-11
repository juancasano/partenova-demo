import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * URL base de la API REST de ParteNova (`/api/v1` en dev con proxy,
 * o URL completa en Capacitor / producción).
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => normalizeBaseUrl(environment.apiBaseUrl),
});

export function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

export function buildApiUrl(baseUrl: string, endpoint: string): string {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${normalizedBase}${normalizedEndpoint}`;
}
