import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  PristineChangeEvent,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  distinctUntilChanged,
  filter,
  finalize,
  firstValueFrom,
  map,
  type Observable,
  Subject,
  switchMap,
  takeUntil,
} from 'rxjs';
import type { Client, PhotoPhase, TaxRate, WorkOrder } from '../../core/models';
import { ClientsService } from '../../core/services/clients.service';
import { NativeMediaService } from '../../core/services/native-media.service';
import { PdfShareService } from '../../core/services/pdf-share.service';
import { ProfileService } from '../../core/services/profile.service';
import { WorkOrdersService } from '../../core/services/work-orders.service';
import { extractApiError } from '../../core/utils/api-error.util';
import { businessTodayIso, formatDateTimeEs } from '../../core/utils/date.util';
import { prepareImageFile } from '../../core/utils/image-compress.util';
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
import { SignaturePadComponent } from '../../shared/components/signature-pad/signature-pad';

const PHASE_LABELS: Record<PhotoPhase, string> = {
  before: 'Antes',
  during: 'Durante',
  after: 'Después',
};

@Component({
  selector: 'app-work-order-detail-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LineItemsEditorComponent,
    SignaturePadComponent,
    PdfDeliveryHelp,
    PdfEmailAction,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .photo-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
    }

    @media (min-width: 768px) {
      .photo-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }

    .photo-card {
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--bg-canvas);
      display: flex;
      flex-direction: column;
    }

    .photo-card img {
      width: 100%;
      height: 140px;
      object-fit: cover;
      display: block;
    }

    .photo-card__body {
      padding: 0.625rem;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .sig-saved-img {
      max-width: 320px;
      width: 100%;
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      background: #ffffff;
      padding: 0.5rem;
    }
  `,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <a class="item-card__meta" routerLink="/work-orders">← Volver a partes</a>
          <h1 class="page-title">
            {{
              currentOrder()?.number ||
                (isDetailRoute() ? 'Parte de trabajo' : 'Nuevo parte de trabajo')
            }}
          </h1>
        </div>
        @if (currentOrder(); as wo) {
          <span class="badge" [class.badge--ok]="wo.status === 'signed'">
            {{ wo.status === 'signed' ? 'Firmado' : 'Abierto' }}
          </span>
        }
      </header>

      @if (feedback(); as msg) {
        <div class="alert alert--ok" role="status">{{ msg }}</div>
      }
      @if (errorMessage(); as error) {
        <div class="alert alert--error" role="alert">{{ error }}</div>
      }
      @if (reviewRequired() && currentOrder()) {
        <div class="btn-row">
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="loading() || operationInProgress()"
            (click)="reviewLatestOrder()"
          >
            {{ hasUnsavedChanges() ? 'Descartar cambios y revisar' : 'Revisar parte actualizado' }}
          </button>
        </div>
      }

      @if (isSigned()) {
        <div class="alert alert--ok">
          Parte firmado por <strong>{{ currentOrder()?.signed_by_name }}</strong>. Queda bloqueado e
          inmutable.
        </div>
      }

      @if (loading()) {
        <article class="panel">Cargando datos…</article>
      } @else if (isDetailRoute() && !currentOrder()) {
        <article class="panel empty-state">
          <a routerLink="/work-orders">Volver al listado</a>
        </article>
      } @else {
        <form class="page-stack" [formGroup]="form" (ngSubmit)="save()">
          <article class="panel">
            <div class="form-grid">
              <div class="field">
                <label for="wo-client">Cliente *</label>
                <select id="wo-client" formControlName="client_id">
                  <option [ngValue]="0">Selecciona un cliente…</option>
                  @for (client of clients(); track client.id) {
                    <option [ngValue]="client.id">{{ client.name }}</option>
                  }
                </select>
                @if (!isDetailRoute() && clientsLoaded() && clients().length === 0) {
                  <p class="item-card__meta">
                    No tienes clientes todavía. <a routerLink="/clients">Crea uno primero</a>.
                  </p>
                }
                @if (fieldError('client_id'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="wo-date">Fecha de trabajo *</label>
                <input id="wo-date" type="date" formControlName="work_date" />
                @if (fieldError('work_date'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="wo-irpf">IRPF (%)</label>
                <input
                  id="wo-irpf"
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

              <div class="field field--full">
                <label for="wo-summary">Resumen del trabajo realizado</label>
                <textarea id="wo-summary" formControlName="summary"></textarea>
                @if (fieldError('summary'); as msg) {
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
              [readonly]="isSigned() || operationInProgress() || reviewRequired()"
              [allowEmpty]="true"
              (itemsChange)="onLineItemsChange($event)"
            />
          </article>

          @if (!isSigned()) {
            <div class="btn-row">
              <button
                type="submit"
                class="btn btn-primary"
                [disabled]="operationInProgress() || reviewRequired()"
              >
                {{ saving() ? 'Guardando…' : currentOrder() ? 'Guardar parte' : 'Crear parte' }}
              </button>
            </div>
          }
        </form>

        @if (currentOrder(); as wo) {
          <article class="panel page-stack">
            <h2 style="margin: 0; font-size: 1.05rem;">
              Fotos del trabajo ({{ wo.photos?.length ?? 0 }}/12)
            </h2>

            @if (!isSigned()) {
              <div class="form-grid" [formGroup]="photoForm">
                <div class="field">
                  <label for="photo-phase">Fase</label>
                  <select id="photo-phase" formControlName="phase">
                    <option value="before">Antes</option>
                    <option value="during">Durante</option>
                    <option value="after">Después</option>
                  </select>
                </div>

                <div class="field">
                  <label for="photo-caption">Pie de foto (opcional)</label>
                  <input
                    id="photo-caption"
                    type="text"
                    formControlName="caption"
                    placeholder="Ej. Cuadro eléctrico renovado"
                  />
                </div>
              </div>

              <div class="btn-row">
                @if (nativeMedia.isNativePlatform()) {
                  <button
                    type="button"
                    class="btn btn-ghost"
                    [disabled]="operationInProgress() || reviewRequired()"
                    (click)="captureNativePhoto()"
                  >
                    {{ uploadingPhoto() ? 'Subiendo foto…' : 'Hacer o elegir foto' }}
                  </button>
                } @else {
                  <label class="btn btn-ghost">
                    {{ uploadingPhoto() ? 'Subiendo foto…' : 'Añadir foto (cámara / galería)' }}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      [disabled]="operationInProgress() || reviewRequired()"
                      (change)="onPhotoSelected($event)"
                    />
                  </label>
                }
              </div>
            }

            @if (!wo.photos || wo.photos.length === 0) {
              <p class="item-card__meta">Sin fotos adjuntas todavía.</p>
            } @else {
              <div class="photo-grid">
                @for (photo of wo.photos; track photo.id) {
                  <div class="photo-card">
                    <img [src]="photo.url" [alt]="photo.caption || phaseLabel(photo.phase)" />
                    <div class="photo-card__body">
                      <span class="badge">{{ phaseLabel(photo.phase) }}</span>
                      @if (photo.caption) {
                        <span class="item-card__meta">{{ photo.caption }}</span>
                      }
                      @if (!isSigned()) {
                        <button
                          type="button"
                          class="btn btn-danger btn-sm"
                          [disabled]="operationInProgress() || reviewRequired()"
                          (click)="deletePhoto(photo.id)"
                        >
                          Borrar foto
                        </button>
                      }
                    </div>
                  </div>
                }
              </div>
            }
          </article>

          @if (!isSigned()) {
            <article class="panel page-stack">
              <h2 style="margin: 0; font-size: 1.05rem;">Firma del cliente</h2>
              <p id="signing-help" class="alert alert--warn">
                Revisa los datos, las fotos y las condiciones. Al firmar se cierra el parte y ya no
                podrás editarlo.
              </p>
              @if (wo.signing_issuer; as issuer) {
                <div class="page-stack">
                  @if (issuer.logo_url) {
                    <img [src]="issuer.logo_url" width="96" alt="Logotipo del emisor" />
                  }
                  <p><strong>Emisor</strong> {{ issuer.name }}</p>
                  @for (
                    detail of [issuer.tax_id, issuer.address, issuer.phone, issuer.email];
                    track $index
                  ) {
                    @if (detail) {
                      <p class="item-card__meta">{{ detail }}</p>
                    }
                  }
                  @if (issuer.legal_footer) {
                    <p><strong>Condiciones</strong></p>
                    <p style="white-space: pre-wrap">{{ issuer.legal_footer }}</p>
                  }
                </div>
              }

              <div class="field">
                <label for="sign-name">Nombre y apellidos del firmante *</label>
                <input
                  id="sign-name"
                  type="text"
                  [formControl]="signedByName"
                  placeholder="Ej. Carlos Martín"
                />
              </div>

              <app-signature-pad #signaturePad (signedChange)="hasSignatureStrokes.set($event)" />

              @if (hasUnsavedChanges()) {
                <p class="item-card__meta">Guarda los cambios del parte antes de firmar.</p>
              }

              <div class="btn-row">
                <button
                  type="button"
                  class="btn btn-primary"
                  aria-describedby="signing-help"
                  [disabled]="signatureUnavailable() || !signedByName.value.trim()"
                  (click)="signWorkOrder()"
                >
                  {{ signing() ? 'Firmando…' : 'Firmar y cerrar parte' }}
                </button>
              </div>
            </article>
          } @else {
            <article class="panel page-stack">
              <h2 style="margin: 0; font-size: 1.05rem;">Firma registrada y PDF</h2>
              <p class="item-card__meta">
                Firmante: <strong>{{ wo.signed_by_name }}</strong>
                @if (wo.signed_at) {
                  · {{ formatSignedAt(wo.signed_at) }}
                }
              </p>

              @if (wo.signature_url) {
                <img class="sig-saved-img" [src]="wo.signature_url" alt="Firma del cliente" />
              }

              <div class="btn-row">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  [disabled]="busyAction()"
                  (click)="openOrGeneratePdf()"
                >
                  {{ wo.has_pdf ? 'Abrir PDF' : 'Generar PDF firmado' }}
                </button>

                @if (wo.has_pdf) {
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    [disabled]="busyAction()"
                    (click)="sharePdf()"
                  >
                    Compartir PDF
                  </button>
                  @if (wo.email_revision; as revision) {
                    <app-pdf-email-action
                      resource="work-orders"
                      [documentId]="wo.id"
                      [documentNumber]="wo.number"
                      [revision]="revision"
                      [clientEmail]="wo.email_review?.suggested_recipient ?? null"
                      [documentedClient]="wo.email_review?.documented_client ?? null"
                      [requiresManualReview]="wo.email_review?.documented_client === null"
                      [disabled]="busyAction()"
                    />
                  }
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    [disabled]="busyAction()"
                    (click)="shareViaWhatsApp()"
                  >
                    WhatsApp
                  </button>
                }
              </div>
              @if (wo.has_pdf) {
                <app-pdf-delivery-help />
              }
            </article>
          }

          @if (!isSigned()) {
            <div class="btn-row">
              @if (confirmDelete()) {
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  [disabled]="operationInProgress() || reviewRequired()"
                  (click)="deleteWorkOrder()"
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
                  Eliminar parte
                </button>
              }
            </div>
          }
        }
      }
    </section>
  `,
})
export class WorkOrderDetailPage implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly workOrdersService = inject(WorkOrdersService);
  private readonly clientsService = inject(ClientsService);
  private readonly profileService = inject(ProfileService);
  private readonly pdfShare = inject(PdfShareService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly routeChanged = new Subject<void>();
  private routeRevision = 0;
  protected readonly nativeMedia = inject(NativeMediaService);

  private readonly signaturePad = viewChild<SignaturePadComponent>('signaturePad');

  protected readonly loading = signal(true);
  protected readonly isDetailRoute = signal(false);
  protected readonly saving = signal(false);
  protected readonly uploadingPhoto = signal(false);
  protected readonly signing = signal(false);
  protected readonly reviewRequired = signal(false);
  protected readonly busyAction = signal(false);
  protected readonly confirmDelete = signal(false);
  protected readonly hasSignatureStrokes = signal(false);

  protected readonly clients = signal<Client[]>([]);
  protected readonly clientsLoaded = signal(false);
  protected readonly currentOrder = signal<WorkOrder | null>(null);
  protected readonly defaultTaxRate = signal<TaxRate>(21);
  protected readonly lineItems = signal<EditableLineItem[]>([]);
  protected readonly feedback = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string[]>>({});

  protected readonly isSigned = computed(() => this.currentOrder()?.status === 'signed');

  protected readonly form = this.fb.group({
    client_id: [0, [Validators.min(1)]],
    work_date: [businessTodayIso(), [Validators.required]],
    irpf_rate: this.fb.control<number | null>(0, [
      Validators.min(0),
      Validators.max(30),
      Validators.pattern(/^\d+$/),
    ]),
    summary: [''],
  });
  protected readonly hasUnsavedChanges = toSignal(
    this.form.events.pipe(
      filter((event) => event instanceof PristineChangeEvent),
      map((event) => !event.pristine),
    ),
    { initialValue: false },
  );
  protected readonly operationInProgress = computed(
    () => this.saving() || this.uploadingPhoto() || this.signing() || this.busyAction(),
  );
  protected readonly signatureUnavailable = computed(
    () =>
      this.operationInProgress() ||
      this.reviewRequired() ||
      this.hasUnsavedChanges() ||
      !this.currentOrder()?.signing_revision ||
      !this.hasSignatureStrokes(),
  );

  protected readonly photoForm = this.fb.group({
    phase: ['before' as PhotoPhase],
    caption: [''],
  });

  protected readonly signedByName = this.fb.control('', [Validators.required]);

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
          this.clients.set(mergeClientOption(clients, this.currentOrder()?.client));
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
    const created = !this.isDetailRoute() ? this.currentOrder() : null;
    this.isDetailRoute.set(detail);
    if (created && idParam === String(created.id)) {
      return;
    }

    this.routeRevision++;
    this.routeChanged.next();
    this.currentOrder.set(null);
    this.loading.set(true);
    this.saving.set(false);
    this.uploadingPhoto.set(false);
    this.signing.set(false);
    this.reviewRequired.set(false);
    this.busyAction.set(false);
    this.confirmDelete.set(false);
    this.feedback.set(null);
    this.errorMessage.set(null);
    this.fieldErrors.set({});
    this.defaultTaxRate.set(21);
    this.lineItems.set([]);
    this.clearDraftSignature();
    this.signedByName.reset();
    this.photoForm.reset();
    this.form.enable({ emitEvent: false });
    this.form.reset({ work_date: businessTodayIso() });

    if (detail) {
      const id = Number(idParam);
      if (!/^\d+$/.test(idParam) || !Number.isSafeInteger(id) || id < 1) {
        this.errorMessage.set('Identificador de parte de trabajo no válido.');
        this.loading.set(false);
        return;
      }
      this.loadOrder(id);
      return;
    }

    this.profileService
      .getProfile()
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (profile) => {
          this.defaultTaxRate.set(profile.default_tax_rate);
          this.form.patchValue({ irpf_rate: profile.default_irpf_rate });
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

  protected onLineItemsChange(items: EditableLineItem[]): void {
    if (this.isSigned() || this.operationInProgress() || this.reviewRequired()) {
      return;
    }
    this.lineItems.set(items);
    this.form.markAsDirty();
  }

  protected formatSignedAt(iso: string): string {
    return formatDateTimeEs(iso);
  }

  protected phaseLabel(phase: PhotoPhase): string {
    return PHASE_LABELS[phase];
  }

  protected save(): void {
    if (
      this.loading() ||
      this.isSigned() ||
      this.operationInProgress() ||
      this.reviewRequired() ||
      (this.isDetailRoute() && !this.currentOrder())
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
    if (parsedLines.error) {
      this.errorMessage.set(parsedLines.error);
      return;
    }

    const payload = {
      client_id: Number(raw.client_id),
      work_date: raw.work_date,
      summary: raw.summary.trim() || null,
      irpf_rate: raw.irpf_rate ?? 0,
      items: parsedLines.items,
    };

    this.saving.set(true);
    this.form.disable({ emitEvent: false });
    this.feedback.set(null);
    this.errorMessage.set(null);
    this.fieldErrors.set({});

    const existing = this.currentOrder();
    const request$ = existing
      ? this.workOrdersService.update(existing.id, payload)
      : this.workOrdersService.create(payload);

    request$.pipe(takeUntil(this.routeChanged)).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.applyOrder(saved);
        this.feedback.set(
          existing ? 'Parte actualizado.' : 'Parte creado. Ya puedes añadir fotos y firma.',
        );
        if (!existing) {
          void this.router.navigate(['/work-orders', saved.id], { replaceUrl: true });
        }
      },
      error: (err) => {
        const parsed = extractApiError(err, 'No se pudo guardar el parte.');
        this.errorMessage.set(parsed.message);
        this.fieldErrors.set(parsed.fieldErrors);
        this.form.enable({ emitEvent: false });
        this.saving.set(false);
      },
    });
  }

  protected async captureNativePhoto(): Promise<void> {
    if (
      !this.currentOrder() ||
      this.isSigned() ||
      this.operationInProgress() ||
      this.reviewRequired()
    ) {
      return;
    }

    const routeRevision = this.routeRevision;
    this.uploadingPhoto.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    try {
      const file = await this.nativeMedia.capturePhoto();
      if (routeRevision !== this.routeRevision) return;
      if (!file) {
        this.uploadingPhoto.set(false);
        return;
      }
      this.uploadPreparedPhoto(file);
    } catch (err) {
      if (routeRevision !== this.routeRevision) return;
      this.errorMessage.set(err instanceof Error ? err.message : 'No se pudo capturar la foto.');
      this.uploadingPhoto.set(false);
    }
  }

  protected async onPhotoSelected(event: Event): Promise<void> {
    const order = this.currentOrder();
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!order || !file || this.isSigned() || this.operationInProgress() || this.reviewRequired()) {
      return;
    }

    const routeRevision = this.routeRevision;
    this.uploadingPhoto.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    try {
      const prepared = await prepareImageFile(file, {
        maxDimension: 1600,
        quality: 0.82,
        maxTargetBytes: 1_500_000,
      });
      if (routeRevision === this.routeRevision) this.uploadPreparedPhoto(prepared);
    } catch (err) {
      if (routeRevision !== this.routeRevision) return;
      this.errorMessage.set(err instanceof Error ? err.message : 'Imagen no válida.');
      this.uploadingPhoto.set(false);
    }
  }

  private uploadPreparedPhoto(file: File): void {
    const order = this.currentOrder();
    if (!order) {
      this.uploadingPhoto.set(false);
      return;
    }

    const { phase, caption } = this.photoForm.getRawValue();
    this.workOrdersService
      .uploadPhoto(order.id, file, phase, caption)
      .pipe(
        switchMap(() => {
          this.photoForm.patchValue({ caption: '' });
          return this.reviewAfterPhotoChange(order.id);
        }),
        takeUntil(this.routeChanged),
        finalize(() => this.uploadingPhoto.set(false)),
      )
      .subscribe({
        next: (updated) => {
          this.applyOrder(updated, true);
          this.feedback.set('Foto subida correctamente.');
        },
        error: (err) => {
          this.errorMessage.set(
            this.reviewRequired()
              ? 'La foto se guardó. Revisa el parte actualizado antes de firmar.'
              : extractApiError(err, 'No se pudo subir la foto.').message,
          );
        },
      });
  }

  protected deletePhoto(photoId: number): void {
    const order = this.currentOrder();
    if (!order || this.isSigned() || this.operationInProgress() || this.reviewRequired()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);

    this.workOrdersService
      .deletePhoto(order.id, photoId)
      .pipe(
        switchMap(() => this.reviewAfterPhotoChange(order.id)),
        takeUntil(this.routeChanged),
        finalize(() => this.busyAction.set(false)),
      )
      .subscribe({
        next: (updated) => {
          this.applyOrder(updated, true);
          this.feedback.set('Foto eliminada.');
        },
        error: (err) => {
          this.errorMessage.set(
            this.reviewRequired()
              ? 'La foto se eliminó. Revisa el parte actualizado antes de firmar.'
              : extractApiError(err, 'No se pudo borrar la foto.').message,
          );
        },
      });
  }

  private reviewAfterPhotoChange(orderId: number): Observable<WorkOrder> {
    this.reviewRequired.set(true);
    this.form.disable({ emitEvent: false });
    this.clearDraftSignature();
    return this.workOrdersService.get(orderId);
  }

  protected reviewLatestOrder(): void {
    const order = this.currentOrder();
    if (!order || this.loading() || this.operationInProgress()) {
      return;
    }
    this.errorMessage.set(null);
    this.feedback.set(null);
    this.loadOrder(order.id, true);
  }

  protected async signWorkOrder(): Promise<void> {
    const order = this.currentOrder();
    const pad = this.signaturePad();
    const signer = this.signedByName.value.trim();
    if (
      !order?.signing_revision ||
      !pad ||
      !signer ||
      this.isSigned() ||
      this.signatureUnavailable()
    ) {
      return;
    }

    const routeRevision = this.routeRevision;
    this.signing.set(true);
    this.form.disable({ emitEvent: false });
    this.errorMessage.set(null);
    this.feedback.set(null);

    try {
      const blob = await pad.exportPngBlob();
      if (routeRevision !== this.routeRevision) return;
      if (!blob) {
        this.errorMessage.set('Dibuja la firma del cliente antes de guardar.');
        return;
      }
      const signedOrder = await firstValueFrom(
        this.workOrdersService
          .sign(order.id, signer, blob, order.signing_revision)
          .pipe(takeUntil(this.routeChanged)),
      );
      if (routeRevision !== this.routeRevision) return;
      this.applyOrder(signedOrder);
      this.feedback.set('Parte firmado y bloqueado correctamente.');
    } catch (err) {
      if (routeRevision !== this.routeRevision) return;
      const error = extractApiError(err, 'No se pudo registrar la firma.');
      this.errorMessage.set(error.message);
      if (error.status === 409) {
        this.reviewRequired.set(true);
        this.clearDraftSignature();
      }
    } finally {
      if (routeRevision === this.routeRevision) {
        this.signing.set(false);
        if (!this.isSigned() && !this.reviewRequired()) {
          this.form.enable({ emitEvent: false });
        }
      }
    }
  }

  protected openOrGeneratePdf(): void {
    const order = this.currentOrder();
    if (!order || order.status !== 'signed' || this.busyAction()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    const req$ = order.has_pdf
      ? this.workOrdersService.getPdf(order.id)
      : this.workOrdersService.generatePdf(order.id);

    req$.pipe(takeUntil(this.routeChanged)).subscribe({
      next: (res) => {
        this.currentOrder.set({
          ...order,
          has_pdf: true,
          email_revision: res.email_revision,
          email_review: res.email_review,
        });
        this.pdfShare.openPdf(res.url);
        this.feedback.set('PDF del parte listo.');
        this.busyAction.set(false);
      },
      error: (err) => {
        this.errorMessage.set(extractApiError(err, 'No se pudo obtener el PDF.').message);
        this.busyAction.set(false);
      },
    });
  }

  protected sharePdf(): void {
    const order = this.currentOrder();
    if (!order?.has_pdf || this.busyAction()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    const routeRevision = this.routeRevision;
    this.workOrdersService
      .getPdf(order.id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: async (res) => {
          try {
            const outcome = await this.pdfShare.sharePdf(
              res.url,
              `${order.number}.pdf`,
              `Parte de trabajo ${order.number}`,
              `Parte ${order.number} (${formatCentsToEuro(order.total_cents)})`,
            );
            if (routeRevision === this.routeRevision && outcome === 'opened') {
              this.feedback.set('PDF abierto para descarga.');
            }
          } catch (err) {
            if (routeRevision === this.routeRevision) {
              this.errorMessage.set(extractApiError(err, 'No se pudo compartir el PDF.').message);
            }
          } finally {
            if (routeRevision === this.routeRevision) this.busyAction.set(false);
          }
        },
        error: (err) => {
          this.errorMessage.set(extractApiError(err, 'No se pudo compartir el PDF.').message);
          this.busyAction.set(false);
        },
      });
  }

  protected shareViaWhatsApp(): void {
    const order = this.currentOrder();
    if (!order?.has_pdf || this.busyAction()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    this.workOrdersService
      .getPdf(order.id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (res) => {
          this.pdfShare.openWhatsAppLink(
            `Te envío el parte de trabajo ${order.number} firmado:`,
            res.url,
          );
          this.feedback.set('Enlace temporal de 10 min abierto en WhatsApp.');
          this.busyAction.set(false);
        },
        error: (err) => {
          this.errorMessage.set(
            extractApiError(err, 'No se pudo obtener el enlace del PDF.').message,
          );
          this.busyAction.set(false);
        },
      });
  }

  protected deleteWorkOrder(): void {
    const order = this.currentOrder();
    if (!order || this.operationInProgress() || this.reviewRequired()) {
      return;
    }

    this.busyAction.set(true);
    this.errorMessage.set(null);
    this.feedback.set(null);

    this.workOrdersService
      .remove(order.id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: () => {
          this.busyAction.set(false);
          void this.router.navigate(['/work-orders']);
        },
        error: (err) => {
          this.errorMessage.set(extractApiError(err, 'No se pudo eliminar el parte.').message);
          this.busyAction.set(false);
        },
      });
  }

  private loadOrder(id: number, reviewing = false): void {
    this.loading.set(true);
    this.workOrdersService
      .get(id)
      .pipe(takeUntil(this.routeChanged))
      .subscribe({
        next: (order) => {
          this.applyOrder(order);
          if (reviewing && order.status === 'open') {
            this.feedback.set('Parte actualizado. Revísalo antes de dibujar una nueva firma.');
          }
          this.loading.set(false);
        },
        error: (err) => {
          const error = extractApiError(err, 'No se pudo cargar el parte de trabajo.');
          if (error.status === 404) {
            this.currentOrder.set(null);
          }
          this.errorMessage.set(
            error.status === 404 ? 'Parte de trabajo no encontrado.' : error.message,
          );
          this.loading.set(false);
        },
      });
  }

  private clearDraftSignature(): void {
    this.signaturePad()?.clear();
    this.hasSignatureStrokes.set(false);
  }

  private applyOrder(order: WorkOrder, preserveEdits = false): void {
    if (this.currentOrder()?.signing_revision !== order.signing_revision) {
      this.clearDraftSignature();
    }
    this.currentOrder.set(order);
    this.reviewRequired.set(false);
    this.clients.update((list) => mergeClientOption(list, order.client));
    if (preserveEdits && this.hasUnsavedChanges() && order.status === 'open') {
      this.form.enable({ emitEvent: false });
      return;
    }
    this.form.patchValue({
      client_id: order.client_id,
      work_date: order.work_date,
      irpf_rate: order.irpf_rate,
      summary: order.summary ?? '',
    });
    this.form.markAsPristine();

    if (order.status === 'signed') {
      this.form.disable();
    } else {
      this.form.enable();
    }

    this.lineItems.set(fromApiLineItems(order.items));
  }
}

function mergeClientOption(list: Client[], client: Client | undefined): Client[] {
  if (!client) {
    return list;
  }
  if (list.some((item) => item.id === client.id)) {
    return list.map((item) => (item.id === client.id ? client : item));
  }
  return [client, ...list];
}
