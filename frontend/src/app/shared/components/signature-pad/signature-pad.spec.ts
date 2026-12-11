import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { SignaturePadComponent } from './signature-pad';

function stubCanvas2d(): void {
  const ctxMock = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D;

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctxMock);
}

describe('SignaturePadComponent', () => {
  it('inicia vacío y no exporta PNG cuando no hay trazos', async () => {
    stubCanvas2d();
    await TestBed.configureTestingModule({
      imports: [SignaturePadComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(SignaturePadComponent);
    await fixture.whenStable();

    const component = fixture.componentInstance;
    expect(component.hasStrokes()).toBe(false);
    expect(await component.exportPngBlob()).toBeNull();
    vi.restoreAllMocks();
  });

  it('habilita la firma tras dibujar y vuelve a bloquearla al limpiar', async () => {
    stubCanvas2d();
    await TestBed.configureTestingModule({
      imports: [SignaturePadComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(SignaturePadComponent);
    await fixture.whenStable();

    const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
    canvas.dispatchEvent(new Event('pointerdown'));
    fixture.detectChanges();

    expect(fixture.componentInstance.hasStrokes()).toBe(true);

    fixture.componentInstance.clear();
    fixture.detectChanges();

    expect(fixture.componentInstance.hasStrokes()).toBe(false);
    expect(await fixture.componentInstance.exportPngBlob()).toBeNull();
    vi.restoreAllMocks();
  });
});
