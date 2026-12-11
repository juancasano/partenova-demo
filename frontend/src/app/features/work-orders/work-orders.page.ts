import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { debounceTime, distinctUntilChanged, map, type Subscription } from 'rxjs';
import type { PaginationMeta, WorkOrder, WorkOrderStatus } from '../../core/models';
import { WorkOrdersService } from '../../core/services/work-orders.service';
import { extractApiError } from '../../core/utils/api-error.util';
import { formatCentsToEuro } from '../../core/utils/money.util';

@Component({
  selector: 'app-work-orders-page',
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <h1 class="page-title">Partes de trabajo</h1>
          <p class="page-subtitle">
            Documenta trabajos con fotos antes/después y firma en pantalla.
          </p>
        </div>
        <a class="btn btn-primary" routerLink="/work-orders/new">+ Nuevo parte</a>
      </header>

      <div class="chip-row" role="group" aria-label="Filtrar partes por estado">
        <button
          type="button"
          class="chip"
          [class.chip--active]="statusFilter() === ''"
          (click)="setStatus('')"
        >
          Todos
        </button>
        <button
          type="button"
          class="chip"
          [class.chip--active]="statusFilter() === 'open'"
          (click)="setStatus('open')"
        >
          Abiertos
        </button>
        <button
          type="button"
          class="chip"
          [class.chip--active]="statusFilter() === 'signed'"
          (click)="setStatus('signed')"
        >
          Firmados
        </button>
      </div>

      <div class="field">
        <input
          type="search"
          [formControl]="searchControl"
          placeholder="Buscar por número (PAR-...), resumen o cliente…"
          aria-label="Buscar partes de trabajo"
        />
      </div>

      @if (errorMessage(); as error) {
        <div class="alert alert--error" role="alert">{{ error }}</div>
      }

      @if (loading()) {
        <article class="panel">Cargando partes de trabajo…</article>
      } @else if (orders().length === 0) {
        <article class="panel empty-state">No hay partes de trabajo con ese filtro.</article>
      } @else {
        <div class="list-stack">
          @for (order of orders(); track order.id) {
            <article class="item-card">
              <div class="item-card__head">
                <a class="item-card__title" [routerLink]="['/work-orders', order.id]">
                  {{ order.number }} · {{ order.client?.name || 'Cliente #' + order.client_id }}
                </a>
                <span class="badge" [class.badge--ok]="order.status === 'signed'">
                  {{ order.status === 'signed' ? 'Firmado' : 'Abierto' }}
                </span>
              </div>

              <div class="item-card__head">
                <span class="item-card__meta"
                  >Fecha: {{ order.work_date | date: 'dd/MM/yyyy' }}</span
                >
                <strong class="tabular-nums">{{ formatEuro(order.total_cents) }}</strong>
              </div>

              @if (order.summary) {
                <p class="item-card__meta">{{ order.summary }}</p>
              }

              <div class="btn-row">
                <a class="btn btn-ghost btn-sm" [routerLink]="['/work-orders', order.id]">Abrir</a>
              </div>
            </article>
          }
        </div>

        @if (meta(); as pageMeta) {
          @if (pageMeta.last_page > 1) {
            <div class="pagination-row">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                [disabled]="pageMeta.current_page <= 1"
                (click)="loadOrders(pageMeta.current_page - 1)"
              >
                Anterior
              </button>
              <span class="item-card__meta">
                Página {{ pageMeta.current_page }} de {{ pageMeta.last_page }}
              </span>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                [disabled]="pageMeta.current_page >= pageMeta.last_page"
                (click)="loadOrders(pageMeta.current_page + 1)"
              >
                Siguiente
              </button>
            </div>
          }
        }
      }
    </section>
  `,
})
export class WorkOrdersPage implements OnInit {
  private readonly workOrdersService = inject(WorkOrdersService);
  private readonly destroyRef = inject(DestroyRef);
  private listRequest?: Subscription;

  protected readonly searchControl = new FormControl('', { nonNullable: true });
  protected readonly statusFilter = signal<WorkOrderStatus | ''>('');
  protected readonly orders = signal<WorkOrder[]>([]);
  protected readonly meta = signal<PaginationMeta | null>(null);
  protected readonly loading = signal(true);
  protected readonly errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    this.searchControl.valueChanges
      .pipe(
        map((search) => search.trim()),
        debounceTime(300),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.loadOrders(1));

    this.loadOrders(1);
  }

  protected setStatus(status: WorkOrderStatus | ''): void {
    this.statusFilter.set(status);
    this.loadOrders(1);
  }

  protected loadOrders(page = 1): void {
    this.listRequest?.unsubscribe();
    this.loading.set(true);
    this.errorMessage.set(null);

    this.listRequest = this.workOrdersService
      .list({
        status: this.statusFilter(),
        search: this.searchControl.value.trim(),
        page,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.orders.set(res.data);
          this.meta.set(res.meta);
          this.loading.set(false);
        },
        error: (err) => {
          this.errorMessage.set(
            extractApiError(err, 'No se pudieron cargar los partes de trabajo.').message,
          );
          this.loading.set(false);
        },
      });
  }

  protected formatEuro(cents: number): string {
    return formatCentsToEuro(cents);
  }
}
