import { inject } from '@angular/core';
import { Route, Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/guards/auth.guard';
import { AuthTokenService } from './core/services/auth-token.service';
import { AppShell } from './layout/app-shell/app-shell';

const guideRoute: Route = {
  path: 'como-se-usa',
  title: 'Cómo se usa | ParteNova',
  loadComponent: () => import('./features/guide/guide.page').then((m) => m.GuidePage),
};

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  {
    ...guideRoute,
    canMatch: [() => !inject(AuthTokenService).isAuthenticated()],
  },
  {
    path: '',
    component: AppShell,
    canActivate: [authGuard],
    children: [
      guideRoute,
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'quotes',
        loadComponent: () => import('./features/quotes/quotes.page').then((m) => m.QuotesPage),
      },
      {
        path: 'quotes/:id',
        loadComponent: () =>
          import('./features/quotes/quote-detail.page').then((m) => m.QuoteDetailPage),
      },
      {
        path: 'work-orders',
        loadComponent: () =>
          import('./features/work-orders/work-orders.page').then((m) => m.WorkOrdersPage),
      },
      {
        path: 'work-orders/:id',
        loadComponent: () =>
          import('./features/work-orders/work-order-detail.page').then(
            (m) => m.WorkOrderDetailPage,
          ),
      },
      {
        path: 'clients',
        loadComponent: () => import('./features/clients/clients.page').then((m) => m.ClientsPage),
      },
      {
        path: 'plans',
        title: 'Planes | ParteNova',
        loadComponent: () => import('./features/plans/plans.page').then((m) => m.PlansPage),
      },
      {
        path: 'profile',
        loadComponent: () => import('./features/profile/profile.page').then((m) => m.ProfilePage),
      },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
