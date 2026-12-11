import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';

@Component({
  selector: 'app-signature-pad',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .sig-wrap {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .sig-box {
      position: relative;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      background: #ffffff;
      overflow: hidden;
    }

    .sig-canvas {
      display: block;
      width: 100%;
      height: 190px;
      touch-action: none;
      cursor: crosshair;
    }

    .sig-guide {
      position: absolute;
      left: 1rem;
      right: 1rem;
      bottom: 2rem;
      border-bottom: 1px dashed #cbd5e1;
      pointer-events: none;
    }

    .sig-hint {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      color: var(--ink-muted);
      font-size: 0.875rem;
      pointer-events: none;
    }

    .sig-actions {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
    }
  `,
  template: `
    <div class="sig-wrap">
      <div class="sig-box">
        <canvas
          #canvas
          class="sig-canvas"
          aria-label="Área de firma táctil del cliente"
          (pointerdown)="onPointerDown($event)"
          (pointermove)="onPointerMove($event)"
          (pointerup)="onPointerUp($event)"
          (pointercancel)="onPointerUp($event)"
        ></canvas>
        <div class="sig-guide" aria-hidden="true"></div>
        @if (!hasStrokes()) {
          <span class="sig-hint">Firma aquí con el dedo o ratón</span>
        }
      </div>

      <div class="sig-actions">
        <span class="item-card__meta">
          {{
            hasStrokes() ? 'Firma lista para guardar.' : 'Dibuja un trazo para habilitar la firma.'
          }}
        </span>
        <button type="button" class="btn btn-ghost btn-sm" (click)="clear()">Limpiar firma</button>
      </div>
    </div>
  `,
})
export class SignaturePadComponent implements AfterViewInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  readonly hasStrokes = signal(false);
  readonly signedChange = output<boolean>();

  private ctx: CanvasRenderingContext2D | null = null;
  private activePointerId: number | null = null;
  private lastPoint: { x: number; y: number } | null = null;
  private lastWidth = 0;
  private resizeObserver: ResizeObserver | null = null;

  ngAfterViewInit(): void {
    const canvas = this.canvasRef().nativeElement;
    this.ctx = canvas.getContext('2d');
    this.resizeCanvas(false);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        const currentWidth = Math.round(canvas.clientWidth);
        // Solo reescalar si cambia el ancho real; evita borrar la firma cuando la barra móvil cambia la altura.
        if (currentWidth > 0 && currentWidth !== this.lastWidth) {
          this.resizeCanvas(true);
        }
      });
      this.resizeObserver.observe(canvas);
    }

    this.destroyRef.onDestroy(() => {
      this.resizeObserver?.disconnect();
    });
  }

  clear(): void {
    const canvas = this.canvasRef().nativeElement;
    if (this.ctx) {
      this.ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    this.activePointerId = null;
    this.lastPoint = null;
    this.hasStrokes.set(false);
    this.signedChange.emit(false);
  }

  exportPngBlob(): Promise<Blob | null> {
    if (!this.hasStrokes()) {
      return Promise.resolve(null);
    }

    const canvas = this.canvasRef().nativeElement;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const exportCtx = exportCanvas.getContext('2d');
    if (!exportCtx) {
      return Promise.resolve(null);
    }

    exportCtx.fillStyle = '#ffffff';
    exportCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    exportCtx.drawImage(canvas, 0, 0);

    return new Promise((resolve) => {
      exportCanvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  protected onPointerDown(event: PointerEvent): void {
    if (!this.ctx || (this.activePointerId !== null && this.activePointerId !== event.pointerId)) {
      return;
    }

    const canvas = this.canvasRef().nativeElement;
    if (typeof canvas.setPointerCapture === 'function' && typeof event.pointerId === 'number') {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Ignorar en entornos sin captura de puntero sintética.
      }
    }

    this.activePointerId = event.pointerId ?? 1;
    const point = this.toCanvasPoint(event);
    this.lastPoint = point;

    this.ctx.beginPath();
    this.ctx.arc(point.x, point.y, 1.3, 0, Math.PI * 2);
    this.ctx.fillStyle = '#0f172a';
    this.ctx.fill();
    this.markSigned();
  }

  protected onPointerMove(event: PointerEvent): void {
    const pointerId = event.pointerId ?? 1;
    if (!this.ctx || this.activePointerId !== pointerId || !this.lastPoint) {
      return;
    }

    const point = this.toCanvasPoint(event);
    this.ctx.beginPath();
    this.ctx.moveTo(this.lastPoint.x, this.lastPoint.y);
    this.ctx.lineTo(point.x, point.y);
    this.ctx.stroke();
    this.lastPoint = point;
    this.markSigned();
  }

  protected onPointerUp(event: PointerEvent): void {
    const pointerId = event.pointerId ?? 1;
    if (this.activePointerId !== pointerId) {
      return;
    }

    const canvas = this.canvasRef().nativeElement;
    if (typeof canvas.releasePointerCapture === 'function' && typeof event.pointerId === 'number') {
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // Ignorar si ya liberado.
      }
    }

    this.activePointerId = null;
    this.lastPoint = null;
  }

  private markSigned(): void {
    if (!this.hasStrokes()) {
      this.hasStrokes.set(true);
      this.signedChange.emit(true);
    }
  }

  private toCanvasPoint(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvasRef().nativeElement.getBoundingClientRect();
    return {
      x: (event.clientX || 0) - rect.left,
      y: (event.clientY || 0) - rect.top,
    };
  }

  private resizeCanvas(preserveDrawing: boolean): void {
    const canvas = this.canvasRef().nativeElement;
    if (!this.ctx) {
      return;
    }

    const width = Math.max(280, Math.round(canvas.clientWidth || 320));
    const height = Math.max(160, Math.round(canvas.clientHeight || 190));
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));

    let snapshot: HTMLCanvasElement | null = null;
    if (preserveDrawing && this.hasStrokes() && canvas.width > 0 && canvas.height > 0) {
      snapshot = document.createElement('canvas');
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      snapshot.getContext('2d')?.drawImage(canvas, 0, 0);
    }

    this.lastWidth = width;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.lineWidth = 2.6;
    this.ctx.strokeStyle = '#0f172a';

    if (snapshot) {
      this.ctx.drawImage(snapshot, 0, 0, width, height);
    }
  }
}
