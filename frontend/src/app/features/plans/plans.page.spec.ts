import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expect, it, vi } from 'vitest';
import { API_BASE_URL } from '../../core/config/api.config';
import { PlansPage } from './plans.page';

it('muestra las acciones de prueba y recupera el botón si Stripe no está disponible', async () => {
  TestBed.configureTestingModule({
    imports: [PlansPage],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: '/api/v1' },
    ],
  });
  const api = '/api/v1/billing/stripe-test';
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(PlansPage);
  http.expectOne({ method: 'GET', url: api }).flush({
    data: {
      enabled: true,
      plan: 'free',
      can_manage: true,
      status: null,
      paid_through: '2000-01-01T10:00:00Z',
      free: { quotes: 10, work_orders: 10 },
      pro: { quotes: 100, work_orders: 100 },
    },
  });
  await fixture.whenStable();
  const page: HTMLElement = fixture.nativeElement;
  const buttons = Array.from(page.querySelectorAll('button'));
  const checkout = buttons.find((button) => button.textContent?.includes('Probar ParteNova Pro'))!;
  expect(page.textContent).toContain('Gestionar suscripción de prueba');
  expect(page.textContent).not.toContain('Periodo pagado hasta');
  checkout.click();
  fixture.detectChanges();
  expect(checkout.disabled).toBe(true);
  http
    .expectOne({ method: 'POST', url: api + '/checkout' })
    .flush(
      { message: 'Stripe de pruebas no está disponible.' },
      { status: 503, statusText: 'Service Unavailable' },
    );
  await fixture.whenStable();
  expect(checkout.disabled).toBe(false);
  expect(page.querySelector('[role=alert]')?.textContent).toContain(
    'Stripe de pruebas no está disponible.',
  );
  http.verify();
});

it('muestra la fecha vigente con el día de Madrid cuando es el siguiente al de UTC', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-07-01T12:00:00Z'));
  try {
    TestBed.configureTestingModule({
      imports: [PlansPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api/v1' },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PlansPage);
    http.expectOne('/api/v1/billing/stripe-test').flush({
      data: {
        enabled: true,
        plan: 'pro',
        can_manage: true,
        paid_through: '2026-07-01T22:30:00Z',
        free: { quotes: 10, work_orders: 10 },
        pro: { quotes: 100, work_orders: 100 },
      },
    });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Periodo pagado hasta 02/07/2026.');
    http.verify();
  } finally {
    now.mockRestore();
  }
});
