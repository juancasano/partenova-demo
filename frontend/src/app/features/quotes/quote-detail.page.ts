import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  PristineChangeEvent,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { distinctUntilChanged, filter, map, Subject, takeUntil } from 'rxjs';
import type { Client, Quote, QuoteStatus, TaxRate } from '../../core/models';
import { ClientsService } from '../../core/services/clients.service';
import { PdfShareService } from '../../core/services/pdf-share.service';
import { ProfileService } from '../../core/services/profile.service';
import { QuotesService } from '../../core/services/quotes.service';
import { extractApiError, type ParsedApiError } from '../../core/utils/api-error.util';
import { businessTodayIso } from '../../core/utils/date.util';
import { formatCentsToEuro } from '../../core/utils/money.util';
import {
  createEmptyLineItem,
  EditableLineItem,
  fromApiLineItems,
  LineItemsEditorComponent,
  toApiLineItems,
} from '../../shared/components/line-items-editor/line-items-editor';
import { PdfDeliveryHelp } from '../../shared/components/pdf-delivery-help/pdf-delivery-help';
import { PdfEmailAction } from '../../shared/components/pdf-email-action/pdf-email-action';

const ALLOWED_NEXT_STATUSES: Record<QuoteStatus, QuoteStatus[]> = {
  draft: ['sent', 'accepted', 'rejected'],
  sent: ['draft', 'accepted', 'rejected'],
  accepted: [],
  rejected: [],
};

const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: 'Borrador',
  sent: 'Enviado',
  accepted: 'Aceptado',
  rejected: 'Rechazado',
};

@Component({
  selector: 'app-quote-detail-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LineItemsEditorComponent,
    PdfDeliveryHelp,
    PdfEmailAction,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <a class="item-card__meta" routerLink="/quotes">← Volver a presupuestos</a>
          <h1 class="page-title">
            {{ currentQuote()?.number || (isDetailRoute() ? 'Presupuesto' : 'Nuevo presupuesto') }}
          </h1>
        </div>
        @if (currentQuote(); as q) {
          <span class="badge">{{ statusLabel(q.status) }}</span>
        }
      </header>

      @if (feedback(); as msg) {
        <div class="alert alert--ok" role="status">{{ msg }}</div>
      }
      @if (errorMessage(); as error) {
        <div class="alert alert--error" role="alert">
          {{ error }}
          @if (conflictWorkOrderId(); as woId) {
            <a
              class="btn btn-ghost btn-sm"
              style="margin-left: 0.5rem;"
              [routerLink]="['/work-orders', woId]"
            >
              Abrir parte existente
            </a>
          }
        </div>
      }

      @if (currentQuote()?.work_order_id; as woId) {
        <div class="alert alert--warn">
          Este presupuesto ya está convertido a parte de trabajo y queda bloqueado para edición.
          <a
            class="btn btn-ghost btn-sm"
            style="margin-left: 0.5rem;"
            [routerLink]="['/work-orders', woId]"
          >
            Ver parte #{{ woId }}
          </a>
        </div>
      } @else if (currentQuote()?.status === 'rejected') {
        <p class="item-card__meta">
          Este presupuesto fue rechazado y su contenido es de solo lectura.
        </p>
      }

      @if (loading()) {
        <article class="panel">Cargando datos…</article>
      } @else if (isDetailRoute() && !currentQuote()) {
        <article class="panel empty-state">
          <a routerLink="/quotes">Volver al listado</a>
        </article>
      } @else {
        <form class="page-stack" [formGroup]="form" (ngSubmit)="save()">
          <article class="panel">
            <div class="form-grid">
              <div class="field">
                <label for="quote-client">Cliente *</label>
                <select id="quote-client" formControlName="client_id">
                  <option [ngValue]="0">Selecciona un cliente…</option>
                  @for (client of clients(); track client.id) {
                    <option [ngValue]="client.id">{{ client.name }}</option>
                  }
                </select>
                @if (fieldError('client_id'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
                @if (clientsLoaded() && clients().length === 0) {
                  <p class="item-card__meta">
                    No tienes clientes todavía. <a routerLink="/clients">Crea uno primero</a>.
                  </p>
                }
              </div>

              <div class="field">
                <label for="quote-irpf">IRPF (%)</label>
                <input
                  id="quote-irpf"
                  type="number"
                  min="0"
                  max="30"
                  step="1"
                  formControlName="irpf_rate"
                />
                @if (fieldError('irpf_rate'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="quote-issue">Fecha emisión *</label>
                <input id="quote-issue" type="date" formControlName="issue_date" />
                @if (fieldError('issue_date'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="quote-valid">Válido hasta</label>
                <input
                  id="quote-valid"
                  type="date"
                  formControlName="valid_until"
                  [attr.min]="form.controls.issue_date.value || null"
                />
                @if (fieldError('valid_until'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field field--full">
                <label for="quote-notes">Notas y condiciones</label>
                <textarea id="quote-notes" formControlName="notes"></textarea>
                @if (fieldError('notes'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>
            </div>
          </article>

          <article class="panel">
            @if (itemsFieldError(); as msg) {
              <p class="field-error" style="margin-bottom: 0.5rem;">{{ msg }}</p>
            }
            <app-line-items-editor
              [items]="lineItems()"
              [irpfRate]="
                form.controls.irpf_rate.invalid ? 0 : (form.controls.irpf_rate.value ?? 0)
              "
              [defaultTaxRate]="defaultTaxRate()"
              [readonly]="isLocked() || operationInProgress()"
              [allowEmpty]="false"
              (itemsChange)="updateLineItems($event)"
            />
          </article>

          @if (!isLocked()) {
            <div class="btn-row">
              <button type="submit" class="btn btn-primary" [disabled]="operationInProgress()">
                {{
                  saving() ? 'Guardando…' : currentQuote() ? 'Guardar cambios' : 'Crear presupuesto'
                }}
              </button>
            </div>
          }
        </form>

        @if (currentQuote(); as q) {
          <article class="panel page-stack">
            <div class="page-header">
              <div>
                <h2 style="margin: 0; font-size: 1.05rem;">Acciones del presupuesto</h2>
                <p class="item-card__meta tabular-nums">
                  Total guardado en servidor: <strong>{{ formatEuro(q.total_cents) }}</strong>
                </p>
              </div>
            </div>

            @if (hasUnsavedChanges()) {
              <div class="alert alert--warn" role="status">
                Guarda los cambios antes de cambiar el estado, usar el PDF o convertir el
                presupuesto.
                @if (q.status === 'accepted') {
                  Si guardas cambios en este presupuesto aceptado, volverá a borrador.
                }
              </div>
            }

            @if (nextStatuses().length > 0) {
              <div>
                <p class="item-card__meta" style="margin-bottom: 0.45rem;">Cambiar estado:</p>
                <div class="btn-row">
                  @for (nextStatus of nextStatuses(); track nextStatus) {
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      [disabled]="savedActionsDisabled()"
                      (click)="changeStatus(nextStatus)"
                    >
                      Pasar a {{ statusLabel(nextStatus) }}
                    </button>
                  }
                </div>
              </div>
              @if (q.status === 'draft' && q.has_pdf) {
                <p class="item-card__meta">
                  Pasar a Enviado invalida el PDF actual. Genera uno nuevo tras cambiar el estado.
                </p>
              }
              @if (nextStatuses().includes('accepted')) {
                <p class="item-card__meta">
                  Cuando el cliente acepte el presupuesto, pulsa «Pasar a Aceptado». Después
                  aparecerá «Convertir a parte».
                </p>
              }
            }

            <div class="btn-row">
              @if (isLocked() && q.has_pdf) {
                <p class="item-card__meta">PDF histórico del presupuesto.</p>
              } @else {
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  [disabled]="savedActionsDisabled()"
                  (click)="openOrGeneratePdf(true)"
                >
                  {{ q.has_pdf ? 'Regenerar PDF' : 'Generar PDF' }}
                </button>
              }

              @if (pdfStale()) {
                <p class="item-card__meta">
                  Regenera y revisa el PDF antes de abrirlo, compartirlo o enviarlo.
                </p>
              } @else if (q.has_pdf) {
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  [disabled]="savedActionsDisabled()"
                  (click)="openOrGeneratePdf(false)"
                >
                  Abrir PDF
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  [disabled]="savedActionsDisabled()"
                  (click)="sharePdf()"
                >
                  Compartir PDF
                </button>
                @if (q.email_revision; as revision) {
                  <app-pdf-email-action
                    resource="quotes"
                    [documentId]="q.id"
                    [documentNumber]="q.number"
                    [revision]="revision"
                    [clientEmail]="q.email_review?.suggested_recipient ?? null"
                    [documentedClient]="q.email_review?.documented_client ?? null"
                    [requiresManualReview]="q.email_review?.documented_client === null"
                    [disabled]="savedActionsDisabled()"
                    (pdfError)="applyPdfError($event)"
                  />
                }
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  [disabled]="savedActionsDisabled()"
                  (click)="shareViaWhatsApp()"
                >
                  WhatsApp
                </button>
              }

              @if (q.status === 'accepted' && !q.work_order_id) {
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  [disabled]="savedActionsDisabled()"
                  (click)="convertToWorkOrder()"
                >
                  Convertir a parte
                </button>
              }
            </div>
            @if (q.has_pdf && !pdfStale()) {
              <app-pdf-delivery-help />
            }

            @if (!q.work_order_id) {
              <div class="btn-row">
                @if (confirmDelete()) {
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    [disabled]="operationInProgress()"
                    (click)="deleteQuote()"
                  >
                    Confirmar eliminación
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    (click)="confirmDelete.set(false)"
                  >
                    Cancelar
                  </button>
                } @else {
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    (click)="confirmDelete.set(true)"
                  >
                    Eliminar presupuesto
                  </button>
                }
              </div>
            }
          </article>
        }
      }
    </section>
  `,
})
export class QuoteDetailPage implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly quotesService = inject(QuotesService);
  private readonly clientsService = inject(ClientsService);
  private readonly profileService = inject(ProfileService);
  private readonly pdfShare = inject(PdfShareService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly routeChanged = new Subject<void>();
  private routeRevision = 0;

  protected readonly loading = signal(true);
  protected readonly isDetailRoute = signal(false);
  protected readonly saving = signal(false);
  protected readonly busyAction = signal(false);
  protected readonly confirmDelete = signal(false);
  protected readonly clients = signal<Client[]>([]);
  protected readonly clientsLoaded = signal(false);
  protected readonly currentQuote = signal<Quote | null>(null);
  protected readonly defaultTaxRate = signal<TaxRate>(21);
  protected readonly lineItems = signal<EditableLineItem[]>([createEmptyLineItem(21)]);
  protected readonly feedback = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string[]>>({});
  protected readonly conflictWorkOrderId = signal<number | null>(null);

  protected readonly isLocked = computed(() => {
    const quote = this.currentQuote();
    return Boolean(quote?.work_order_id) || quote?.status === 'rejected';
  });
  protected readonly pdfStale = computed(() => {
    const quote = this.currentQuote();
    return Boolean(quote?.pdf_stale || quote?.email_review?.stale);
  });
  protected readonly nextStatuses = computed(() => {
    const status = this.currentQuote()?.status;
    return status ? ALLOWED_NEXT_STATUSES[status] : [];
  });

  protected readonly form = this.fb.group({
    client_id: [0, [Validators.min(1)]],
    issue_date: [businessTodayIso(), [Validators.required]],
    valid_until: [''],
    irpf_rate: this.fb.control<number | null>(0, [
      Validators.min(0),
      Validators.max(30),
      Validators.pattern(/^\d+$/),
    ]),
    notes: [''],
  });
  protected readonly hasUnsavedChanges = toSignal(
    this.form.events.pipe(
      filter((event) => event instanceof PristineChangeEvent),
      map((event) => !event.pristine),
    ),
    { initialValue: false },
  );
  protected readonly operationInProgress = computed(() => this.saving() || this.busyAction());
  protected readonly savedActionsDisabled = computed(
    () => this.operationInProgress() || this.hasUnsavedChanges(),
  );

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => {
      this.routeRevision++;
      this.routeChanged.next();
    });
    this.route.paramMap
      .pipe(
        map((params) => params.get('id')),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => this.openRoute(id));

    this.clientsService
      .listForSelector()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (clients) => {
          this.clients.set(mergeClientOption(clients, this.currentQuote()?.client));
          this.clientsLoaded.set(true);
        },
        error: (err) => {
          if (!this.errorMessage()) {
            this.errorMessage.set(
              extractApiError(err, 'No se pudo cargar la lista de clientes.').message,
            );
          }
        },
      });
  }

  private openRoute(idParam: string | null): void {
    const detail = idParam !== null && idParam !== 'new';
    const created = !this.isDetailRoute() ? this.currentQuote() : null;
    this.isDetailRoute.set(detail);
    if (created && idParam === String(created.id)) {
      return;
    }

    this.routeRevision++;
    this.routeChanged.next();
    this.currentQuote.set(null);
    this.loading.set(true);
    this.saving.set(false);
    this.busyAction.set(false);
    this.confirmDelete.set(false);
    this.feedback.set(null);
    this.errorMessage.set(null);
    this.fieldErrors.set({});
    this.conflictWorkOrderId.set(null);
    this.defaultTaxRate.set(21);
    this.lineItems.set([createEmptyLineItem(21)]);
    this.form.enable({ emitEvent: false });
    this.form.reset({ issue_date: businessTodayIso() });

    if (detail) {
      const id = Number(idParam);
      if (!/^\d+$/.test(idParam) || !Number.isSafeInteger(id) || id < 1) {
        this.errorMessage.set('Identificador de presupuesto no válido.');
        this.loading.set(false);
        return;
      }
      this.loadQuote(id);
      return;
    }

    this.profileService
      .getProfile()
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (profile) => {
          this.defaultTaxRate.set(profile.default_tax_rate);
          this.form.patchValue({ irpf_rate: profile.default_irpf_rate });
          this.lineItems.set([createEmptyLineItem(profile.default_tax_rate)]);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
        },
      });
  }

  protected fieldError(field: string): string | null {
    const irpf = this.form.controls.irpf_rate;
    if (field === 'irpf_rate' && irpf.invalid && (irpf.dirty || irpf.touched)) {
      return 'Introduce un porcentaje entero entre 0 y 30.';
    }
    return this.fieldErrors()[field]?.[0] ?? null;
  }

  protected itemsFieldError(): string | null {
    const errors = this.fieldErrors();
    for (const [key, messages] of Object.entries(errors)) {
      if ((key === 'items' || key.startsWith('items.')) && messages[0]) {
        return messages[0];
      }
    }
    return null;
  }

  protected statusLabel(status: QuoteStatus): string {
    return STATUS_LABELS[status];
  }

  protected formatEuro(cents: number): string {
    return formatCentsToEuro(cents);
  }

  protected updateLineItems(items: EditableLineItem[]): void {
    if (this.isLocked() || this.operationInProgress()) {
      return;
    }
    this.lineItems.set(items);
    this.form.markAsDirty();
  }

  protected save(): void {
    if (
      this.loading() ||
      this.isLocked() ||
      this.operationInProgress() ||
      (this.isDetailRoute() && !this.currentQuote())
    ) {
      return;
    }

    const irpf = this.form.controls.irpf_rate;
    if (irpf.invalid) {
      irpf.markAsTouched();
      this.feedback.set(null);
      this.errorMessage.set(null);
      return;
    }

    const raw = this.form.getRawValue();
    if (raw.client_id < 1) {
      this.errorMessage.set('Selecciona un cliente.');
      return;
    }

    const parsedLines = toApiLineItems(this.lineItems());
    if (parsedLines.error || parsedLines.items.length === 0) {
      this.errorMessage.set(parsedLines.error ?? 'Añade al menos un concepto.');
      return;
    }

    const payload = {
      client_id: Number(raw.client_id),
      issue_date: raw.issue_date,
      valid_until: raw.valid_until.trim() || null,
      irpf_rate: raw.irpf_rate ?? 0,
      notes: raw.notes.trim() || null,
      items: parsedLines.items,
    };

    this.saving.set(true);
    this.form.disable({ emitEvent: false });
    this.feedback.set(null);
    this.errorMessage.set(null);
    this.fieldErrors.set({});

    const existing = this.currentQuote();
    const request$ = existing
      ? this.quotesService.update(existing.id, payload)
      : this.quotesService.create(payload);

    request$.pipe(takeUntil(this.routeChanged)).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.applyQuote(saved);
        if (existing?.status === 'accepted' && saved.status === 'draft') {
          this.feedback.set(
            'Cambios guardados. Vuelve a aceptar el presupuesto antes de convertirlo.',
          );
        } else {
          this.feedback.set(existing ? 'Presupuesto actualizado.' : 'Presupuesto creado.');
        }
        if (!existing) {
          void this.router.navigate(['/quotes', saved.id], { replaceUrl: true });
        }
      },
      error: (err) => {
        const parsed = extractApiError(err, 'No se pudo guardar el presupuesto.');
        this.errorMessage.set(parsed.message);
        this.fieldErrors.set(parsed.fieldErrors);
        this.form.enable({ emitEvent: false });
        this.saving.set(false);
      },
    });
  }

  protected changeStatus(nextStatus: QuoteStatus): void {
    const quote = this.currentQuote();
    if (!quote || this.savedActionsDisabled()) {
      return;
    }

    if (nextStatus === 'accepted' && !quote.acceptance_revision) {
      this.errorMessage.set('Actualiza ParteNova para poder revisar y aceptar el presupuesto.');
      return;
    }

    this.busyAction.set(true);
    this.form.disable({ emitEvent: false });
    this.errorMessage.set(null);
    this.feedback.set(null);

    const payload =
      nextStatus === 'accepted'
        ? { status: nextStatus, acceptance_revision: quote.acceptance_revision }
        : { status: nextStatus };
    this.quotesService
      .changeStatus(quote.id, payload)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (updated) => {
          this.applyQuote(updated);
          this.feedback.set(`Estado actualizado a ${STATUS_LABELS[updated.status]}.`);
          this.busyAction.set(false);
        },
        error: (err) => {
          const error = extractApiError(err, 'No se pudo cambiar el estado.');
          this.errorMessage.set(error.message);
          this.busyAction.set(false);
          if (error.code === 'QUOTE_REVISION_MISMATCH') {
            this.currentQuote.set(null);
            this.loadQuote(quote.id);
          } else {
            this.form.enable({ emitEvent: false });
          }
        },
      });
  }

  protected openOrGeneratePdf(forceGenerate: boolean): void {
    const quote = this.currentQuote();
    if (
      !quote ||
      this.savedActionsDisabled() ||
      (forceGenerate ? this.isLocked() && quote.has_pdf : this.pdfStale())
    ) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);

    const req$ =
      forceGenerate || !quote.has_pdf
        ? this.quotesService.generatePdf(quote.id)
        : this.quotesService.getPdf(quote.id);

    req$.pipe(takeUntil(this.routeChanged)).subscribe({
      next: (res) => {
        this.currentQuote.set({
          ...quote,
          has_pdf: true,
          pdf_stale: false,
          email_revision: res.email_revision,
          email_review: res.email_review,
        });
        this.pdfShare.openPdf(res.url);
        this.feedback.set('PDF listo.');
        this.busyAction.set(false);
      },
      error: (err) => {
        this.handlePdfError(err, 'No se pudo obtener el PDF.');
        this.busyAction.set(false);
      },
    });
  }

  protected sharePdf(): void {
    const quote = this.currentQuote();
    if (!quote || this.savedActionsDisabled() || this.pdfStale()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    const routeRevision = this.routeRevision;
    this.quotesService
      .getPdf(quote.id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: async (res) => {
          try {
            const outcome = await this.pdfShare.sharePdf(
              res.url,
              `${quote.number}.pdf`,
              `Presupuesto ${quote.number}`,
              `Presupuesto ${quote.number} (${formatCentsToEuro(quote.total_cents)})`,
            );
            if (routeRevision === this.routeRevision && outcome === 'opened') {
              this.feedback.set(
                'Tu navegador no soporta compartir archivos directamente; PDF abierto.',
              );
            }
          } catch (err) {
            if (routeRevision === this.routeRevision) {
              this.handlePdfError(err, 'No se pudo compartir el PDF.');
            }
          } finally {
            if (routeRevision === this.routeRevision) this.busyAction.set(false);
          }
        },
        error: (err) => {
          this.handlePdfError(err, 'No se pudo compartir el PDF.');
          this.busyAction.set(false);
        },
      });
  }

  protected shareViaWhatsApp(): void {
    const quote = this.currentQuote();
    if (!quote || this.savedActionsDisabled() || this.pdfStale()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    this.quotesService
      .getPdf(quote.id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (res) => {
          this.pdfShare.openWhatsAppLink(
            `Te envío el presupuesto ${quote.number} (${formatCentsToEuro(quote.total_cents)}):`,
            res.url,
          );
          this.feedback.set('Enlace temporal de 10 min abierto en WhatsApp.');
          this.busyAction.set(false);
        },
        error: (err) => {
          this.handlePdfError(err, 'No se pudo obtener el enlace del PDF.');
          this.busyAction.set(false);
        },
      });
  }

  protected convertToWorkOrder(): void {
    const quote = this.currentQuote();
    if (!quote || this.savedActionsDisabled()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.conflictWorkOrderId.set(null);

    this.quotesService
      .convertToWorkOrder(quote.id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (workOrder) => {
          this.busyAction.set(false);
          void this.router.navigate(['/work-orders', workOrder.id]);
        },
        error: (err) => {
          const parsed = extractApiError(err, 'No se pudo convertir el presupuesto.');
          this.errorMessage.set(parsed.message);
          this.conflictWorkOrderId.set(parsed.workOrderId ?? null);
          this.busyAction.set(false);
        },
      });
  }

  protected deleteQuote(): void {
    const quote = this.currentQuote();
    if (!quote || this.operationInProgress()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    this.quotesService
      .remove(quote.id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: () => {
          this.busyAction.set(false);
          void this.router.navigate(['/quotes']);
        },
        error: (err) => {
          this.errorMessage.set(
            extractApiError(err, 'No se pudo eliminar el presupuesto.').message,
          );
          this.busyAction.set(false);
        },
      });
  }

  private loadQuote(id: number): void {
    this.loading.set(true);
    this.quotesService
      .get(id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (quote) => {
          this.applyQuote(quote);
          this.loading.set(false);
        },
        error: (err) => {
          const error = extractApiError(err, 'No se pudo cargar el presupuesto.');
          this.errorMessage.set(
            error.status === 404 ? 'Presupuesto no encontrado.' : error.message,
          );
          this.loading.set(false);
        },
      });
  }

  private handlePdfError(err: unknown, fallback: string): void {
    this.applyPdfError(extractApiError(err, fallback));
  }

  protected applyPdfError(error: ParsedApiError): void {
    if (error.code === 'QUOTE_PDF_STALE') {
      this.currentQuote.update((quote) => (quote ? { ...quote, pdf_stale: true } : quote));
    } else if (error.status === 404) {
      this.currentQuote.update((quote) =>
        quote
          ? { ...quote, has_pdf: false, pdf_stale: false, email_revision: null, email_review: null }
          : quote,
      );
    }
    this.errorMessage.set(error.message);
  }

  private applyQuote(quote: Quote): void {
    this.currentQuote.set(quote);
    this.clients.update((list) => mergeClientOption(list, quote.client));
    this.form.patchValue({
      client_id: quote.client_id,
      issue_date: quote.issue_date,
      valid_until: quote.valid_until ?? '',
      irpf_rate: quote.irpf_rate,
      notes: quote.notes ?? '',
    });

    if (this.isLocked()) {
      this.form.disable();
    } else {
      this.form.enable();
    }

    this.lineItems.set(
      quote.items && quote.items.length > 0
        ? fromApiLineItems(quote.items)
        : [createEmptyLineItem(this.defaultTaxRate())],
    );
    this.form.markAsPristine();
  }
}

function mergeClientOption(list: Client[], client: Client | undefined): Client[] {
  if (!client || list.some((item) => item.id === client.id)) {
    return list;
  }
  return [client, ...list];
}
