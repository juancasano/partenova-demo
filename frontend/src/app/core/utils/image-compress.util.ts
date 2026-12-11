export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

export interface PrepareImageOptions {
  maxDimension?: number;
  quality?: number;
  maxTargetBytes?: number;
  preferPng?: boolean;
}

/**
 * Valida una imagen de entrada y la redimensiona/comprime en el navegador cuando
 * supera las dimensiones o el tamaño máximo de subida (5 MB en Laravel).
 */
export async function prepareImageFile(
  file: File,
  options: PrepareImageOptions = {},
): Promise<File> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    throw new Error('Formato no válido. Usa una imagen JPG, PNG o WebP.');
  }

  const maxDimension = options.maxDimension ?? 1600;
  const quality = options.quality ?? 0.82;
  const maxTargetBytes = options.maxTargetBytes ?? 1_500_000;
  const preferPng = options.preferPng ?? false;

  if (typeof document === 'undefined') {
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      throw new Error('La imagen supera el límite de 5 MB.');
    }
    return file;
  }

  try {
    const loaded = await loadBitmapOrImage(file);
    const width = loaded.width;
    const height = loaded.height;

    const needsResize = width > maxDimension || height > maxDimension;
    const needsCompression = file.size > maxTargetBytes;

    if (!needsResize && !needsCompression) {
      loaded.dispose();
      return file;
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      loaded.dispose();
      return assertUnderLimit(file);
    }

    const outputMime =
      preferPng && file.type === 'image/png' && file.size <= MAX_IMAGE_UPLOAD_BYTES
        ? 'image/png'
        : 'image/jpeg';

    if (outputMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
    }

    loaded.draw(ctx, targetWidth, targetHeight);
    loaded.dispose();

    const blob = await canvasToBlob(canvas, outputMime, quality);

    if (!blob) {
      return assertUnderLimit(file);
    }

    const extension = outputMime === 'image/png' ? 'png' : 'jpg';
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'imagen';
    const processed = new File([blob], `${baseName}.${extension}`, { type: outputMime });

    const candidate =
      processed.size <= file.size || file.size > MAX_IMAGE_UPLOAD_BYTES ? processed : file;
    return assertUnderLimit(candidate);
  } catch (error) {
    if (error instanceof Error && error.message.includes('5 MB')) {
      throw error;
    }
    return assertUnderLimit(file);
  }
}

function assertUnderLimit(file: File): File {
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('La imagen supera el máximo de 5 MB incluso tras comprimirla.');
  }
  return file;
}

interface LoadedImageSource {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  dispose: () => void;
}

async function loadBitmapOrImage(file: File): Promise<LoadedImageSource> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      dispose: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      element.src = objectUrl;
    });

    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      dispose: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}
