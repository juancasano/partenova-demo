import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { debounceTime, distinctUntilChanged, map, type Subscription } from 'rxjs';
import type { Client, PaginationMeta } from '../../core/models';
import { ClientsService } from '../../core/services/clients.service';
import { extractApiError } from '../../core/utils/api-error.util';

@Component({
  selector: 'app-clients-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <h1 class="page-title">Clientes</h1>
          <p class="page-subtitle">Busca por nombre, NIF o teléfono.</p>
        </div>
        @if (!emptyAccount() && !formOpen()) {
          <button type="button" class="btn btn-primary" (click)="openNewForm()">
            + Nuevo cliente
          </button>
        }
      </header>

      @if (feedback(); as msg) {
        <div class="alert alert--ok" role="status">{{ msg }}</div>
      }
      @if (errorMessage(); as error) {
        <div class="alert alert--error" role="alert">{{ error }}</div>
      }

      @if (formOpen()) {
        <article class="panel">
          <div class="page-header" style="margin-bottom: 0.75rem;">
            <h2 style="margin: 0; font-size: 1.05rem;">
              {{ editingId() ? 'Editar cliente' : 'Nuevo cliente' }}
            </h2>
            <button type="button" class="btn btn-ghost btn-sm" (click)="closeForm()">Cerrar</button>
          </div>

          <form class="page-stack" [formGroup]="form" (ngSubmit)="saveClient()">
            <div class="form-grid">
              <div class="field">
                <label for="client-name">Nombre o empresa *</label>
                <input #clientName id="client-name" type="text" formControlName="name" />
                @if (fieldError('name'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="client-tax">NIF / CIF</label>
                <input id="client-tax" type="text" formControlName="tax_id" />
                @if (fieldError('tax_id'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="client-phone">Teléfono</label>
                <input id="client-phone" type="tel" formControlName="phone" />
                @if (fieldError('phone'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="client-email">Correo</label>
                <input id="client-email" type="email" formControlName="email" />
                @if (fieldError('email'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field field--full">
                <label for="client-address">Dirección</label>
                <input id="client-address" type="text" formControlName="address" />
                @if (fieldError('address'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field field--full">
                <label for="client-notes">Notas internas</label>
                <textarea id="client-notes" formControlName="notes"></textarea>
                @if (fieldError('notes'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>
            </div>

            <div class="btn-row">
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Guardando…' : 'Guardar cliente' }}
              </button>
              <button type="button" class="btn btn-ghost" (click)="closeForm()">Cancelar</button>
            </div>
          </form>
        </article>
      }

      <div class="field">
        <label for="clients-search" class="sr-only" style="position:absolute;left:-9999px;">
          Buscar cliente
        </label>
        <input
          #searchInput
          id="clients-search"
          type="search"
          [formControl]="searchControl"
          placeholder="Buscar cliente por nombre, NIF o teléfono…"
        />
      </div>

      @if (loading()) {
        <article class="panel">Cargando clientes…</article>
      } @else if (listError(); as error) {
        <article class="panel empty-state">
          <p role="alert">{{ error }}</p>
          <button type="button" class="btn btn-ghost" (click)="loadClients()">Reintentar</button>
        </article>
      } @else if (clients().length === 0) {
        <article class="panel empty-state">
          @if (emptyAccount()) {
            <p>Aún no tienes clientes. Crea uno para asignarle presupuestos y partes.</p>
            @if (!formOpen()) {
              <button type="button" class="btn btn-primary" (click)="openNewForm()">
                + Nuevo cliente
              </button>
            }
          } @else {
            <p>No hay clientes que coincidan con la búsqueda.</p>
            <button
              type="button"
              class="btn btn-ghost"
              (click)="searchControl.setValue(''); searchInput.focus()"
            >
              Limpiar búsqueda
            </button>
          }
        </article>
      } @else {
        <div class="list-stack">
          @for (client of clients(); track client.id) {
            <article class="item-card">
              <div class="item-card__head">
                <h2 class="item-card__title">{{ client.name }}</h2>
                @if (client.tax_id) {
                  <span class="badge">{{ client.tax_id }}</span>
                }
              </div>

              <p class="item-card__meta">
                {{ client.phone || 'Sin teléfono' }} · {{ client.email || 'Sin correo' }}
              </p>
              @if (client.address) {
                <p class="item-card__meta">{{ client.address }}</p>
              }

              <div class="btn-row">
                <button type="button" class="btn btn-ghost btn-sm" (click)="editClient(client)">
                  Editar
                </button>

                @if (confirmDeleteId() === client.id) {
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    [disabled]="deletingId() === client.id"
                    (click)="deleteClient(client)"
                  >
                    {{ deletingId() === client.id ? 'Borrando…' : 'Confirmar borrado' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    (click)="confirmDeleteId.set(null)"
                  >
                    Cancelar
                  </button>
                } @else {
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    (click)="confirmDeleteId.set(client.id)"
                  >
                    Eliminar
                  </button>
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
                (click)="loadClients(pageMeta.current_page - 1)"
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
                (click)="loadClients(pageMeta.current_page + 1)"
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
export class ClientsPage implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly clientsService = inject(ClientsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly clientName = viewChild<ElementRef<HTMLInputElement>>('clientName');
  private readonly loadedSearch = signal('');
  private listRequest?: Subscription;

  protected readonly searchControl = new FormControl('', { nonNullable: true });
  protected readonly clients = signal<Client[]>([]);
  protected readonly meta = signal<PaginationMeta | null>(null);
  protected readonly loading = signal(true);
  protected readonly listError = signal<string | null>(null);
  protected readonly emptyAccount = computed(
    () => this.loadedSearch() === '' && this.meta()?.total === 0,
  );
  protected readonly saving = signal(false);
  protected readonly formOpen = signal(false);
  protected readonly editingId = signal<number | null>(null);
  protected readonly confirmDeleteId = signal<number | null>(null);
  protected readonly deletingId = signal<number | null>(null);
  protected readonly feedback = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string[]>>({});

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(255)]],
    tax_id: [''],
    phone: [''],
    email: ['', [Validators.email]],
    address: [''],
    notes: [''],
  });

  ngOnInit(): void {
    this.searchControl.valueChanges
      .pipe(
        map((search) => search.trim()),
        debounceTime(300),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.loadClients(1));

    this.loadClients(1);
  }

  protected loadClients(page = 1): void {
    const search = this.searchControl.value.trim();
    this.listRequest?.unsubscribe();
    this.loading.set(true);
    this.listError.set(null);
    this.listRequest = this.clientsService
      .list({ search, page })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.clients.set(res.data);
          this.meta.set(res.meta);
          this.loadedSearch.set(search);
          this.loading.set(false);
        },
        error: (err) => {
          this.listError.set(extractApiError(err, 'No se pudieron cargar los clientes.').message);
          this.loading.set(false);
        },
      });
  }

  protected openNewForm(): void {
    this.editingId.set(null);
    this.form.reset();
    this.fieldErrors.set({});
    this.errorMessage.set(null);
    this.formOpen.set(true);
    this.focusClientForm();
  }

  protected editClient(client: Client): void {
    this.editingId.set(client.id);
    this.form.patchValue({
      name: client.name,
      tax_id: client.tax_id ?? '',
      phone: client.phone ?? '',
      email: client.email ?? '',
      address: client.address ?? '',
      notes: client.notes ?? '',
    });
    this.fieldErrors.set({});
    this.errorMessage.set(null);
    this.formOpen.set(true);
    this.focusClientForm();
  }

  private focusClientForm(): void {
    afterNextRender(
      () => {
        const input = this.clientName()?.nativeElement;
        input?.focus({ preventScroll: true });
        input?.scrollIntoView?.({ block: 'center' });
      },
      { injector: this.injector },
    );
  }

  protected closeForm(): void {
    this.formOpen.set(false);
    this.editingId.set(null);
  }

  protected fieldError(field: string): string | null {
    return this.fieldErrors()[field]?.[0] ?? null;
  }

  protected saveClient(): void {
    if (this.saving()) return;
    const { name, email } = this.form.controls;
    this.form.patchValue(
      { name: name.value.trim(), email: email.value.trim() },
      { emitEvent: false },
    );
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage.set('Revisa el nombre y el formato del correo.');
      return;
    }

    const raw = this.form.getRawValue();
    const payload = {
      name: raw.name,
      tax_id: nullable(raw.tax_id),
      phone: nullable(raw.phone),
      email: nullable(raw.email),
      address: nullable(raw.address),
      notes: nullable(raw.notes),
    };

    this.saving.set(true);
    this.feedback.set(null);
    this.errorMessage.set(null);
    this.fieldErrors.set({});

    const id = this.editingId();
    const request$ = id
      ? this.clientsService.update(id, payload)
      : this.clientsService.create(payload);

    request$.subscribe({
      next: () => {
        this.saving.set(false);
        this.closeForm();
        this.feedback.set(id ? 'Cliente actualizado.' : 'Cliente creado.');
        this.loadClients(id ? (this.meta()?.current_page ?? 1) : 1);
      },
      error: (err) => {
        const parsed = extractApiError(err, 'No se pudo guardar el cliente.');
        this.errorMessage.set(parsed.message);
        this.fieldErrors.set(parsed.fieldErrors);
        this.saving.set(false);
      },
    });
  }

  protected deleteClient(client: Client): void {
    if (this.deletingId() !== null) return;
    this.deletingId.set(client.id);
    this.feedback.set(null);
    this.errorMessage.set(null);

    this.clientsService.remove(client.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.confirmDeleteId.set(null);
        this.feedback.set(`Cliente «${client.name}» eliminado.`);
        const currentPage = this.meta()?.current_page ?? 1;
        this.loadClients(this.clients().length === 1 ? Math.max(1, currentPage - 1) : currentPage);
      },
      error: (err) => {
        this.errorMessage.set(extractApiError(err, 'No se pudo eliminar el cliente.').message);
        this.deletingId.set(null);
        this.confirmDeleteId.set(null);
      },
    });
  }
}

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}
