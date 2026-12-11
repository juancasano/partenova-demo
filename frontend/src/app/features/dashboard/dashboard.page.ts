import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import type { DashboardSummary, HealthStatus } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { DashboardService } from '../../core/services/dashboard.service';
import { HealthService } from '../../core/services/health.service';
import { extractApiError } from '../../core/utils/api-error.util';
import { formatCentsToEuro } from '../../core/utils/money.util';

@Component({
  selector: 'app-dashboard-page',
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <h1 class="page-title">Resumen de actividad</h1>
          <p class="page-subtitle">Estado actual de tus presupuestos y partes de trabajo.</p>
        </div>
        <div class="btn-row">
          <a class="btn btn-primary" routerLink="/quotes/new">+ Presupuesto</a>
          <a class="btn btn-ghost" routerLink="/work-orders/new">+ Parte</a>
        </div>
      </header>

      @if (errorMessage(); as error) {
        <div class="alert alert--error" role="alert">{{ error }}</div>
      }

      @if (loading()) {
        <article class="panel">Cargando resumen…</article>
      } @else if (summary(); as data) {
        @if (data.plan_usage; as usage) {
          @if (usage.billing_test_enabled) {
            <a class="btn btn-ghost btn-sm" routerLink="/plans">Planes de prueba</a>
          }
          <section class="panel page-stack" aria-labelledby="plan-title">
            <div>
              <h2 id="plan-title" style="margin: 0; font-size: 1.05rem;">
                Plan {{ usage.plan === 'pro' ? 'Pro' : 'Free' }}
              </h2>
              <p class="page-subtitle">
                @if (usage.limits_enabled) {
                  El nuevo cupo empieza el
                  <time [attr.datetime]="usage.resets_on">{{
                    usage.resets_on | date: 'dd/MM/yyyy'
                  }}</time>.
                } @else {
                  Altas de este mes. Las cuotas están desactivadas en este entorno.
                }
              </p>
            </div>
            <div class="stat-grid">
              <div>
                <span class="stat-label">Presupuestos nuevos</span>
                <strong class="stat-value tabular-nums">
                  {{
                    usage.limits_enabled
                      ? usage.quotes.used + ' de ' + usage.quotes.limit
                      : usage.quotes.used
                  }}
                </strong>
              </div>
              <div>
                <span class="stat-label">Partes nuevos</span>
                <strong class="stat-value tabular-nums">
                  {{
                    usage.limits_enabled
                      ? usage.work_orders.used + ' de ' + usage.work_orders.limit
                      : usage.work_orders.used
                  }}
                </strong>
              </div>
            </div>
          </section>
        }

        <div class="stat-grid">
          <article class="stat-card">
            <span class="stat-label">Aceptados este mes</span>
            <strong class="stat-value tabular-nums">
              {{ formatEuro(data.accepted_quotes_monthly_total_cents) }}
            </strong>
          </article>
          <article class="stat-card">
            <span class="stat-label">Presupuestos enviados</span>
            <strong class="stat-value tabular-nums">{{ data.quotes_by_status.sent }}</strong>
          </article>
          <article class="stat-card">
            <span class="stat-label">Partes abiertos</span>
            <strong class="stat-value tabular-nums">{{ data.work_orders_by_status.open }}</strong>
          </article>
          <article class="stat-card">
            <span class="stat-label">Partes firmados</span>
            <strong class="stat-value tabular-nums">{{ data.work_orders_by_status.signed }}</strong>
          </article>
        </div>

        <article class="panel">
          <h2 style="margin: 0 0 0.75rem; font-size: 1.05rem;">Desglose de presupuestos</h2>
          <div class="chip-row">
            <span class="badge">Borradores: {{ data.quotes_by_status.draft }}</span>
            <span class="badge badge--info">Enviados: {{ data.quotes_by_status.sent }}</span>
            <span class="badge badge--ok">Aceptados: {{ data.quotes_by_status.accepted }}</span>
            <span class="badge badge--danger"
              >Rechazados: {{ data.quotes_by_status.rejected }}</span
            >
          </div>
        </article>
      }

      <article class="panel">
        <div class="page-header">
          <div>
            <h2 style="margin: 0; font-size: 1.05rem;">Estado de servicios</h2>
            <p class="page-subtitle">
              Comprueba MariaDB y almacenamiento S3 en <code>/api/v1/health</code>.
            </p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            (click)="checkHealth()"
            [disabled]="checkingHealth()"
          >
            {{ checkingHealth() ? 'Comprobando…' : 'Comprobar API' }}
          </button>
        </div>

        @if (health(); as status) {
          <p style="margin: 0.75rem 0 0;">
            <span class="badge badge--ok">
              API {{ status.status }} · DB {{ status.db }} · S3 {{ status.s3 }}
            </span>
          </p>
        } @else if (healthError(); as hErr) {
          <p style="margin: 0.75rem 0 0;">
            <span class="badge badge--warn">{{ hErr }}</span>
          </p>
        }
      </article>
    </section>
  `,
})
export class DashboardPage implements OnInit {
  private readonly dashboardService = inject(DashboardService);
  private readonly healthService = inject(HealthService);

  protected readonly loading = signal(true);
  protected readonly summary = signal<DashboardSummary | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly checkingHealth = signal(false);
  protected readonly health = signal<HealthStatus | null>(null);
  protected readonly healthError = signal<string | null>(null);

  constructor() {
    inject(AuthService).refreshUser().pipe(takeUntilDestroyed()).subscribe();
  }

  ngOnInit(): void {
    this.loadSummary();
  }

  protected formatEuro(cents: number): string {
    return formatCentsToEuro(cents);
  }

  protected loadSummary(): void {
    this.loading.set(true);
    this.errorMessage.set(null);

    this.dashboardService.getSummary().subscribe({
      next: (data) => {
        this.summary.set(data);
        this.loading.set(false);
      },
      error: (err) => {
        this.errorMessage.set(extractApiError(err, 'No se pudo cargar el resumen.').message);
        this.loading.set(false);
      },
    });
  }

  protected checkHealth(): void {
    this.checkingHealth.set(true);
    this.healthError.set(null);

    this.healthService.checkHealth().subscribe({
      next: (status) => {
        this.health.set(status);
        this.checkingHealth.set(false);
      },
      error: (err) => {
        this.health.set(null);
        this.healthError.set(extractApiError(err, 'Sin respuesta de /api/v1/health').message);
        this.checkingHealth.set(false);
      },
    });
  }
}
