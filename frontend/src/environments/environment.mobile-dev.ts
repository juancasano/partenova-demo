import type { AppEnvironment } from './environment.model';

/**
 * Perfil para pruebas en móvil Android (Capacitor) por USB usando:
 * `adb reverse tcp:8080 tcp:8080` y `adb reverse tcp:4566 tcp:4566`.
 */
export const environment: AppEnvironment = {
  production: false,
  apiBaseUrl: 'http://localhost:8080/api/v1',
};
