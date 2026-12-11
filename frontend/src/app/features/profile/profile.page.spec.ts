import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../core/config/api.config';
import type { BusinessProfile } from '../../core/models';
import { ProfilePage } from './profile.page';

describe('ProfilePage', () => {
  const profileUrl = '/api/v1/profile';
  const savedProfile: BusinessProfile = {
    business_name: 'Taller de prueba',
    tax_id: null,
    address: null,
    phone: null,
    email: null,
    default_tax_rate: 10,
    default_irpf_rate: 7,
    legal_footer: null,
    logo_url: null,
  };

  let fixture: ComponentFixture<ProfilePage>;
  let httpTesting: HttpTestingController;
  let page: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ProfilePage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api/v1' },
      ],
    });

    httpTesting = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProfilePage);
    page = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => httpTesting.verify());

  it('impide guardar si falla la carga y recupera el perfil persistido al reintentar', () => {
    httpTesting.expectOne({ method: 'GET', url: profileUrl }).error(new ProgressEvent('error'));
    fixture.detectChanges();

    page.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    httpTesting.expectNone({ method: 'PUT', url: profileUrl });
    expect(page.querySelector('#prof-business')).toBeNull();
    expect(page.querySelector('input[type="file"]')).toBeNull();
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Sin conexión');

    const retry = page.querySelector<HTMLButtonElement>('button')!;
    expect(retry.textContent).toContain('Reintentar carga');
    retry.click();
    retry.click();
    const retryRequest = httpTesting.expectOne({ method: 'GET', url: profileUrl });
    fixture.detectChanges();
    expect(page.querySelector('form')).toBeNull();

    retryRequest.flush({ data: savedProfile });
    fixture.detectChanges();

    expect(page.querySelector<HTMLInputElement>('#prof-business')?.value).toBe('Taller de prueba');
    expect(page.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(false);
    expect(page.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  it('conserva los datos escritos cuando falla el guardado y permite reintentarlo', () => {
    httpTesting.expectOne({ method: 'GET', url: profileUrl }).flush({ data: savedProfile });
    fixture.detectChanges();

    const name = page.querySelector<HTMLInputElement>('#prof-business')!;
    const form = page.querySelector('form')!;
    name.value = 'Taller actualizado';
    name.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));

    const saveRequest = httpTesting.expectOne({ method: 'PUT', url: profileUrl });
    expect(saveRequest.request.body.business_name).toBe('Taller actualizado');
    saveRequest.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(name.value).toBe('Taller actualizado');
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Sin conexión');
    expect(page.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);

    form.dispatchEvent(new Event('submit', { cancelable: true }));
    const retry = httpTesting.expectOne({ method: 'PUT', url: profileUrl });
    expect(retry.request.body).toEqual(saveRequest.request.body);
    retry.flush({ data: { ...savedProfile, business_name: 'Taller actualizado' } });
    fixture.detectChanges();

    expect(page.querySelector('[role="status"]')?.textContent).toContain('Perfil fiscal guardado.');
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  it('valida correo e IRPF y muestra los datos devueltos al guardar', () => {
    httpTesting.expectOne(profileUrl).flush({ data: savedProfile });
    fixture.detectChanges();

    const form = page.querySelector('form')!;
    const email = page.querySelector<HTMLInputElement>('#prof-email')!;
    const irpf = page.querySelector<HTMLInputElement>('#prof-irpf')!;
    email.value = 'incorrecto';
    email.dispatchEvent(new Event('input'));
    irpf.value = '45';
    irpf.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();

    httpTesting.expectNone({ method: 'PUT', url: profileUrl });
    expect(page.textContent).toContain('Introduce un correo electrónico válido.');
    expect(page.textContent).toContain('Introduce un porcentaje entero entre 0 y 30.');
    expect(irpf.value).toBe('45');

    email.value = ' oficina@example.test ';
    email.dispatchEvent(new Event('input'));
    irpf.value = '15';
    irpf.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    const request = httpTesting.expectOne({ method: 'PUT', url: profileUrl });
    expect(request.request.body.email).toBe('oficina@example.test');
    expect(request.request.body.default_irpf_rate).toBe(15);
    request.flush({
      data: { ...savedProfile, email: 'oficina@example.test', default_irpf_rate: 10 },
    });
    fixture.detectChanges();

    expect(irpf.value).toBe('10');
    expect(email.value).toBe('oficina@example.test');
  });
});
