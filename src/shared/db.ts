import { DB_NAME, DB_VERSION, DB_STORE } from "../shared/constants";

let _dbInstance: IDBDatabase | null = null;

function getDB(): Promise<IDBDatabase | null> {
  if (_dbInstance) return Promise.resolve(_dbInstance);
  return new Promise((resolve) => {
    const idb = typeof indexedDB !== "undefined" ? indexedDB : (globalThis as any).indexedDB;
    if (!idb) { resolve(null); return; }
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onerror = () => { resolve(null); };
    req.onsuccess = () => { _dbInstance = req.result; resolve(_dbInstance); };
    req.onupgradeneeded = (ev) => {
      const db = (ev.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: "key" });
      }
    };
  });
}

export async function dbGet<T = any>(key: string): Promise<T | null> {
  try {
    const db = await getDB();
    if (!db) return null;
    const tx = db.transaction(DB_STORE, "readonly");
    const store = tx.objectStore(DB_STORE);
    return new Promise((res) => {
      const req = store.get(key);
      req.onsuccess = () => res(req.result ? req.result.value : null);
      req.onerror = () => res(null);
    });
  } catch { return null; }
}

export async function dbSet(key: string, value: any): Promise<void> {
  try {
    const db = await getDB();
    if (!db) return;
    const tx = db.transaction(DB_STORE, "readwrite");
    const store = tx.objectStore(DB_STORE);
    store.put({ key, value });
  } catch { /* ignore */ }
}

export async function dbDelete(key: string): Promise<void> {
  try {
    const db = await getDB();
    if (!db) return;
    const tx = db.transaction(DB_STORE, "readwrite");
    const store = tx.objectStore(DB_STORE);
    store.delete(key);
  } catch { /* ignore */ }
}

export async function dbClear(): Promise<void> {
  try {
    const db = await getDB();
    if (!db) return;
    const tx = db.transaction(DB_STORE, "readwrite");
    const store = tx.objectStore(DB_STORE);
    store.clear();
  } catch { /* ignore */ }
}

export async function dbCount(): Promise<number> {
  try {
    const db = await getDB();
    if (!db) return 0;
    const tx = db.transaction(DB_STORE, "readonly");
    const store = tx.objectStore(DB_STORE);
    return new Promise((res) => {
      const req = store.count();
      req.onsuccess = () => res(req.result);
      req.onerror = () => res(0);
    });
  } catch { return 0; }
}

export async function dbAll(): Promise<Record<string, any>> {
  try {
    const db = await getDB();
    if (!db) return {};
    const tx = db.transaction(DB_STORE, "readonly");
    const store = tx.objectStore(DB_STORE);
    return new Promise((res) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const out: Record<string, any> = {};
        for (const item of req.result || []) out[item.key] = item.value;
        res(out);
      };
      req.onerror = () => res({});
    });
  } catch { return {}; }
}

export async function dbRestoreAll(entries: Record<string, any>): Promise<void> {
  try {
    const db = await getDB();
    if (!db) return;
    const tx = db.transaction(DB_STORE, "readwrite");
    const store = tx.objectStore(DB_STORE);
    for (const [key, value] of Object.entries(entries)) {
      store.put({ key, value });
    }
  } catch { /* ignore */ }
}
