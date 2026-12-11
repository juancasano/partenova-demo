import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../../core/config/api.config';
import type { ApiResponse } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { extractApiError } from '../../core/utils/api-error.util';
import { formatBusinessDateEs } from '../../core/utils/date.util';

interface BillingStatus {
  enabled: boolean;
  plan: 'free' | 'pro';
  can_manage: boolean;
  status: string | null;
  paid_through: string | null;
  free: { quotes: number; work_orders: number };
  pro: { quotes: number; work_orders: number };
}

@Component({
  selector: 'app-plans-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <a class="item-card__meta" routerLink="/dashboard">← Volver a Inicio</a>
          <h1 class="page-title">Planes</h1>
          @if (billing()?.enabled) {
            <p class="page-subtitle">Prueba la suscripción en Stripe sin cargos reales.</p>
          }
        </div>
      </header>
      @if (error(); as message) {
        <p class="alert alert--error" role="alert">{{ message }}</p>
      }
      @if (billing(); as details) {
        <article class="panel page-stack">
          <h2>Tu plan {{ details.plan === 'pro' ? 'Pro' : 'Free' }}</h2>
          <p>
            {{ details[details.plan].quotes }} presupuestos y
            {{ details[details.plan].work_orders }}
            partes nuevos al mes.
          </p>
          @if (paidThrough(); as date) {
            <p>Periodo pagado hasta {{ date }}.</p>
          }
          @if (details.enabled) {
            <div class="btn-row">
              @if (details.plan === 'free') {
                <button
                  class="btn btn-primary"
                  type="button"
                  [disabled]="busy()"
                  (click)="go('checkout')"
                >
                  Probar ParteNova Pro
                </button>
              }
              @if (details.can_manage) {
                <button
                  class="btn btn-ghost"
                  type="button"
                  [disabled]="busy()"
                  (click)="go('portal')"
                >
                  Gestionar suscripción de prueba
                </button>
              }
            </div>
            @if (details.plan === 'free') {
              <p class="item-card__meta">
                Pro incluye {{ details.pro.quotes }} presupuestos y
                {{ details.pro.work_orders }} partes nuevos al mes. Stripe muestra el precio de
                prueba antes de confirmar.
              </p>
            }
          }
        </article>
      } @else if (!error()) {
        <p role="status">Cargando planes…</p>
      }
    </section>
  `,
})
export class PlansPage {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly url = buildApiUrl(inject(API_BASE_URL), '/billing/stripe-test');
  protected readonly billing = signal<BillingStatus | null>(null);
  protected readonly paidThrough = computed(() => {
    const end = Date.parse(this.billing()?.paid_through ?? '');
    return end > Date.now() ? formatBusinessDateEs(new Date(end)) : null;
  });
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    inject(AuthService).refreshUser().pipe(takeUntilDestroyed()).subscribe();
    this.http
      .get<ApiResponse<BillingStatus>>(this.url)
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: ({ data }) => this.billing.set(data),
        error: (error) =>
          this.error.set(extractApiError(error, 'No se pudieron cargar los planes.').message),
      });
  }

  protected go(action: 'checkout' | 'portal'): void {
    if (this.busy() || !this.billing()?.enabled) return;
    this.busy.set(true);
    this.error.set(null);
    this.http
      .post<ApiResponse<{ url: string }>>(`${this.url}/${action}`, {})
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: ({ data }) => window.location.assign(data.url),
        error: (error) =>
          this.error.set(extractApiError(error, 'No se pudo abrir Stripe de pruebas.').message),
      });
  }
}
