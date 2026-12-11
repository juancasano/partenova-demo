export interface AppEnvironment {
  production: boolean;
  /** URL base de la API (`/api/v1` tras Caddy/proxy, o URL completa en producción/Capacitor). */
  apiBaseUrl: string;
}
