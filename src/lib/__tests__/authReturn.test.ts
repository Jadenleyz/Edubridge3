import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../../../api/auth-return.js';
import { authReturnUrl } from '../school';

async function open(to: string, answer: unknown = true, ok = true) {
  const fetchMock = vi.fn(async () => ({ ok, json: async () => answer }));
  vi.stubGlobal('fetch', fetchMock);
  const headers: Record<string, string> = {};
  const res = {
    code: 0,
    setHeader: (k: string, v: string) => void (headers[k] = v),
    status(code: number) {
      this.code = code;
      return this;
    },
    send: () => undefined,
    end: () => undefined,
  };
  await handler({ url: `/api/auth-return?to=${encodeURIComponent(to)}` }, res);
  return { code: res.code, location: headers.Location, asked: fetchMock.mock.calls.length };
}

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'key');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('auth return address', () => {
  it('sends someone on to an approved school', async () => {
    expect(await open('School-A.vercel.app')).toMatchObject({ code: 302, location: 'https://school-a.vercel.app/' });
  });

  it('never redirects to an address that is not approved, or when the check fails', async () => {
    for (const r of [await open('evil.example', false), await open('a.example', true, false), await open('a.example', 'true')]) {
      expect(r).toMatchObject({ code: 400, location: undefined });
    }
  });

  it('refuses anything that is not a plain host name without asking', async () => {
    for (const to of ['', 'evil.com/x', 'a.com@evil.com', 'a.com:8080', '//evil.com', 'a.com#x', 'localhost', 'a.com\r\nX: y']) {
      expect(await open(to)).toMatchObject({ code: 400, location: undefined, asked: 0 });
    }
  });

  it('is used by real school sites only', () => {
    expect(authReturnUrl('https://school-a.vercel.app')).toBe(
      'https://edubridge-murex.vercel.app/api/auth-return?to=school-a.vercel.app'
    );
    expect(authReturnUrl('http://localhost:3000')).toBe('http://localhost:3000');
  });
});
