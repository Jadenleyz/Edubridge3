import { getCached, setCached } from './cache';
import { requireSupabase } from './supabase';

const BUCKET = 'student-avatars';
const LINK_SECONDS = 60 * 60;
// Stop reusing a link well before it expires.
const REUSE_MS = 45 * 60 * 1000;
const MAX_PER_REQUEST = 100;

/** Storage path of a student photo, or null for any other image address. */
export function studentPhotoPath(src?: string | null): string | null {
  const match = src?.match(/\/storage\/v1\/object\/(?:public|sign)\/student-avatars\/([^?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

const cacheKeyFor = (path: string) => `student-photo:${path}`;

/** A link that is still good to use, without asking the server. */
export function cachedPhotoLink(path: string): string | null {
  const entry = getCached<string>(cacheKeyFor(path), REUSE_MS);
  return entry.hit && !entry.stale ? entry.data ?? null : null;
}

type Resolve = (url: string | null) => void;
let waiting = new Map<string, Resolve[]>();

async function flush() {
  const batch = waiting;
  waiting = new Map();
  const paths = [...batch.keys()];
  for (let i = 0; i < paths.length; i += MAX_PER_REQUEST) {
    const chunk = paths.slice(i, i + MAX_PER_REQUEST);
    const links = new Map<string, string>();
    try {
      const { data } = await requireSupabase().storage.from(BUCKET).createSignedUrls(chunk, LINK_SECONDS);
      for (const row of data || []) {
        if (row.path && row.signedUrl && !row.error) links.set(row.path, row.signedUrl);
      }
    } catch {
      // Photos are optional: the initials show instead.
    }
    for (const path of chunk) {
      const url = links.get(path) ?? null;
      if (url) setCached(cacheKeyFor(path), url);
      batch.get(path)?.forEach((resolve) => resolve(url));
    }
  }
}

/** Temporary link to a private photo. Photos asked for together share one request. */
export function photoLink(path: string): Promise<string | null> {
  const ready = cachedPhotoLink(path);
  if (ready) return Promise.resolve(ready);
  return new Promise((resolve) => {
    if (waiting.size === 0) setTimeout(() => void flush(), 0);
    waiting.set(path, [...(waiting.get(path) || []), resolve]);
  });
}
