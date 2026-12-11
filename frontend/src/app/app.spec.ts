import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { routes } from './app.routes';
import { App } from './app';
import { AuthService } from './core/services/auth.service';
import { AuthTokenService } from './core/services/auth-token.service';

describe('App', () => {
  it('crea la aplicación raíz con RouterOutlet', async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    expect(fixture.componentInstance).toBeTruthy();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('router-outlet')).not.toBeNull();
  });

  it.each([false, true])('abre la misma guía con sesión activa = %s', async (authenticated) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthTokenService, useValue: { isAuthenticated: () => authenticated } },
        {
          provide: AuthService,
          useValue: { currentUser: () => null, ensureUserLoaded: () => of(null) },
        },
      ],
    });

    const harness = await RouterTestingHarness.create('/como-se-usa');
    const page = harness.routeNativeElement!;

    expect(page.querySelector('h1')?.textContent).toBe('Cómo se usa ParteNova');
    expect(page.querySelectorAll('.bottom-nav .bottom-link').length).toBe(authenticated ? 5 : 0);
    expect(page.querySelector('footer a')?.getAttribute('href')).toBe(
      authenticated ? '/dashboard' : '/login',
    );
  });
});
