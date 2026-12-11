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
import type { PaginationMeta, Quote, QuoteStatus } from '../../core/models';
import { QuotesService } from '../../core/services/quotes.service';
import { extractApiError } from '../../core/utils/api-error.util';
import { formatCentsToEuro } from '../../core/utils/money.util';

const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: 'Borrador',
  sent: 'Enviado',
  accepted: 'Aceptado',
  rejected: 'Rechazado',
};

@Component({
  selector: 'app-quotes-page',
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <h1 class="page-title">Presupuestos</h1>
          <p class="page-subtitle">Crea presupuestos, genera su PDF y conviértelos a parte.</p>
        </div>
        <a class="btn btn-primary" routerLink="/quotes/new">+ Nuevo presupuesto</a>
      </header>

      <div class="chip-row" role="group" aria-label="Filtrar por estado">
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
          [class.chip--active]="statusFilter() === 'draft'"
          (click)="setStatus('draft')"
        >
          Borrador
        </button>
        <button
          type="button"
          class="chip"
          [class.chip--active]="statusFilter() === 'sent'"
          (click)="setStatus('sent')"
        >
          Enviado
        </button>
        <button
          type="button"
          class="chip"
          [class.chip--active]="statusFilter() === 'accepted'"
          (click)="setStatus('accepted')"
        >
          Aceptado
        </button>
        <button
          type="button"
          class="chip"
          [class.chip--active]="statusFilter() === 'rejected'"
          (click)="setStatus('rejected')"
        >
          Rechazado
        </button>
      </div>

      <div class="field">
        <input
          type="search"
          [formControl]="searchControl"
          placeholder="Buscar por número (PRE-...) o cliente…"
          aria-label="Buscar presupuestos"
        />
      </div>

      @if (errorMessage(); as error) {
        <div class="alert alert--error" role="alert">{{ error }}</div>
      }

      @if (loading()) {
        <article class="panel">Cargando presupuestos…</article>
      } @else if (quotes().length === 0) {
        <article class="panel empty-state">No hay presupuestos con ese filtro.</article>
      } @else {
        <div class="list-stack">
          @for (quote of quotes(); track quote.id) {
            <article class="item-card">
              <div class="item-card__head">
                <a class="item-card__title" [routerLink]="['/quotes', quote.id]">
                  {{ quote.number }} · {{ quote.client?.name || 'Cliente #' + quote.client_id }}
                </a>
                <span class="badge" [class]="statusBadgeClass(quote.status)">
                  {{ statusLabel(quote.status) }}
                </span>
              </div>

              <div class="item-card__head">
                <span class="item-card__meta">
                  Fecha: {{ quote.issue_date | date: 'dd/MM/yyyy' }}
                  @if (quote.work_order_id) {
                    · Con parte asociado
                  }
                </span>
                <strong class="tabular-nums">{{ formatEuro(quote.total_cents) }}</strong>
              </div>

              <div class="btn-row">
                <a class="btn btn-ghost btn-sm" [routerLink]="['/quotes', quote.id]">Abrir</a>
                @if (quote.work_order_id) {
                  <a
                    class="btn btn-ghost btn-sm"
                    [routerLink]="['/work-orders', quote.work_order_id]"
                  >
                    Ver parte
                  </a>
                }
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
                (click)="loadQuotes(pageMeta.current_page - 1)"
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
                (click)="loadQuotes(pageMeta.current_page + 1)"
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
export class QuotesPage implements OnInit {
  private readonly quotesService = inject(QuotesService);
  private readonly destroyRef = inject(DestroyRef);
  private listRequest?: Subscription;

  protected readonly searchControl = new FormControl('', { nonNullable: true });
  protected readonly statusFilter = signal<QuoteStatus | ''>('');
  protected readonly quotes = signal<Quote[]>([]);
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
      .subscribe(() => this.loadQuotes(1));

    this.loadQuotes(1);
  }

  protected setStatus(status: QuoteStatus | ''): void {
    this.statusFilter.set(status);
    this.loadQuotes(1);
  }

  protected loadQuotes(page = 1): void {
    this.listRequest?.unsubscribe();
    this.loading.set(true);
    this.errorMessage.set(null);

    this.listRequest = this.quotesService
      .list({
        status: this.statusFilter(),
        search: this.searchControl.value.trim(),
        page,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.quotes.set(res.data);
          this.meta.set(res.meta);
          this.loading.set(false);
        },
        error: (err) => {
          this.errorMessage.set(
            extractApiError(err, 'No se pudieron cargar los presupuestos.').message,
          );
          this.loading.set(false);
        },
      });
  }

  protected formatEuro(cents: number): string {
    return formatCentsToEuro(cents);
  }

  protected statusLabel(status: QuoteStatus): string {
    return STATUS_LABELS[status];
  }

  protected statusBadgeClass(status: QuoteStatus): string {
    switch (status) {
      case 'accepted':
        return 'badge badge--ok';
      case 'sent':
        return 'badge badge--info';
      case 'rejected':
        return 'badge badge--danger';
      default:
        return 'badge';
    }
  }
}
