import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../core/config/api.config';
import { AuthTokenService } from '../../core/services/auth-token.service';
import { AuthService } from '../../core/services/auth.service';
import { PlansPage } from '../../features/plans/plans.page';
import { AppShell } from './app-shell';

describe('AppShell', () => {
  it('renderiza la navegación mobile-first con las 5 secciones principales', async () => {
    await TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(AppShell);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const bottomLinks = el.querySelectorAll('.bottom-nav .bottom-link');
    expect(bottomLinks.length).toBe(5);

    const labels = Array.from(bottomLinks).map((link) => link.textContent?.trim());
    expect(labels).toEqual(['Inicio', 'Presup.', 'Partes', 'Clientes', 'Perfil']);
  });

  it('comparte la carga inicial con Planes y muestra las etiquetas Free y Pro', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: AppShell, children: [{ path: 'plans', component: PlansPage }] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api/v1' },
      ],
    });
    const session = TestBed.inject(AuthTokenService);
    session.setToken('sesion-ficticia');
    const http = TestBed.inject(HttpTestingController);
    const user = { id: 1, name: 'Usuario ficticio', email: 'usuario@example.test', plan: 'free' };

    try {
      const harness = await RouterTestingHarness.create('/plans');
      http.expectOne('/api/v1/auth/me').flush({ data: user });
      http.expectOne('/api/v1/billing/stripe-test').flush({
        data: {
          enabled: false,
          plan: 'free',
          free: { quotes: 10, work_orders: 10 },
          pro: { quotes: 100, work_orders: 100 },
        },
      });
      harness.detectChanges();
      expect(harness.routeNativeElement?.querySelector('.sidebar-user')?.textContent).toContain(
        'Plan Free',
      );

      TestBed.inject(AuthService).refreshUser().subscribe();
      http.expectOne('/api/v1/auth/me').flush({ data: { ...user, plan: 'pro' } });
      harness.detectChanges();
      expect(harness.routeNativeElement?.querySelector('.sidebar-user')?.textContent).toContain(
        'Plan Pro',
      );
      http.verify();
    } finally {
      session.clearToken();
    }
  });
});
