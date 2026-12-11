import { Injectable } from '@angular/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { prepareImageFile } from '../utils/image-compress.util';

@Injectable({ providedIn: 'root' })
export class NativeMediaService {
  isNativePlatform(): boolean {
    return Capacitor.isNativePlatform();
  }

  async capturePhoto(): Promise<File | null> {
    try {
      const photo = await Camera.getPhoto({
        quality: 82,
        width: 1600,
        allowEditing: false,
        resultType: CameraResultType.Base64,
        source: CameraSource.Prompt,
        promptLabelHeader: 'Añadir foto al parte',
        promptLabelPhoto: 'Elegir de galería',
        promptLabelPicture: 'Hacer foto',
      });

      if (!photo.base64String) {
        return null;
      }

      const mimeType = formatToMime(photo.format);
      const bytes = base64ToUint8Array(photo.base64String);
      const rawFile = new File([bytes], `foto-parte.${mimeToExtension(mimeType)}`, {
        type: mimeType,
      });

      return await prepareImageFile(rawFile, {
        maxDimension: 1600,
        quality: 0.82,
        maxTargetBytes: 1_500_000,
      });
    } catch (error) {
      if (isUserCancelledError(error)) {
        return null;
      }
      throw error;
    }
  }
}

function formatToMime(format: string | undefined): string {
  const normalized = (format ?? 'jpeg').toLowerCase();
  if (normalized === 'png') {
    return 'image/png';
  }
  if (normalized === 'webp') {
    return 'image/webp';
  }
  return 'image/jpeg';
}

function mimeToExtension(mime: string): string {
  if (mime === 'image/png') {
    return 'png';
  }
  if (mime === 'image/webp') {
    return 'webp';
  }
  return 'jpg';
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isUserCancelledError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('cancel');
}
