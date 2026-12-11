import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthTokenService } from '../services/auth-token.service';
import { AuthService } from '../services/auth.service';
import { PendingPdfEmails } from '../services/pending-pdf-emails.service';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpTesting: HttpTestingController;
  let authTokenService: AuthTokenService;
  let routerNavigateSpy: ReturnType<typeof vi.fn>;
  let mockRouter: { url: string; navigate: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    routerNavigateSpy = vi.fn().mockResolvedValue(true);
    mockRouter = { url: '/dashboard', navigate: routerNavigateSpy };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: mockRouter },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
    authTokenService = TestBed.inject(AuthTokenService);
    authTokenService.clearToken();
  });

  afterEach(() => {
    httpTesting.verify();
    authTokenService.clearToken();
  });

  it('añade cabecera Authorization Bearer cuando existe token', () => {
    authTokenService.setToken('tok-123');

    http.get('/api/v1/quotes').subscribe();

    const req = httpTesting.expectOne('/api/v1/quotes');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok-123');
    expect(req.request.headers.get('Accept')).toBe('application/json');
    req.flush({ data: [] });
  });

  it('limpia token y navega a /login ante un 401 de una ruta protegida', () => {
    authTokenService.setToken('expired-token');
    const pending = TestBed.inject(PendingPdfEmails).requests;
    pending.set('pdf', {
      id: 'pdf',
      recipient: 'cliente@example.test',
      sendAnother: false,
      uncertain: true,
    });
    const auth = TestBed.inject(AuthService);
    const user = { id: 1, name: 'Usuario de prueba', email: 'usuario@example.test', plan: 'free' };
    auth.ensureUserLoaded().subscribe();
    httpTesting.expectOne('/api/v1/auth/me').flush({ data: user });
    expect(auth.currentUser()?.plan).toBe('free');
    auth.refreshUser().subscribe();
    httpTesting.expectOne('/api/v1/auth/me').flush({ data: { ...user, plan: 'pro' } });
    expect(auth.currentUser()?.plan).toBe('pro');

    let caughtError: HttpErrorResponse | undefined;

    http.get('/api/v1/quotes').subscribe({
      error: (err: HttpErrorResponse) => {
        caughtError = err;
      },
    });

    const req = httpTesting.expectOne('/api/v1/quotes');
    req.flush({ message: 'No autenticado' }, { status: 401, statusText: 'Unauthorized' });

    expect(caughtError?.status).toBe(401);
    expect(authTokenService.token()).toBeNull();
    expect(auth.currentUser()).toBeNull();
    expect(pending.size).toBe(0);
    expect(routerNavigateSpy).toHaveBeenCalledWith(['/login']);
  });

  it('cierra la sesión local antes de la respuesta y conserva el token capturado para revocarlo', () => {
    authTokenService.setToken('logout-token');
    const pending = TestBed.inject(PendingPdfEmails).requests;
    pending.set('pdf', {
      id: 'pdf',
      recipient: 'cliente@example.test',
      sendAnother: false,
      uncertain: true,
    });

    TestBed.inject(AuthService).logout();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/v1/auth/logout' });
    expect(request.request.headers.get('Authorization')).toBe('Bearer logout-token');
    expect(authTokenService.token()).toBeNull();
    expect(pending.size).toBe(0);
    expect(routerNavigateSpy).toHaveBeenCalledExactlyOnceWith(['/login']);

    authTokenService.setToken('new-session');
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(authTokenService.token()).toBe('new-session');
    expect(routerNavigateSpy).toHaveBeenCalledTimes(1);
  });

  it('conserva la sesión nueva si llega un 401 de la sesión anterior', () => {
    authTokenService.setToken('old-token');
    http.get('/api/v1/quotes').subscribe({ error: () => undefined });
    const oldRequest = httpTesting.expectOne('/api/v1/quotes');

    authTokenService.setToken('new-token');
    oldRequest.flush({ message: 'No autenticado' }, { status: 401, statusText: 'Unauthorized' });

    expect(authTokenService.token()).toBe('new-token');
    expect(routerNavigateSpy).not.toHaveBeenCalled();
  });

  it('ignora el 401 procedente de /auth/login sin redirigir ni borrar estado de navegación', () => {
    authTokenService.setToken('existing-token');
    mockRouter.url = '/login';
    let caughtError: HttpErrorResponse | undefined;

    http.post('/api/v1/auth/login', { email: 'demo@partenova.test', password: 'mal' }).subscribe({
      error: (err: HttpErrorResponse) => {
        caughtError = err;
      },
    });

    const req = httpTesting.expectOne('/api/v1/auth/login');
    req.flush({ message: 'Credenciales inválidas' }, { status: 401, statusText: 'Unauthorized' });

    expect(caughtError?.status).toBe(401);
    expect(authTokenService.token()).toBe('existing-token');
    expect(routerNavigateSpy).not.toHaveBeenCalled();
  });

  it('no envía el token Bearer a URLs externas a API_BASE_URL', () => {
    authTokenService.setToken('tok-123');

    http.get('https://external.example.test/file.pdf').subscribe();

    const req = httpTesting.expectOne('https://external.example.test/file.pdf');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });
});
