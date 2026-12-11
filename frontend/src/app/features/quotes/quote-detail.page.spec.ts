import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../core/config/api.config';
import type { Quote } from '../../core/models';
import { ClientsService } from '../../core/services/clients.service';
import { QuoteDetailPage } from './quote-detail.page';

describe('QuoteDetailPage', () => {
  const quoteUrl = '/api/v1/quotes/42';
  const savedQuote: Quote = {
    id: 42,
    client_id: 1,
    number: 'PRE-2026-0042',
    status: 'draft',
    issue_date: '2026-11-29',
    valid_until: null,
    subtotal_cents: 1000,
    tax_cents: 210,
    irpf_rate: 0,
    irpf_cents: 0,
    total_cents: 1210,
    notes: null,
    has_pdf: true,
    acceptance_revision: 'a'.repeat(64),
    work_order_id: null,
    items: [
      { description: 'Reparación', quantity: 1, unit_price_cents: 1000, tax_rate: 21, position: 0 },
    ],
  };

  let fixture: ComponentFixture<QuoteDetailPage>;
  let httpTesting: HttpTestingController;
  let page: HTMLElement;
  let routeParams: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    routeParams = new BehaviorSubject(convertToParamMap({ id: 42 }));
    TestBed.configureTestingModule({
      imports: [QuoteDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api/v1' },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: routeParams.value }, paramMap: routeParams },
        },
        {
          provide: ClientsService,
          useValue: {
            listForSelector: () => of([{ id: 1, name: 'Cliente ficticio' }]),
          },
        },
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(QuoteDetailPage);
    page = fixture.nativeElement;
  });

  afterEach(() => httpTesting.verify());

  function loadQuote(quote: Quote): void {
    fixture.detectChanges();
    httpTesting.expectOne({ method: 'GET', url: quoteUrl }).flush({ data: quote });
    fixture.detectChanges();
  }

  function button(label: string): HTMLButtonElement {
    return Array.from(page.querySelectorAll('button')).find(
      (item) => item.textContent?.trim() === label,
    )!;
  }

  it('cancela la carga anterior y reinicia el formulario al cambiar de presupuesto a alta', () => {
    fixture.detectChanges();
    const oldRequest = httpTesting.expectOne(quoteUrl);
    routeParams.next(convertToParamMap({ id: 43 }));
    expect(oldRequest.cancelled).toBe(true);
    httpTesting.expectOne('/api/v1/quotes/43').flush({
      data: { ...savedQuote, id: 43, number: 'PRE-2026-0043', notes: 'Nota del segundo documento' },
    });
    fixture.detectChanges();
    expect(page.textContent).toContain('PRE-2026-0043');

    routeParams.next(convertToParamMap({ id: 'new' }));
    httpTesting.expectOne('/api/v1/profile').flush({
      data: { default_tax_rate: 10, default_irpf_rate: 7 },
    });
    fixture.detectChanges();
    expect(page.textContent).toContain('Nuevo presupuesto');
    expect(
      page.querySelector<HTMLTextAreaElement>('textarea[formControlName="notes"]')?.value,
    ).toBe('');
  });

  it('deja abrir el PDF histórico de un rechazado sin ofrecer regenerarlo', () => {
    loadQuote({ ...savedQuote, status: 'rejected', pdf_stale: false });

    expect(
      page.querySelector<HTMLTextAreaElement>('textarea[formControlName="notes"]')?.disabled,
    ).toBe(true);
    expect(button('Regenerar PDF')).toBeUndefined();
    expect(button('Abrir PDF')).toBeDefined();
    expect(button('Compartir PDF')).toBeDefined();
    expect(page.textContent).toContain('PDF histórico del presupuesto.');
  });

  it('retira las acciones de entrega si la descarga devuelve 404', () => {
    loadQuote(savedQuote);
    expect(page.querySelector('#quote-valid')?.getAttribute('min')).toBe(savedQuote.issue_date);
    expect(page.textContent).toContain('Pasar a Enviado invalida el PDF actual');
    button('Abrir PDF').click();
    httpTesting
      .expectOne({ method: 'GET', url: `${quoteUrl}/pdf` })
      .flush(
        { message: 'Este presupuesto todavía no tiene PDF.' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();
    expect(button('Generar PDF')).toBeDefined();
    expect(button('Abrir PDF')).toBeUndefined();
    expect(button('Compartir PDF')).toBeUndefined();
    expect(button('WhatsApp')).toBeUndefined();
  });

  it('bloquea la entrega si el correo detecta un PDF desactualizado', () => {
    loadQuote({
      ...savedQuote,
      email_revision: 'b'.repeat(64),
      email_review: {
        documented_client: {
          id: 1,
          name: 'Cliente ficticio',
          tax_id: null,
          email: 'cliente@example.test',
        },
        suggested_recipient: 'cliente@example.test',
        stale: false,
      },
    });
    const action = page.querySelector('app-pdf-email-action')!;
    const dialog = action.querySelector('dialog')!;
    Object.defineProperty(dialog, 'showModal', { value: () => undefined });
    action.querySelector('button')!.click();
    fixture.detectChanges();
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    httpTesting
      .expectOne({ method: 'POST', url: `${quoteUrl}/pdf/email` })
      .flush(
        { code: 'QUOTE_PDF_STALE', message: 'Regenera el PDF antes de enviarlo.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();
    expect(page.querySelector('app-pdf-email-action')).toBeNull();
    expect(button('Abrir PDF')).toBeUndefined();
    expect(button('Regenerar PDF')).toBeDefined();
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Regenera el PDF antes de enviarlo.',
    );
  });

  it('muestra un error en un presupuesto inexistente sin habilitar el alta', () => {
    fixture.detectChanges();
    httpTesting
      .expectOne({ method: 'GET', url: quoteUrl })
      .flush({ message: 'Presupuesto no encontrado.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Presupuesto no encontrado.',
    );
    expect(page.querySelector('form')).toBeNull();
    expect(page.querySelector('a[href="/quotes"]')).not.toBeNull();
  });

  it('rechaza el IRPF fuera del rango o con decimales y admite dejarlo vacío', () => {
    loadQuote(savedQuote);
    const irpf = page.querySelector<HTMLInputElement>('#quote-irpf')!;
    const save = button('Guardar cambios');

    for (const invalid of ['45', '-1', '7.5']) {
      irpf.value = invalid;
      irpf.dispatchEvent(new Event('input'));
      save.click();
      fixture.detectChanges();

      httpTesting.expectNone({ method: 'PUT', url: quoteUrl });
      expect(page.textContent).toContain('Introduce un porcentaje entero entre 0 y 30.');
      expect(irpf.value).toBe(invalid);
    }

    irpf.value = '';
    irpf.dispatchEvent(new Event('input'));
    save.click();

    const request = httpTesting.expectOne({ method: 'PUT', url: quoteUrl });
    expect(request.request.body.irpf_rate).toBe(0);
    request.flush({ data: savedQuote });
    fixture.detectChanges();
    expect(irpf.value).toBe('0');
  });

  it('impide aceptar o usar el PDF hasta que se guarde el precio editado', () => {
    loadQuote(savedQuote);
    const price = page.querySelector<HTMLInputElement>('#line-price-0')!;
    price.value = '20,00';
    price.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    button('Pasar a Aceptado').click();
    httpTesting.expectNone({ method: 'PATCH', url: `${quoteUrl}/status` });
    for (const action of [
      'Pasar a Aceptado',
      'Regenerar PDF',
      'Abrir PDF',
      'Compartir PDF',
      'WhatsApp',
    ]) {
      expect(button(action).disabled).toBe(true);
    }
    expect(price.value).toBe('20,00');

    button('Guardar cambios').click();
    const save = httpTesting.expectOne({ method: 'PUT', url: quoteUrl });
    expect(save.request.body.items[0].unit_price_cents).toBe(2000);
    fixture.detectChanges();
    expect(price.disabled).toBe(true);
    expect(page.querySelector<HTMLInputElement>('#quote-issue')?.disabled).toBe(true);

    const updated: Quote = {
      ...savedQuote,
      subtotal_cents: 2000,
      tax_cents: 420,
      total_cents: 2420,
      acceptance_revision: 'b'.repeat(64),
      has_pdf: false,
      items: [{ ...savedQuote.items![0], unit_price_cents: 2000 }],
    };
    save.flush({ data: updated });
    fixture.detectChanges();

    expect(button('Generar PDF').disabled).toBe(false);
    button('Pasar a Aceptado').click();
    const accept = httpTesting.expectOne({ method: 'PATCH', url: `${quoteUrl}/status` });
    expect(accept.request.body).toEqual({
      status: 'accepted',
      acceptance_revision: updated.acceptance_revision,
    });
    accept.flush({ data: { ...updated, status: 'accepted' } });
    fixture.detectChanges();

    expect(page.querySelector<HTMLInputElement>('#line-price-0')?.value).toBe('20,00');
    expect(button('Convertir a parte').disabled).toBe(false);
  });

  it('carga el nuevo importe tras un conflicto y exige volver a pulsar Aceptado', () => {
    loadQuote({
      ...savedQuote,
      total_cents: 1000,
      tax_cents: 0,
      items: [{ ...savedQuote.items![0], tax_rate: 0 }],
    });
    expect(page.textContent).toContain('10,00');
    button('Pasar a Aceptado').click();
    const accept = httpTesting.expectOne({ method: 'PATCH', url: `${quoteUrl}/status` });
    expect(accept.request.body.acceptance_revision).toBe(savedQuote.acceptance_revision);
    accept.flush(
      { message: 'Revisa el importe actualizado.', code: 'QUOTE_REVISION_MISMATCH' },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();
    expect(page.textContent).toContain('Cargando datos');
    expect(button('Pasar a Aceptado')).toBeUndefined();

    const updated: Quote = {
      ...savedQuote,
      subtotal_cents: 2500,
      tax_cents: 0,
      total_cents: 2500,
      acceptance_revision: 'b'.repeat(64),
      items: [{ ...savedQuote.items![0], unit_price_cents: 2500, tax_rate: 0 }],
    };
    httpTesting.expectOne({ method: 'GET', url: quoteUrl }).flush({ data: updated });
    fixture.detectChanges();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Revisa el importe');
    expect(page.textContent).toContain('25,00');
    expect(button('Convertir a parte')).toBeUndefined();
    httpTesting.expectNone({ method: 'PATCH', url: `${quoteUrl}/status` });

    button('Pasar a Aceptado').click();
    const retry = httpTesting.expectOne({ method: 'PATCH', url: `${quoteUrl}/status` });
    expect(retry.request.body.acceptance_revision).toBe(updated.acceptance_revision);
    retry.flush({ data: { ...updated, status: 'accepted' } });
    fixture.detectChanges();
    expect(button('Convertir a parte').disabled).toBe(false);
  });

  it('rechaza un precio con los miles mal agrupados antes de enviarlo a la API', () => {
    loadQuote(savedQuote);
    const price = page.querySelector<HTMLInputElement>('#line-price-0')!;
    price.value = '1.2.3,45';
    price.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    button('Guardar cambios').click();
    fixture.detectChanges();
    httpTesting.expectNone({ method: 'PUT', url: quoteUrl });
    expect(page.textContent).toContain('El precio de la línea 1 no es un importe válido.');
  });

  it('bloquea la conversión si se editan notas y conserva la edición al fallar el guardado', () => {
    loadQuote({ ...savedQuote, status: 'accepted' });
    const notes = page.querySelector<HTMLTextAreaElement>('#quote-notes')!;
    notes.value = 'Nuevas condiciones';
    notes.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    button('Convertir a parte').click();
    httpTesting.expectNone({ method: 'POST', url: `${quoteUrl}/convert-to-work-order` });
    expect(button('Convertir a parte').disabled).toBe(true);

    button('Guardar cambios').click();
    httpTesting.expectOne({ method: 'PUT', url: quoteUrl }).error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(notes.value).toBe('Nuevas condiciones');
    expect(notes.disabled).toBe(false);
    expect(button('Guardar cambios').disabled).toBe(false);
    expect(button('Convertir a parte').disabled).toBe(true);
  });
});
