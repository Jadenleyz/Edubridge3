import { isOffline, noteMissing, noteOffline, noteOnline, noteSlow } from './net';
import { readStored, storeGeneration, writeStored, type StoredRead } from './readStore';

/** `error.code` of a request that failed because there is no internet. */
export const OFFLINE_CODE = 'OFFLINE';
/** `statusText` of an answer that came from this device and not from the database. */
export const SAVED_COPY = 'Saved copy';
/** Add with `.setHeader()` to refuse a kept copy. Never leaves the device. */
export const LIVE_HEADER = 'x-edubridge-live';

const SLOW_READ_MS = 8_000;
const READ_TIMEOUT_MS = 30_000;
const SHEET_SAVE_TIMEOUT_MS = 20_000;

/** Questions asked with POST that change nothing. */
const READ_RPC = /\/rest\/v1\/rpc\/(get_school_bootstrap_status|get_my_school_subscription|is_platform_admin|message_contacts)$/;
/** Never kept on a device. */
const PRIVATE = /\/rest\/v1\/(platform_|parent_invitation|school_payment_settings|push_subscriptions|subscription_|school_subscriptions)/;
/** Attendance and score sheets: these can be kept and sent later, so do not wait long for them. */
const SHEET = /\/rest\/v1\/(attendance|student_scores)(\?|$)/;

export const isOfflineError = (err: unknown): boolean =>
  (err as { code?: string } | null)?.code === OFFLINE_CODE ||
  /failed to fetch|networkerror|load failed/i.test((err as { message?: string } | null)?.message || '');

/** Who is asking, read from their sign-in token. The public key has no `sub`. */
function askedBy(headers: Headers): string | null {
  const token = headers.get('authorization')?.split('.')[1];
  if (!token) return null;
  try {
    return (JSON.parse(atob(token.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string }).sub || null;
  } catch {
    return null;
  }
}

export function storeKey(method: string, url: string, headers: Headers, body: unknown): string | null {
  const { pathname, search } = new URL(url);
  const isRead = method === 'GET' || method === 'HEAD' || READ_RPC.test(pathname);
  if (!isRead || !pathname.includes('/rest/v1/') || PRIVATE.test(pathname)) return null;
  const who = askedBy(headers);
  if (!who && !pathname.endsWith('/get_school_bootstrap_status')) return null;
  return [who || 'visitor', method, pathname + search, headers.get('accept') || '', headers.get('prefer') || '', typeof body === 'string' ? body : ''].join(' ');
}

const fromStore = (row: StoredRead) =>
  new Response(row.body || null, {
    status: row.status === 204 ? 200 : row.status,
    statusText: SAVED_COPY,
    headers: { 'content-type': row.contentType, ...(row.contentRange ? { 'content-range': row.contentRange } : {}) },
  });

/** An ordinary error answer, so the database client does not keep retrying. */
const noInternet = (message: string) =>
  new Response(JSON.stringify({ message, code: OFFLINE_CODE, details: null, hint: null }), {
    status: 599,
    headers: { 'content-type': 'application/json' },
  });

const NOT_SENT = 'No internet. Connect and try again.';
const MAYBE_SENT = 'The internet dropped. Check if this was saved before you try again.';

async function timedFetch(input: RequestInfo | URL, init: RequestInit, ms?: number): Promise<Response> {
  if (!ms) return fetch(input, init);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ms);
  const stop = () => controller.abort();
  if (init.signal?.aborted) stop();
  init.signal?.addEventListener('abort', stop);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) throw new TypeError('Failed to fetch (timed out)');
    throw err;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', stop);
  }
}

const wasCancelled = (err: unknown) => (err as { name?: string } | null)?.name === 'AbortError';

/** `fetch` for the database client. Reads fall back to the copy on this device. */
export const offlineFetch: typeof fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  const method = (init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
  const live = headers.has(LIVE_HEADER);
  headers.delete(LIVE_HEADER);
  const request = { ...init, headers };
  const isRest = url.includes('/rest/v1/');
  const noNetwork = typeof navigator !== 'undefined' && navigator.onLine === false;

  const key = isRest ? storeKey(method, url, headers, init.body) : null;

  if (!key) {
    if (noNetwork) {
      noteOffline();
      if (isRest) return noInternet(NOT_SENT);
      throw new TypeError('Failed to fetch');
    }
    try {
      const res = await timedFetch(input, request, SHEET.test(url) && method === 'POST' ? SHEET_SAVE_TIMEOUT_MS : undefined);
      noteOnline();
      return res;
    } catch (err) {
      if (wasCancelled(err)) throw err;
      noteOffline();
      if (isRest) return noInternet(method === 'GET' || method === 'HEAD' ? NOT_SENT : MAYBE_SENT);
      throw err;
    }
  }

  const useCopy = async (): Promise<Response> => {
    const row = live ? null : await readStored(key);
    if (row) return fromStore(row);
    // A day's attendance that was never opened is expected, and those pages handle it themselves.
    if (!live && !url.includes('attendance_date=')) noteMissing(true);
    return noInternet(NOT_SENT);
  };

  if (noNetwork) {
    noteOffline();
    return useCopy();
  }
  if (isOffline() && !live) {
    const row = await readStored(key);
    if (row) return fromStore(row);
  }

  const startedIn = storeGeneration();
  const fromNetwork = timedFetch(input, request, READ_TIMEOUT_MS).then((res) => {
    noteOnline();
    if (res.ok) {
      const copy = res.clone();
      void copy
        .text()
        .then((body) =>
          writeStored(
            {
              key,
              body,
              status: res.status,
              contentType: res.headers.get('content-type') || 'application/json',
              contentRange: res.headers.get('content-range'),
              at: Date.now(),
            },
            startedIn
          )
        )
        .catch(() => undefined);
    }
    return res;
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const first = live
      ? await fromNetwork
      : await Promise.race([
          fromNetwork,
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), SLOW_READ_MS);
          }),
        ]);
    if (first) {
      noteSlow(false);
      return first;
    }
    const row = await readStored(key);
    if (!row) return await fromNetwork;
    fromNetwork.catch(() => noteOffline());
    noteSlow(true);
    return fromStore(row);
  } catch (err) {
    if (wasCancelled(err)) throw err;
    noteOffline();
    return useCopy();
  } finally {
    clearTimeout(timer);
  }
};
