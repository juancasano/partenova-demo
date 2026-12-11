import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import type { BusinessProfile, TaxRate } from '../../core/models';
import { ProfileService } from '../../core/services/profile.service';
import { extractApiError } from '../../core/utils/api-error.util';
import { prepareImageFile } from '../../core/utils/image-compress.util';

@Component({
  selector: 'app-profile-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .logo-box {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1rem;
    }

    .logo-preview {
      width: 88px;
      height: 88px;
      object-fit: contain;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
      padding: 0.35rem;
    }

    .logo-placeholder {
      width: 88px;
      height: 88px;
      border-radius: var(--radius-md);
      border: 1px dashed var(--border-strong);
      display: grid;
      place-items: center;
      font-size: 0.75rem;
      color: var(--ink-muted);
      text-align: center;
    }
  `,
  template: `
    <section class="page-stack">
      <header class="page-header">
        <div>
          <h1 class="page-title">Perfil fiscal</h1>
          <p class="page-subtitle">
            Estos datos y tu logotipo aparecen en la cabecera de cada PDF.
          </p>
        </div>
      </header>

      @if (feedback(); as msg) {
        <div class="alert alert--ok" role="status">{{ msg }}</div>
      }
      @if (errorMessage(); as error) {
        <div class="alert alert--error" role="alert">{{ error }}</div>
      }

      @if (loadState() === 'error') {
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="loadProfile()">
            Reintentar carga
          </button>
        </div>
      } @else if (loadState() !== 'ready') {
        <article class="panel" role="status">Cargando perfil fiscal…</article>
      } @else {
        <article class="panel">
          <h2 style="margin: 0 0 0.75rem; font-size: 1.05rem;">Logotipo</h2>
          <div class="logo-box">
            @if (logoUrl(); as url) {
              <img class="logo-preview" [src]="url" alt="Logotipo de la empresa" />
            } @else {
              <div class="logo-placeholder">Sin logo</div>
            }

            <div class="btn-row">
              <label class="btn btn-ghost">
                {{ uploadingLogo() ? 'Subiendo…' : 'Subir logotipo' }}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  [disabled]="uploadingLogo()"
                  (change)="onLogoSelected($event)"
                />
              </label>

              @if (logoUrl()) {
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  [disabled]="uploadingLogo()"
                  (click)="removeLogo()"
                >
                  Quitar logo
                </button>
              }
            </div>
          </div>
        </article>

        <article class="panel">
          <form class="page-stack" [formGroup]="form" (ngSubmit)="save()">
            <div class="form-grid">
              <div class="field">
                <label for="prof-business">Nombre o razón social</label>
                <input id="prof-business" type="text" formControlName="business_name" />
                @if (fieldError('business_name'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="prof-tax-id">NIF / CIF</label>
                <input id="prof-tax-id" type="text" formControlName="tax_id" />
                @if (fieldError('tax_id'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="prof-phone">Teléfono</label>
                <input id="prof-phone" type="tel" formControlName="phone" />
                @if (fieldError('phone'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="prof-email">Correo de contacto</label>
                <input id="prof-email" type="email" formControlName="email" />
                @if (fieldError('email'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field field--full">
                <label for="prof-address">Dirección fiscal</label>
                <input id="prof-address" type="text" formControlName="address" />
                @if (fieldError('address'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field">
                <label for="prof-tax">IVA por defecto (%)</label>
                <select id="prof-tax" formControlName="default_tax_rate">
                  <option [ngValue]="21">21 %</option>
                  <option [ngValue]="10">10 %</option>
                  <option [ngValue]="4">4 %</option>
                  <option [ngValue]="0">0 %</option>
                </select>
              </div>

              <div class="field">
                <label for="prof-irpf">IRPF por defecto (%)</label>
                <input
                  id="prof-irpf"
                  type="number"
                  min="0"
                  max="30"
                  step="1"
                  formControlName="default_irpf_rate"
                />
                @if (fieldError('default_irpf_rate'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>

              <div class="field field--full">
                <label for="prof-footer">Pie legal de presupuestos y partes</label>
                <textarea id="prof-footer" formControlName="legal_footer"></textarea>
                @if (fieldError('legal_footer'); as msg) {
                  <p class="field-error">{{ msg }}</p>
                }
              </div>
            </div>

            <div class="btn-row">
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Guardando…' : 'Guardar perfil' }}
              </button>
            </div>
          </form>
        </article>
      }
    </section>
  `,
})
export class ProfilePage implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly profileService = inject(ProfileService);

  protected readonly loadState = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  protected readonly saving = signal(false);
  protected readonly uploadingLogo = signal(false);
  protected readonly logoUrl = signal<string | null>(null);
  protected readonly feedback = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string[]>>({});

  protected readonly form = this.fb.group({
    business_name: [''],
    tax_id: [''],
    address: [''],
    phone: [''],
    email: ['', [Validators.email]],
    default_tax_rate: [21 as TaxRate],
    default_irpf_rate: [
      0,
      [Validators.required, Validators.min(0), Validators.max(30), Validators.pattern(/^\d+$/)],
    ],
    legal_footer: [''],
  });

  ngOnInit(): void {
    this.loadProfile();
  }

  protected loadProfile(): void {
    const state = this.loadState();
    if (state === 'loading' || state === 'ready') {
      return;
    }

    this.loadState.set('loading');
    this.errorMessage.set(null);
    this.profileService.getProfile().subscribe({
      next: (profile) => {
        this.applyProfile(profile);
        this.loadState.set('ready');
      },
      error: (err) => {
        this.errorMessage.set(extractApiError(err, 'No se pudo cargar el perfil.').message);
        this.loadState.set('error');
      },
    });
  }

  protected fieldError(field: string): string | null {
    const control = this.form.get(field);
    if (control?.touched && control.invalid) {
      if (field === 'email') return 'Introduce un correo electrónico válido.';
      if (field === 'default_irpf_rate') return 'Introduce un porcentaje entero entre 0 y 30.';
    }
    return this.fieldErrors()[field]?.[0] ?? null;
  }

  protected save(): void {
    if (this.loadState() !== 'ready' || this.saving()) {
      return;
    }

    this.feedback.set(null);
    this.errorMessage.set(null);
    this.fieldErrors.set({});
    const email = this.form.controls.email;
    email.setValue(email.value.trim(), { emitEvent: false });
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    this.saving.set(true);
    this.form.disable({ emitEvent: false });

    this.profileService
      .updateProfile({
        business_name: nullableTrim(raw.business_name),
        tax_id: nullableTrim(raw.tax_id),
        address: nullableTrim(raw.address),
        phone: nullableTrim(raw.phone),
        email: nullableTrim(raw.email),
        default_tax_rate: Number(raw.default_tax_rate) as TaxRate,
        default_irpf_rate: Number(raw.default_irpf_rate),
        legal_footer: nullableTrim(raw.legal_footer),
      })
      .subscribe({
        next: (profile) => {
          this.applyProfile(profile);
          this.form.enable({ emitEvent: false });
          this.feedback.set('Perfil fiscal guardado.');
          this.saving.set(false);
        },
        error: (err) => {
          const parsed = extractApiError(err, 'No se pudo guardar el perfil.');
          this.errorMessage.set(parsed.message);
          this.fieldErrors.set(parsed.fieldErrors);
          this.form.enable({ emitEvent: false });
          this.saving.set(false);
        },
      });
  }

  private applyProfile(profile: BusinessProfile): void {
    this.form.reset({
      business_name: profile.business_name ?? '',
      tax_id: profile.tax_id ?? '',
      address: profile.address ?? '',
      phone: profile.phone ?? '',
      email: profile.email ?? '',
      default_tax_rate: profile.default_tax_rate,
      default_irpf_rate: profile.default_irpf_rate,
      legal_footer: profile.legal_footer ?? '',
    });
    this.logoUrl.set(profile.logo_url);
  }

  protected async onLogoSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.loadState() !== 'ready' || this.uploadingLogo()) {
      return;
    }

    this.uploadingLogo.set(true);
    this.feedback.set(null);
    this.errorMessage.set(null);

    try {
      const prepared = await prepareImageFile(file, {
        maxDimension: 1000,
        maxTargetBytes: 1_500_000,
        preferPng: true,
      });

      this.profileService.uploadLogo(prepared).subscribe({
        next: (profile) => {
          this.logoUrl.set(profile.logo_url);
          this.feedback.set('Logotipo actualizado.');
          this.uploadingLogo.set(false);
        },
        error: (err) => {
          this.errorMessage.set(extractApiError(err, 'No se pudo subir el logotipo.').message);
          this.uploadingLogo.set(false);
        },
      });
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Imagen no válida.');
      this.uploadingLogo.set(false);
    }
  }

  protected removeLogo(): void {
    if (this.loadState() !== 'ready' || this.uploadingLogo()) {
      return;
    }

    this.uploadingLogo.set(true);
    this.feedback.set(null);
    this.errorMessage.set(null);

    this.profileService.deleteLogo().subscribe({
      next: (profile) => {
        this.logoUrl.set(profile.logo_url);
        this.feedback.set('Logotipo eliminado.');
        this.uploadingLogo.set(false);
      },
      error: (err) => {
        this.errorMessage.set(extractApiError(err, 'No se pudo eliminar el logotipo.').message);
        this.uploadingLogo.set(false);
      },
    });
  }
}

function nullableTrim(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}
