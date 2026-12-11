import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type SharePdfOutcome = 'shared' | 'whatsapp' | 'opened' | 'cancelled';

@Injectable({ providedIn: 'root' })
export class PdfShareService {
  openPdf(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async sharePdf(
    url: string,
    filename: string,
    title: string,
    text: string,
  ): Promise<SharePdfOutcome> {
    if (Capacitor.isNativePlatform()) {
      return this.shareNativePdf(url, filename, title, text);
    }

    const nav = typeof navigator !== 'undefined' ? navigator : null;

    if (nav && typeof nav.share === 'function') {
      try {
        const response = await fetch(url);
        if (response.ok) {
          const blob = await response.blob();
          const file = new File([blob], filename, { type: 'application/pdf' });
          if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
            await nav.share({ title, text, files: [file] });
            return 'shared';
          }
        }

        await nav.share({ title, text, url });
        return 'shared';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return 'cancelled';
        }
      }
    }

    this.openPdf(url);
    return 'opened';
  }

  openWhatsAppLink(text: string, url: string): void {
    const waUrl = `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  private async shareNativePdf(
    url: string,
    filename: string,
    title: string,
    text: string,
  ): Promise<SharePdfOutcome> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('No se pudo descargar el PDF para compartir.');
    }

    const buffer = await response.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    const { uri } = await Filesystem.writeFile({
      path: filename,
      data: base64,
      directory: Directory.Cache,
      recursive: true,
    });

    try {
      await Share.share({
        title,
        text,
        url: uri,
        dialogTitle: 'Compartir PDF',
      });
      return 'shared';
    } catch (error) {
      const msg =
        error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes('cancel')) {
        return 'cancelled';
      }
      throw error;
    }
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
}
