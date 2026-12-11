import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, output } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../core/config/api.config';
import type { WorkOrder } from '../../core/models';
import { ClientsService } from '../../core/services/clients.service';
import { NativeMediaService } from '../../core/services/native-media.service';
import { SignaturePadComponent } from '../../shared/components/signature-pad/signature-pad';
import { WorkOrderDetailPage } from './work-order-detail.page';

@Component({ selector: 'app-signature-pad', template: '' })
class TestSignaturePad {
  readonly signedChange = output<boolean>();

  clear(): void {
    this.signedChange.emit(false);
  }

  async exportPngBlob(): Promise<Blob> {
    return new Blob(['firma de prueba'], { type: 'image/png' });
  }
}

describe('WorkOrderDetailPage', () => {
  const orderUrl = '/api/v1/work-orders/42';
  const order: WorkOrder = {
    id: 42,
    client_id: 1,
    quote_id: null,
    number: 'PAR-2026-0042',
    status: 'open',
    work_date: '2026-11-29',
    summary: null,
    subtotal_cents: 0,
    tax_cents: 0,
    irpf_rate: 0,
    irpf_cents: 0,
    total_cents: 0,
    signed_by_name: null,
    signed_at: null,
    signing_revision: 'a'.repeat(64),
    has_pdf: false,
    items: [],
    photos: [],
  };
  const photo = {
    id: 3,
    phase: 'before' as const,
    caption: null,
    mime_type: 'image/jpeg',
    size_bytes: 8,
    url: '/foto-ficticia.jpg',
  };

  let fixture: ComponentFixture<WorkOrderDetailPage>;
  let httpTesting: HttpTestingController;
  let page: HTMLElement;
  let routeParams: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    routeParams = new BehaviorSubject(convertToParamMap({ id: 42 }));
    TestBed.configureTestingModule({
      imports: [WorkOrderDetailPage],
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
          useValue: { listForSelector: () => of([{ id: 1, name: 'Cliente ficticio' }]) },
        },
        {
          provide: NativeMediaService,
          useValue: {
            isNativePlatform: () => true,
            capturePhoto: async () =>
              new File(['foto de prueba'], 'foto.jpg', { type: 'image/jpeg' }),
          },
        },
      ],
    }).overrideComponent(WorkOrderDetailPage, {
      remove: { imports: [SignaturePadComponent] },
      add: { imports: [TestSignaturePad] },
    });
    httpTesting = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(WorkOrderDetailPage);
    page = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => httpTesting.verify());

  function button(label: string): HTMLButtonElement {
    return Array.from(page.querySelectorAll('button')).find(
      (item) => item.textContent?.trim() === label,
    )!;
  }

  function drawSignature(): void {
    const pad = fixture.debugElement.query(By.directive(TestSignaturePad))
      .componentInstance as TestSignaturePad;
    pad.signedChange.emit(true);
    fixture.detectChanges();
  }

  it('carga otro parte en la misma ruta y ofrece abrir su PDF firmado', () => {
    const oldRequest = httpTesting.expectOne(orderUrl);
    routeParams.next(convertToParamMap({ id: 43 }));
    expect(oldRequest.cancelled).toBe(true);
    httpTesting.expectOne('/api/v1/work-orders/43').flush({
      data: { ...order, id: 43, status: 'signed', has_pdf: true, number: 'PAR-2026-0043' },
    });
    fixture.detectChanges();

    expect(page.textContent).toContain('PAR-2026-0043');
    expect(button('Abrir PDF')?.classList.contains('btn-primary')).toBe(true);
    expect(button('Regenerar PDF')).toBeUndefined();
  });

  it('muestra un error en un parte inexistente sin habilitar el alta', () => {
    httpTesting
      .expectOne({ method: 'GET', url: orderUrl })
      .flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Parte de trabajo no encontrado.',
    );
    expect(page.querySelector('form')).toBeNull();
    expect(page.querySelector('a[href="/work-orders"]')).not.toBeNull();
  });

  it('rechaza un IRPF incorrecto y guarda el límite exacto al corregirlo', () => {
    httpTesting.expectOne({ method: 'GET', url: orderUrl }).flush({ data: order });
    fixture.detectChanges();
    const irpf = page.querySelector<HTMLInputElement>('#wo-irpf')!;
    const save = button('Guardar parte');

    for (const invalid of ['45', '7.5']) {
      irpf.value = invalid;
      irpf.dispatchEvent(new Event('input'));
      save.click();
      fixture.detectChanges();

      httpTesting.expectNone({ method: 'PUT', url: orderUrl });
      expect(page.textContent).toContain('Introduce un porcentaje entero entre 0 y 30.');
      expect(irpf.value).toBe(invalid);
    }

    irpf.value = '30';
    irpf.dispatchEvent(new Event('input'));
    save.click();

    const request = httpTesting.expectOne({ method: 'PUT', url: orderUrl });
    expect(request.request.body.irpf_rate).toBe(30);
    request.flush({ data: { ...order, irpf_rate: 30 } });
    fixture.detectChanges();
    expect(irpf.value).toBe('30');
  });

  it('espera a la foto y a la nueva revisión y requiere revisar el parte tras un conflicto', async () => {
    httpTesting.expectOne({ method: 'GET', url: orderUrl }).flush({ data: order });
    fixture.detectChanges();
    const signer = page.querySelector<HTMLInputElement>('#sign-name')!;
    signer.value = 'Persona ficticia';
    signer.dispatchEvent(new Event('input'));
    drawSignature();
    expect(button('Firmar y cerrar parte').disabled).toBe(false);
    expect(button('Firmar y cerrar parte').getAttribute('aria-describedby')).toBe('signing-help');
    expect(page.querySelector('#signing-help')?.textContent).toContain('ya no podrás editarlo');

    const summary = page.querySelector<HTMLTextAreaElement>('#wo-summary')!;
    summary.value = 'Trabajo guardado';
    summary.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);

    button('Guardar parte').click();
    const saving = httpTesting.expectOne({ method: 'PUT', url: orderUrl });
    fixture.detectChanges();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);
    const edited = { ...order, summary: 'Trabajo guardado', signing_revision: 'd'.repeat(64) };
    saving.flush({ data: edited });
    fixture.detectChanges();
    drawSignature();

    button('Hacer o elegir foto').click();
    await Promise.resolve();
    const upload = httpTesting.expectOne({ method: 'POST', url: orderUrl + '/photos' });
    fixture.detectChanges();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);
    upload.flush({ data: photo });

    const refresh = httpTesting.expectOne({ method: 'GET', url: orderUrl });
    fixture.detectChanges();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);
    const withPhoto = { ...edited, photos: [photo], signing_revision: 'b'.repeat(64) };
    refresh.flush({ data: withPhoto });
    fixture.detectChanges();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);

    drawSignature();
    button('Firmar y cerrar parte').click();
    await Promise.resolve();
    const signature = httpTesting.expectOne({ method: 'POST', url: orderUrl + '/sign' });
    expect((signature.request.body as FormData).get('signing_revision')).toBe(
      withPhoto.signing_revision,
    );
    signature.flush(
      { message: 'El parte ha cambiado.', code: 'WORK_ORDER_REVISION_MISMATCH' },
      { status: 409, statusText: 'Conflict' },
    );
    await Promise.resolve();
    fixture.detectChanges();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('El parte ha cambiado.');

    button('Revisar parte actualizado').click();
    httpTesting.expectOne({ method: 'GET', url: orderUrl }).flush({
      data: { ...withPhoto, summary: 'Trabajo actualizado', signing_revision: 'c'.repeat(64) },
    });
    fixture.detectChanges();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);
    drawSignature();
    expect(button('Firmar y cerrar parte').disabled).toBe(false);
  });

  it('recarga el formulario y las líneas al revisar después de subir una foto con cambios pendientes', async () => {
    const originalItem = {
      description: 'Línea original',
      quantity: 1,
      unit_price_cents: 5000,
      tax_rate: 21 as const,
      position: 0,
    };
    httpTesting.expectOne({ method: 'GET', url: orderUrl }).flush({
      data: { ...order, summary: 'Resumen original', items: [originalItem] },
    });
    fixture.detectChanges();

    const summary = page.querySelector<HTMLTextAreaElement>('#wo-summary')!;
    summary.value = 'Cambio sin guardar';
    summary.dispatchEvent(new Event('input'));
    button('Hacer o elegir foto').click();
    await Promise.resolve();
    httpTesting.expectOne({ method: 'POST', url: orderUrl + '/photos' }).flush({ data: photo });
    httpTesting
      .expectOne({ method: 'GET', url: orderUrl })
      .flush({ message: 'No disponible' }, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();

    const reviewLabel = 'Descartar cambios y revisar';
    expect(page.querySelector<HTMLTextAreaElement>('#wo-summary')?.value).toBe(
      'Cambio sin guardar',
    );
    expect(summary.disabled).toBe(true);
    button(reviewLabel).click();
    httpTesting
      .expectOne({ method: 'GET', url: orderUrl })
      .flush({ message: 'No disponible' }, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(page.querySelector<HTMLTextAreaElement>('#wo-summary')?.value).toBe(
      'Cambio sin guardar',
    );

    button(reviewLabel).click();
    httpTesting.expectOne({ method: 'GET', url: orderUrl }).flush({
      data: {
        ...order,
        summary: 'Resumen actualizado',
        items: [{ ...originalItem, description: 'Línea actualizada' }],
        photos: [photo],
        signing_revision: 'b'.repeat(64),
      },
    });
    fixture.detectChanges();

    expect(page.querySelector<HTMLTextAreaElement>('#wo-summary')?.value).toBe(
      'Resumen actualizado',
    );
    expect(summary.disabled).toBe(false);
    expect(page.querySelector<HTMLInputElement>('#line-desc-0')?.value).toBe('Línea actualizada');
    expect(button(reviewLabel)).toBeUndefined();
    expect(button('Firmar y cerrar parte').disabled).toBe(true);
  });
});
