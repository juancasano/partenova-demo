import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { NetworkStatusService } from '../../core/services/network-status.service';

export interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: 'home' | 'quote' | 'work' | 'clients' | 'profile';
}

const NAV_ITEMS: readonly NavItem[] = [
  { path: '/dashboard', label: 'Resumen', shortLabel: 'Inicio', icon: 'home' },
  { path: '/quotes', label: 'Presupuestos', shortLabel: 'Presup.', icon: 'quote' },
  { path: '/work-orders', label: 'Partes de trabajo', shortLabel: 'Partes', icon: 'work' },
  { path: '/clients', label: 'Clientes', shortLabel: 'Clientes', icon: 'clients' },
  { path: '/profile', label: 'Perfil fiscal', shortLabel: 'Perfil', icon: 'profile' },
];

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppShell implements OnInit {
  protected readonly navItems = NAV_ITEMS;
  protected readonly authService = inject(AuthService);
  protected readonly network = inject(NetworkStatusService);

  ngOnInit(): void {
    this.authService.ensureUserLoaded().subscribe();
  }

  protected logout(): void {
    this.authService.logout();
  }
}
