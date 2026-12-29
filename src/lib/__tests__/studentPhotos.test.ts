import { beforeEach, describe, expect, it, vi } from 'vitest';

const createSignedUrls = vi.fn();
vi.mock('../supabase', () => ({
  requireSupabase: () => ({ storage: { from: () => ({ createSignedUrls }) } }),
}));

import { clearAllCache } from '../cache';
import { photoLink, studentPhotoPath } from '../studentPhotos';

const signed = (path: string) => ({ path, signedUrl: `https://x/${path}?token=t`, error: null });

beforeEach(() => {
  clearAllCache();
  createSignedUrls.mockReset();
});

describe('studentPhotoPath', () => {
  it('finds the path in a stored photo address', () => {
    expect(studentPhotoPath('https://p.supabase.co/storage/v1/object/public/student-avatars/s1/a%20b.jpg')).toBe('s1/a b.jpg');
  });

  it('ignores logos, other images and empty values', () => {
    expect(studentPhotoPath('https://p.supabase.co/storage/v1/object/public/school-logos/s1/a.png')).toBeNull();
    expect(studentPhotoPath('https://example.com/a.png')).toBeNull();
    expect(studentPhotoPath(null)).toBeNull();
  });
});

describe('photoLink', () => {
  it('shares one request between photos asked for together, then reuses the links', async () => {
    createSignedUrls.mockImplementation(async (paths: string[]) => ({ data: paths.map(signed) }));
    const links = await Promise.all([photoLink('s/1.jpg'), photoLink('s/2.jpg'), photoLink('s/1.jpg')]);
    expect(links).toEqual(['https://x/s/1.jpg?token=t', 'https://x/s/2.jpg?token=t', 'https://x/s/1.jpg?token=t']);
    await photoLink('s/2.jpg');
    expect(createSignedUrls).toHaveBeenCalledTimes(1);
  });

  it('gives no link when access is refused or the request fails', async () => {
    createSignedUrls.mockResolvedValueOnce({ data: [{ path: 's/1.jpg', signedUrl: null, error: 'not found' }] });
    expect(await photoLink('s/1.jpg')).toBeNull();
    createSignedUrls.mockRejectedValueOnce(new Error('offline'));
    expect(await photoLink('s/1.jpg')).toBeNull();
  });
});
