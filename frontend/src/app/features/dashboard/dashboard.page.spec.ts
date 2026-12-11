import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import type { DashboardSummary } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { DashboardService } from '../../core/services/dashboard.service';
import { HealthService } from '../../core/services/health.service';
import { DashboardPage } from './dashboard.page';

describe('DashboardPage', () => {
  it('muestra el plan, lo consumido y la fecha de reinicio', async () => {
    const summary: DashboardSummary = {
      quotes_by_status: { draft: 0, sent: 0, accepted: 0, rejected: 0 },
      work_orders_by_status: { open: 0, signed: 0 },
      accepted_quotes_monthly_total_cents: 0,
      plan_usage: {
        plan: 'pro',
        limits_enabled: true,
        resets_on: '2026-12-01',
        quotes: { used: 10, limit: 100 },
        work_orders: { used: 2, limit: 100 },
      },
    };
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { refreshUser: () => of(null) } },
        { provide: DashboardService, useValue: { getSummary: () => of(summary) } },
        { provide: HealthService, useValue: {} },
      ],
    });

    const fixture = TestBed.createComponent(DashboardPage);
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;
    const plan = page.querySelector('[aria-labelledby="plan-title"]');

    expect(plan?.textContent).toContain('Plan Pro');
    expect(plan?.textContent).toContain('10 de 100');
    expect(plan?.textContent).toContain('2 de 100');
    expect(plan?.textContent).toContain('01/12/2026');
  });
});
