/** The last answer to each question the app asked, kept on this device for when there is no internet. */
export interface StoredRead {
  key: string;
  body: string;
  status: number;
  contentType: string;
  contentRange: string | null;
  at: number;
}

const DB_NAME = 'edubridge-offline';
const STORE = 'reads';
const MAX_AGE_MS = 30 * 86_400_000;
const MAX_ENTRIES = 1000;
const MAX_BODY = 4_000_000;

let opening: Promise<IDBDatabase | null> | null = null;
/** Goes up when everything is wiped, so an answer that was still on its way is not kept after that. */
let generation = 0;
export const storeGeneration = () => generation;

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('at', 'at');
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => req.result.close();
        req.result.onclose = () => {
          opening = null;
        };
        resolve(req.result);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => resolve(undefined);
      tx.onabort = () => resolve(undefined);
    } catch {
      opening = null;
      resolve(undefined);
    }
  });
}

export async function readStored(key: string): Promise<StoredRead | null> {
  const row = await run<StoredRead>('readonly', (s) => s.get(key) as IDBRequest<StoredRead>);
  return row && Date.now() - row.at < MAX_AGE_MS ? row : null;
}

export async function writeStored(row: StoredRead, startedIn: number): Promise<void> {
  if (row.body.length > MAX_BODY) return;
  await open();
  if (startedIn !== generation) return;
  await run('readwrite', (s) => void s.put(row));
}

/** Called when someone signs out, so the next person on a shared device finds nothing. */
export async function clearStored(): Promise<void> {
  generation += 1;
  await run('readwrite', (s) => void s.clear());
}

export async function pruneStored(): Promise<void> {
  const keys = ((await run('readonly', (s) => s.index('at').getAllKeys())) as IDBValidKey[] | undefined) || [];
  const old = (await run('readonly', (s) => s.index('at').getAllKeys(IDBKeyRange.upperBound(Date.now() - MAX_AGE_MS)))) as
    | IDBValidKey[]
    | undefined;
  const drop = new Set([...(old || []), ...keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))]);
  if (drop.size > 0) await run('readwrite', (s) => drop.forEach((k) => void s.delete(k)));
}
