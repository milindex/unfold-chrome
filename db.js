console.log('##%UNFOLD loaded: db.js');
  // ─── IndexedDB Layer ──────────────────────────────────────────────────────

  let _dbInstance = null;

  function getDB() {
    if (_dbInstance) return Promise.resolve(_dbInstance);
    return new Promise((resolve, reject) => {
      const idb = typeof indexedDB !== 'undefined' ? indexedDB : globalThis.indexedDB;
      if (!idb) { resolve(null); return; }
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onerror = () => { resolve(null); };
      req.onsuccess = () => { _dbInstance = req.result; resolve(_dbInstance); };
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, { keyPath: "key" });
        }
      };
    });
  }

  async function dbGet(key) {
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

  async function dbSet(key, value) {
    try {
      const db = await getDB();
      if (!db) return;
      const tx = db.transaction(DB_STORE, "readwrite");
      const store = tx.objectStore(DB_STORE);
      store.put({ key, value });
    } catch { /* ignore */ }
  }

  async function dbDelete(key) {
    try {
      const db = await getDB();
      if (!db) return;
      const tx = db.transaction(DB_STORE, "readwrite");
      const store = tx.objectStore(DB_STORE);
      store.delete(key);
    } catch { /* ignore */ }
  }

  async function dbClear() {
    try {
      const db = await getDB();
      if (!db) return;
      const tx = db.transaction(DB_STORE, "readwrite");
      const store = tx.objectStore(DB_STORE);
      store.clear();
    } catch { /* ignore */ }
  }

  async function dbCount() {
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