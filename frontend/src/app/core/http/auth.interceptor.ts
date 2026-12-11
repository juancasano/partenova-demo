import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { API_BASE_URL, normalizeBaseUrl } from '../config/api.config';
import { AuthTokenService } from '../services/auth-token.service';

const LOGIN_ENDPOINT_PATTERN = /\/auth\/login(?:$|[?#])/;

function isApiRequest(url: string, apiBaseUrl: string): boolean {
  const base = normalizeBaseUrl(apiBaseUrl);
  return url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`);
}

/**
 * Adjunta el token Bearer de Sanctum solo a peticiones dirigidas a la API de ParteNova
 * y redirige a `/login` ante un 401 excepto cuando procede de `/auth/login`.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const apiBaseUrl = inject(API_BASE_URL);
  if (!isApiRequest(req.url, apiBaseUrl)) {
    return next(req);
  }

  const authTokenService = inject(AuthTokenService);
  const router = inject(Router);

  const token = authTokenService.token();
  let headers = req.headers;

  if (!headers.has('Accept')) {
    headers = headers.set('Accept', 'application/json');
  }

  if (token && !headers.has('Authorization')) {
    headers = headers.set('Authorization', `Bearer ${token}`);
  }

  const authReq = req.clone({ headers });

  return next(authReq).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        authTokenService.token() === token &&
        !LOGIN_ENDPOINT_PATTERN.test(req.url)
      ) {
        authTokenService.clearToken();
        if (!router.url.startsWith('/login')) {
          void router.navigate(['/login']);
        }
      }

      return throwError(() => error);
    }),
  );
};
