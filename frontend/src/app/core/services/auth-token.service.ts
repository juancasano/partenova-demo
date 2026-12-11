import { computed, inject, Injectable, signal } from '@angular/core';
import { PendingPdfEmails } from './pending-pdf-emails.service';

const TOKEN_STORAGE_KEY = 'partepro_auth_token';

@Injectable({ providedIn: 'root' })
export class AuthTokenService {
  private readonly pendingPdfEmails = inject(PendingPdfEmails);
  private readonly tokenSignal = signal<string | null>(readStoredToken());

  readonly token = this.tokenSignal.asReadonly();
  readonly isAuthenticated = computed(() => Boolean(this.tokenSignal()));

  setToken(token: string): void {
    const trimmed = token.trim();
    const next = trimmed === '' ? null : trimmed;
    if (this.tokenSignal() !== next) this.pendingPdfEmails.requests.clear();
    this.tokenSignal.set(next);
    writeStoredToken(next);
  }

  clearToken(): void {
    this.pendingPdfEmails.requests.clear();
    this.tokenSignal.set(null);
    writeStoredToken(null);
  }
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') {
      return null;
    }
    const storage = window.localStorage;
    return typeof storage?.getItem === 'function' ? storage : null;
  } catch {
    return null;
  }
}

function readStoredToken(): string | null {
  try {
    return getSafeStorage()?.getItem(TOKEN_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    const storage = getSafeStorage();
    if (!storage) {
      return;
    }
    if (token === null) {
      storage.removeItem(TOKEN_STORAGE_KEY);
    } else {
      storage.setItem(TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // Ignorar fallo si el navegador restringe almacenamiento local.
  }
}
