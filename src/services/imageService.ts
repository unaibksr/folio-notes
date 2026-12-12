import { generateId } from '../utils/text';
import { isSupabaseConfigured, supabase } from './supabaseClient';

const STORAGE_BUCKET = 'note-images';
const MAX_IMAGE_DIMENSION = 1600;
const WEBP_QUALITY = 0.82;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(blob);
  });
}

async function compressImageToBlob(
  file: File
): Promise<{ blob: Blob; ext: string; mimeType: string }> {
  // Preserve animated GIFs and SVGs as-is so animations/vectors aren't flattened
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
    const ext = file.type === 'image/gif' ? 'gif' : 'svg';
    return { blob: file, ext, mimeType: file.type };
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { blob: file, ext: 'png', mimeType: file.type || 'image/png' };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image.'));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) {
      return { blob: file, ext: 'png', mimeType: file.type || 'image/png' };
    }

    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(naturalW, naturalH)
    );
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, ext: 'png', mimeType: file.type || 'image/png' };
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressed = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/webp', WEBP_QUALITY);
    });

    if (compressed && (scale < 1 || compressed.size < file.size)) {
      return {
        blob: compressed,
        ext: 'webp',
        mimeType: compressed.type || 'image/webp',
      };
    }

    const fallbackExt =
      file.type === 'image/jpeg'
        ? 'jpg'
        : file.type === 'image/webp'
          ? 'webp'
          : 'png';
    return {
      blob: file,
      ext: fallbackExt,
      mimeType: file.type || 'image/png',
    };
  } catch {
    return { blob: file, ext: 'png', mimeType: file.type || 'image/png' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresses an image client-side (WebP <= 1600px) and uploads it to Supabase Storage
 * when online and authenticated, falling back to a compact compressed Data URL offline.
 */
export async function processAndUploadNoteImage(
  file: File,
  noteId?: string
): Promise<string> {
  const { blob, ext, mimeType } = await compressImageToBlob(file);

  const online = typeof navigator === 'undefined' || navigator.onLine;
  if (online && isSupabaseConfigured && supabase) {
    try {
      const folderPrefix = noteId ? `teacher/${noteId}` : 'teacher';
      const objectPath = `${folderPrefix}/${Date.now()}-${generateId()}.${ext}`;
      const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(objectPath, blob, {
          contentType: mimeType,
          cacheControl: '31536000',
          upsert: false,
        });

      if (!error) {
        const { data } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(objectPath);
        if (data?.publicUrl) {
          return data.publicUrl;
        }
      }
    } catch {
      // Gracefully fall back to compressed Data URL if bucket isn't provisioned yet
    }
  }

  return blobToDataUrl(blob);
}
