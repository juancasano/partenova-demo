import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Capacitor } from '@capacitor/core';

@Component({
  selector: 'app-pdf-delivery-help',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="item-card__meta">
      @if (isNative) {
        Usa <strong>Compartir PDF</strong> para adjuntar el archivo en Gmail o WhatsApp.
      } @else {
        <strong>Compartir PDF</strong> puede enviar un archivo o un enlace temporal, o abrir el PDF
        para descargarlo, según el navegador. Para adjuntarlo, puedes descargarlo con
        <strong>Abrir PDF</strong>.
      }
      El botón <strong>WhatsApp</strong> comparte un enlace válido durante 10 minutos.
    </p>
  `,
})
export class PdfDeliveryHelp {
  protected readonly isNative = Capacitor.isNativePlatform();
}
