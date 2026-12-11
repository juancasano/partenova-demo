import type { AppEnvironment } from './environment.model';

declare const PARTEPRO_MOBILE_API_BASE_URL: string;

export const environment: AppEnvironment = {
  production: true,
  apiBaseUrl: PARTEPRO_MOBILE_API_BASE_URL,
};
