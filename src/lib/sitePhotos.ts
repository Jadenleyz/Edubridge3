import { requireSupabase } from './supabase';

const MAX_SIDE = 1600;

/** Phone photos are often 4 to 8 MB. Shrinks one so the website stays quick on mobile data. */
async function shrinkPhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file could not be read as a photo. Use a JPG, PNG or WEBP picture.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not prepare the photo.');
  // JPEG has no transparency, so see-through areas become white instead of black.
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new Error('This browser could not prepare the photo.');
  return blob;
}

/** Uploads a website photo to the school's public folder and returns its address. */
export async function uploadSitePhoto(schoolId: string, file: File): Promise<string> {
  const blob = await shrinkPhoto(file);
  const bucket = requireSupabase().storage.from('school-logos');
  const path = `${schoolId}/site-${crypto.randomUUID()}.jpg`;
  const { error } = await bucket.upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw error;
  return bucket.getPublicUrl(path).data.publicUrl;
}
