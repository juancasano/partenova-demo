import { HttpClient } from '@angular/common/http';
import { inject, Injectable, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, defer, finalize, map, Observable, of, shareReplay, tap } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../config/api.config';
import type { ApiResponse, AuthResponse, LoginRequest, RegisterRequest, User } from '../models';
import { AuthTokenService } from './auth-token.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly tokenService = inject(AuthTokenService);
  private readonly router = inject(Router);
  private userRequest?: { token: string; result: Observable<User | null> };

  private readonly userSignal = linkedSignal<string | null, User | null>({
    source: this.tokenService.token,
    computation: () => null,
  });
  readonly currentUser = this.userSignal.asReadonly();

  login(payload: LoginRequest): Observable<AuthResponse> {
    return this.http
      .post<ApiResponse<AuthResponse>>(buildApiUrl(this.apiBaseUrl, '/auth/login'), payload)
      .pipe(
        map((res) => res.data),
        tap((data) => {
          this.tokenService.setToken(data.token);
          this.userSignal.set(data.user);
        }),
      );
  }

  register(payload: RegisterRequest): Observable<AuthResponse> {
    return this.http
      .post<ApiResponse<AuthResponse>>(buildApiUrl(this.apiBaseUrl, '/auth/register'), payload)
      .pipe(
        map((res) => res.data),
        tap((data) => {
          this.tokenService.setToken(data.token);
          this.userSignal.set(data.user);
        }),
      );
  }

  ensureUserLoaded(): Observable<User | null> {
    if (!this.tokenService.isAuthenticated()) {
      this.userSignal.set(null);
      return of(null);
    }

    const cached = this.userSignal();
    return cached ? of(cached) : this.refreshUser();
  }

  refreshUser(): Observable<User | null> {
    return defer(() => {
      const token = this.tokenService.token();
      if (!token) {
        return of(null);
      }
      if (this.userRequest?.token === token) {
        return this.userRequest.result;
      }

      const result = this.http
        .get<ApiResponse<User>>(buildApiUrl(this.apiBaseUrl, '/auth/me'))
        .pipe(
          map((res) => (this.tokenService.token() === token ? res.data : null)),
          tap((user) => {
            if (user) {
              this.userSignal.set(user);
            }
          }),
          catchError(() => of(null)),
          finalize(() => {
            if (this.userRequest?.result === result) {
              this.userRequest = undefined;
            }
          }),
          shareReplay({ bufferSize: 1, refCount: true }),
        );
      this.userRequest = { token, result };
      return result;
    });
  }

  logout(): void {
    const token = this.tokenService.token();
    if (token) {
      this.http
        .post(
          buildApiUrl(this.apiBaseUrl, '/auth/logout'),
          {},
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        )
        .pipe(catchError(() => of(null)))
        .subscribe();
    }

    this.tokenService.clearToken();
    this.userSignal.set(null);
    void this.router.navigate(['/login']);
  }
}
