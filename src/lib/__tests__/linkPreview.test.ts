import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore: plain JavaScript Vercel function
import handler from '../../../api/preview.js';

async function preview(school: Record<string, unknown> | null, url = '/api/preview?path=') {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ school }) })));
  let html = '';
  const res = {
    setHeader: () => res,
    status: () => res,
    send: (body: string) => {
      html = body;
    },
  };
  await handler({ url, headers: { host: 'itar.vercel.app' } }, res);
  return html;
}

describe('link previews', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('VITE_SCHOOL_NAME', '');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("uses the school's own name and a full image address", async () => {
    const html = await preview({ name: 'Itar International Academy' });
    expect(html).toContain('property="og:title" content="Itar International Academy"');
    expect(html).toContain('property="og:image" content="https://itar.vercel.app/api/icon?size=512');
  });

  it('never says Demo School when the school is not found', async () => {
    const html = await preview(null);
    expect(html).toContain('<title>School Portal</title>');
    expect(html).not.toContain('Demo School');
  });

  it('keeps the shared page address and its query', async () => {
    const html = await preview({ name: 'A' }, '/api/preview?path=about/team&ref=x');
    expect(html).toContain('property="og:url" content="https://itar.vercel.app/about/team?ref=x"');
  });

  it('escapes the school name', async () => {
    const html = await preview({ name: '"><script>x</script>' });
    expect(html).not.toContain('<script>');
  });
});
