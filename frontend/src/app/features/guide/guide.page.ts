import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthTokenService } from '../../core/services/auth-token.service';
import { PdfDeliveryHelp } from '../../shared/components/pdf-delivery-help/pdf-delivery-help';

@Component({
  selector: 'app-guide-page',
  imports: [RouterLink, PdfDeliveryHelp],
  templateUrl: './guide.page.html',
  styleUrl: './guide.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GuidePage {
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly route = inject(ActivatedRoute);
  protected readonly isAuthenticated = inject(AuthTokenService).isAuthenticated;

  constructor() {
    afterNextRender(() => {
      if (!this.route.snapshot.fragment) {
        this.title().nativeElement.focus();
      }
    });
  }
}
