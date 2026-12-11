import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { API_BASE_URL } from '../../../core/config/api.config';
import { PdfEmailAction } from './pdf-email-action';

describe('PdfEmailAction', () => {
  it('conserva la solicitud al limitar el envío y distingue el fallo previo de la entrega incierta', async () => {
    TestBed.configureTestingModule({
      imports: [PdfEmailAction],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api/v1' },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PdfEmailAction);
    fixture.componentRef.setInput('resource', 'quotes');
    fixture.componentRef.setInput('documentId', 42);
    fixture.componentRef.setInput('documentNumber', 'PRE-2026-0042');
    fixture.componentRef.setInput('revision', 'a'.repeat(64));
    fixture.componentRef.setInput('clientEmail', 'cliente@example.test');
    await fixture.whenStable();

    const element: HTMLElement = fixture.nativeElement;
    const dialog = element.querySelector('dialog')!;
    const showModal = vi.fn();
    Object.defineProperty(dialog, 'showModal', { value: showModal });
    element.querySelector('button')!.click();
    await fixture.whenStable();

    const url = '/api/v1/quotes/42/pdf/email';
    expect(showModal).toHaveBeenCalledOnce();
    expect(dialog.querySelector('input')!.value).toBe('cliente@example.test');
    http.expectNone(url);

    const submit = () =>
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    submit();
    submit();
    const first = http.expectOne({ method: 'POST', url });
    expect(first.request.body).toMatchObject({
      recipient: 'cliente@example.test',
      revision: 'a'.repeat(64),
    });
    first.flush(null, { status: 429, statusText: 'Too Many Requests' });

    await fixture.whenStable();
    expect(dialog.textContent).not.toContain('Preparar otra copia');
    submit();
    const limitedRetry = http.expectOne({ method: 'POST', url });
    expect(limitedRetry.request.body.request_id).toBe(first.request.body.request_id);
    limitedRetry.flush(
      { code: 'DOCUMENT_EMAIL_NOT_ATTEMPTED', message: 'El PDF no está disponible.' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    await fixture.whenStable();
    expect(dialog.textContent).not.toContain('Preparar otra copia');

    submit();
    const uncertain = http.expectOne({ method: 'POST', url });
    expect(uncertain.request.body.request_id).not.toBe(limitedRetry.request.body.request_id);
    uncertain.flush(
      { code: 'DOCUMENT_EMAIL_UNCERTAIN', message: 'El servidor no pudo confirmar el envío.' },
      { status: 503, statusText: 'Service Unavailable' },
    );

    element.querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(dialog.textContent).toContain('La entrega del envío anterior está por confirmar');
    submit();
    const retry = http.expectOne({ method: 'POST', url });
    expect(retry.request.body.request_id).toBe(uncertain.request.body.request_id);
    retry.flush(
      { code: 'DOCUMENT_EMAIL_UNCERTAIN', message: 'Comprueba si el destinatario lo recibió.' },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();

    const prepareAnother = Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Preparar otra copia',
    )!;
    prepareAnother.click();
    await fixture.whenStable();
    expect(dialog.querySelector('.alert--warn')?.textContent).toContain('Confirma que quieres');
    submit();
    const copy = http.expectOne({ method: 'POST', url });
    expect(copy.request.body.request_id).not.toBe(retry.request.body.request_id);
    expect(copy.request.body.send_another).toBe(true);
    copy.flush(null, { status: 429, statusText: 'Too Many Requests' });

    Object.defineProperty(dialog, 'close', { value: vi.fn() });
    const cancel = Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Cancelar',
    )!;
    cancel.click();
    element.querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    expect(dialog.querySelector('.alert--warn')?.textContent).toContain(
      'la copia que ya confirmaste',
    );
    submit();
    const copyRetry = http.expectOne({ method: 'POST', url });
    expect(copyRetry.request.body.request_id).toBe(copy.request.body.request_id);
    expect(copyRetry.request.body.send_another).toBe(true);
    copyRetry.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(dialog.querySelector('[role="status"]')?.textContent).toContain(
      'PDF enviado a cliente@example.test.',
    );
    http.verify();
  });
});
