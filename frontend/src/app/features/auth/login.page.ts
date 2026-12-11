import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { extractApiError } from '../../core/utils/api-error.util';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .login-wrap {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 1.5rem 1rem calc(1.5rem + env(safe-area-inset-bottom));
    }

    .login-card {
      width: 100%;
      max-width: 420px;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .mode-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.375rem;
      padding: 0.25rem;
      border-radius: var(--radius-md);
      background: var(--bg-subtle);
    }

    .mode-tab {
      min-height: 40px;
      border: 0;
      border-radius: var(--radius-sm);
      background: transparent;
      font-weight: 600;
      color: var(--ink-secondary);
      cursor: pointer;
    }

    .mode-tab.is-active {
      background: var(--bg-surface);
      color: var(--ink-primary);
      box-shadow: var(--shadow-xs);
    }
  `,
  template: `
    <main class="login-wrap">
      <section class="panel login-card" aria-labelledby="auth-title">
        <div>
          <h1 id="auth-title" class="page-title">ParteNova</h1>
          <p class="page-subtitle">Presupuestos en PDF y partes con fotos y firma.</p>
        </div>

        <div class="mode-tabs" role="tablist">
          <button
            type="button"
            class="mode-tab"
            [class.is-active]="mode() === 'login'"
            (click)="setMode('login')"
          >
            Entrar
          </button>
          <button
            type="button"
            class="mode-tab"
            [class.is-active]="mode() === 'register'"
            (click)="setMode('register')"
          >
            Crear cuenta
          </button>
        </div>

        @if (errorMessage(); as error) {
          <div class="alert alert--error" role="alert">{{ error }}</div>
        }

        @if (mode() === 'login') {
          <form class="page-stack" [formGroup]="loginForm" (ngSubmit)="submitLogin()">
            <div class="field">
              <label for="login-email">Correo electrónico</label>
              <input
                id="login-email"
                type="email"
                formControlName="email"
                autocomplete="email"
                placeholder="tu@correo.com"
              />
              @if (fieldError('email'); as msg) {
                <p class="field-error">{{ msg }}</p>
              }
            </div>

            <div class="field">
              <label for="login-password">Contraseña</label>
              <input
                id="login-password"
                type="password"
                formControlName="password"
                autocomplete="current-password"
              />
              @if (fieldError('password'); as msg) {
                <p class="field-error">{{ msg }}</p>
              }
            </div>

            <button type="submit" class="btn btn-primary" [disabled]="submitting()">
              {{ submitting() ? 'Entrando…' : 'Iniciar sesión' }}
            </button>
          </form>
        } @else {
          <form class="page-stack" [formGroup]="registerForm" (ngSubmit)="submitRegister()">
            <div class="field">
              <label for="reg-name">Nombre o empresa</label>
              <input id="reg-name" type="text" formControlName="name" autocomplete="name" />
              @if (fieldError('name'); as msg) {
                <p class="field-error">{{ msg }}</p>
              }
            </div>

            <div class="field">
              <label for="reg-email">Correo electrónico</label>
              <input id="reg-email" type="email" formControlName="email" autocomplete="email" />
              @if (fieldError('email'); as msg) {
                <p class="field-error">{{ msg }}</p>
              }
            </div>

            <div class="field">
              <label for="reg-password">Contraseña (mín. 8 caracteres)</label>
              <input
                id="reg-password"
                type="password"
                formControlName="password"
                autocomplete="new-password"
              />
              @if (fieldError('password'); as msg) {
                <p class="field-error">{{ msg }}</p>
              }
            </div>

            <div class="field">
              <label for="reg-password-confirm">Repite la contraseña</label>
              <input
                id="reg-password-confirm"
                type="password"
                formControlName="password_confirmation"
                autocomplete="new-password"
              />
            </div>

            <button type="submit" class="btn btn-primary" [disabled]="submitting()">
              {{ submitting() ? 'Creando cuenta…' : 'Registrarme' }}
            </button>
          </form>
        }
        <a class="btn btn-ghost" routerLink="/como-se-usa">Cómo se usa</a>
      </section>
    </main>
  `,
})
export class LoginPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly mode = signal<'login' | 'register'>('login');
  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string[]>>({});

  protected readonly loginForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  protected readonly registerForm = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(255)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    password_confirmation: ['', [Validators.required]],
  });

  protected setMode(nextMode: 'login' | 'register'): void {
    this.mode.set(nextMode);
    this.errorMessage.set(null);
    this.fieldErrors.set({});
  }

  protected fieldError(field: string): string | null {
    return this.fieldErrors()[field]?.[0] ?? null;
  }

  protected submitLogin(): void {
    if (this.submitting()) return;
    const email = this.loginForm.controls.email;
    email.setValue(email.value.trim(), { emitEvent: false });
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      this.errorMessage.set('Introduce un correo válido y tu contraseña.');
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    this.fieldErrors.set({});

    this.authService.login(this.loginForm.getRawValue()).subscribe({
      next: () => {
        this.submitting.set(false);
        void this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        const parsed = extractApiError(err, 'No se pudo iniciar sesión.');
        this.errorMessage.set(parsed.message);
        this.fieldErrors.set(parsed.fieldErrors);
        this.submitting.set(false);
      },
    });
  }

  protected submitRegister(): void {
    if (this.submitting()) return;
    const email = this.registerForm.controls.email;
    email.setValue(email.value.trim(), { emitEvent: false });
    const raw = this.registerForm.getRawValue();
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      this.errorMessage.set('Revisa los datos del registro (contraseña mínimo 8 caracteres).');
      return;
    }

    if (raw.password !== raw.password_confirmation) {
      this.errorMessage.set('Las contraseñas no coinciden.');
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    this.fieldErrors.set({});

    this.authService.register(raw).subscribe({
      next: () => {
        this.submitting.set(false);
        void this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        const parsed = extractApiError(err, 'No se pudo completar el registro.');
        this.errorMessage.set(parsed.message);
        this.fieldErrors.set(parsed.fieldErrors);
        this.submitting.set(false);
      },
    });
  }
}
