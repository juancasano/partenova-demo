import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../../../core/config/api.config';
import type { PdfEmailReview } from '../../../core/models/quote.model';
import { PendingPdfEmails } from '../../../core/services/pending-pdf-emails.service';
import { extractApiError, type ParsedApiError } from '../../../core/utils/api-error.util';

@Component({
  selector: 'app-pdf-email-action',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    dialog {
      width: min(28rem, calc(100% - 2rem));
    }

    dialog::backdrop {
      background: rgb(19 28 42 / 50%);
    }
  `,
  template: `
    <button
      type="button"
      class="btn btn-ghost btn-sm"
      [disabled]="disabled()"
      (click)="open(dialog)"
    >
      Enviar por correo
    </button>

    <dialog #dialog class="panel" aria-label="Enviar PDF por correo" (cancel)="guardCancel($event)">
      <div class="page-stack">
        <div>
          <h2 class="page-title">Enviar PDF por correo</h2>
          <p class="page-subtitle">Se adjuntará {{ documentNumber() }}.pdf.</p>
          @if (documentedClient(); as client) {
            <p>
              Cliente en el PDF <strong>{{ client.name }}</strong>
              @if (client.tax_id) {
                <span>({{ client.tax_id }})</span>
              }
            </p>
            @if (client.email) {
              <p>Correo que figura en el PDF {{ client.email }}</p>
            }
          }
        </div>

        @if (sentTo(); as email) {
          <p class="alert alert--ok" role="status">PDF enviado a {{ email }}.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" (click)="dialog.close()">Cerrar</button>
          </div>
        } @else {
          <form class="page-stack" novalidate (submit)="send($event)">
            <label class="field">
              <span>Correo del destinatario</span>
              <input
                type="email"
                [formControl]="recipient"
                (input)="recipientChanged()"
                [readOnly]="sending()"
                maxlength="255"
                autofocus
              />
              @if (recipient.touched && recipient.invalid) {
                <span class="field-error">Introduce un correo válido.</span>
              }
            </label>

            @if (requiresManualReview()) {
              <label>
                <input type="checkbox" [formControl]="legacyReviewed" />
                He abierto el PDF histórico y he comprobado a quién corresponde.
              </label>
            }
            @if (duplicateAvailable() && !sendAnother()) {
              <button
                type="button"
                class="btn btn-ghost"
                [disabled]="sending()"
                (click)="prepareAnother()"
              >
                Preparar otra copia
              </button>
            }
            @if (sendAnother() || confirmedCopyPending()) {
              <p class="alert alert--warn">
                El envío anterior puede haber llegado.
                {{
                  sendAnother()
                    ? 'Confirma que quieres enviar otra copia.'
                    : 'Puedes reintentar la copia que ya confirmaste.'
                }}
              </p>
            }
            @if (errorMessage(); as error) {
              <div class="alert alert--error" role="alert">{{ error }}</div>
            }

            <div class="btn-row">
              <button type="submit" class="btn btn-primary" [disabled]="sending() || disabled()">
                {{
                  sending() ? 'Enviando…' : sendAnother() ? 'Confirmar otra copia' : 'Enviar PDF'
                }}
              </button>
              <button
                type="button"
                class="btn btn-ghost"
                [disabled]="sending()"
                (click)="dialog.close()"
              >
                Cancelar
              </button>
            </div>
          </form>
        }
      </div>
    </dialog>
  `,
})
export class PdfEmailAction {
  readonly resource = input.required<'quotes' | 'work-orders'>();
  readonly documentId = input.required<number>();
  readonly documentNumber = input.required<string>();
  readonly revision = input.required<string>();
  readonly clientEmail = input<string | null>(null);
  readonly documentedClient = input<PdfEmailReview['documented_client']>(null);
  readonly requiresManualReview = input(false);
  readonly disabled = input(false);
  readonly pdfError = output<ParsedApiError>();

  private readonly http = inject(HttpClient);
  private readonly apiBase = inject(API_BASE_URL);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pending = inject(PendingPdfEmails).requests;

  protected readonly recipient = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.email, Validators.maxLength(255)],
  });
  protected readonly legacyReviewed = new FormControl(false, { nonNullable: true });
  protected readonly duplicateAvailable = signal(false);
  protected readonly sendAnother = signal(false);
  protected readonly confirmedCopyPending = signal(false);
  protected readonly sending = signal(false);
  protected readonly sentTo = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected open(dialog: HTMLDialogElement): void {
    const last = [...this.pending.entries()]
      .reverse()
      .find(([key]) => key.startsWith(this.attemptKey('')))?.[1];
    this.recipient.reset(last?.recipient ?? this.clientEmail() ?? '');
    this.legacyReviewed.reset(false);
    this.sentTo.set(null);
    this.recipientChanged();
    dialog.showModal();
  }

  protected recipientChanged(): void {
    const pending = this.pending.get(this.attemptKey(this.recipient.value));
    const uncertain = pending?.uncertain ?? false;
    this.duplicateAvailable.set(uncertain);
    this.confirmedCopyPending.set(pending?.sendAnother ?? false);
    this.sendAnother.set(false);
    this.errorMessage.set(uncertain ? 'La entrega del envío anterior está por confirmar.' : null);
  }

  protected prepareAnother(): void {
    this.sendAnother.set(true);
    this.errorMessage.set(null);
  }

  private attemptKey(recipient: string): string {
    return `${this.resource()}:${this.documentId()}:${this.revision()}:${recipient.trim().toLowerCase()}`;
  }

  protected guardCancel(event: Event): void {
    if (this.sending()) event.preventDefault();
  }

  protected send(event: Event): void {
    event.preventDefault();
    if (this.sending() || this.disabled() || this.sentTo()) return;

    this.recipient.setValue(this.recipient.value.trim());
    this.recipient.markAsTouched();
    if (this.recipient.invalid) return;

    if (this.requiresManualReview() && !this.legacyReviewed.value) {
      this.errorMessage.set('Confirma que has abierto y comprobado el PDF histórico.');
      return;
    }

    const recipient = this.recipient.value;
    const key = this.attemptKey(recipient);
    const another = this.sendAnother();
    const previous = this.pending.get(key);
    const retry = !another ? previous : undefined;
    const attempt = {
      id: retry?.id ?? crypto.randomUUID(),
      recipient,
      sendAnother: retry?.sendAnother ?? another,
      uncertain: true,
    };
    this.pending.set(key, attempt);
    this.sendAnother.set(false);
    const url = buildApiUrl(this.apiBase, `/${this.resource()}/${this.documentId()}/pdf/email`);
    this.sending.set(true);
    this.errorMessage.set(null);

    this.http
      .post<void>(url, {
        recipient,
        revision: this.revision(),
        request_id: attempt.id,
        confirmed_legacy_pdf: this.legacyReviewed.value,
        send_another: attempt.sendAnother,
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.sending.set(false)),
      )
      .subscribe({
        next: () => {
          if (this.pending.get(key) === attempt) this.pending.delete(key);
          this.sentTo.set(recipient);
        },
        error: (err) => {
          const error = extractApiError(err, 'No se pudo enviar el PDF.');
          const limited = error.status === 429;
          const notAttempted = error.code === 'DOCUMENT_EMAIL_NOT_ATTEMPTED';
          const uncertain =
            limited || notAttempted
              ? (retry?.uncertain ?? false)
              : error.status === 0 ||
                error.status === 408 ||
                error.status >= 500 ||
                error.code === 'DOCUMENT_EMAIL_UNCERTAIN' ||
                error.code === 'DOCUMENT_EMAIL_IN_PROGRESS';

          if (this.pending.get(key) === attempt) {
            if (limited || uncertain) attempt.uncertain = uncertain;
            else if (notAttempted && previous?.uncertain) this.pending.set(key, previous);
            else this.pending.delete(key);
          }
          const pending = this.pending.get(key);
          this.duplicateAvailable.set(pending?.uncertain ?? false);
          this.confirmedCopyPending.set(pending?.sendAnother ?? false);
          this.errorMessage.set(error.message);
          if (error.code === 'QUOTE_PDF_STALE' || error.code === 'DOCUMENT_PDF_MISSING') {
            this.pdfError.emit(error);
          }
        },
      });
  }
}
