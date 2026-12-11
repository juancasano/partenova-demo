import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PdfShareService } from './pdf-share.service';

describe('PdfShareService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('abre el PDF en pestaña nueva si Web Share no está disponible en web', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    const service = TestBed.inject(PdfShareService);
    const outcome = await service.sharePdf(
      'http://localhost:4566/bucket/doc.pdf',
      'PRE-2026-0001.pdf',
      'Presupuesto',
      'Detalle',
    );

    expect(outcome).toBe('opened');
    expect(openSpy).toHaveBeenCalledWith(
      'http://localhost:4566/bucket/doc.pdf',
      '_blank',
      'noopener,noreferrer',
    );
  });
});
