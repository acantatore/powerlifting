/* BARRA VBT — adaptador IndexedDB para sesiones (issue #3). Store versionado y
   transaccional, compartido con el flujo offline de #2. Expone BARRA_IDB.open()
   que resuelve un adaptador {put,get,all,where} usado por BARRA_SESSIONS. */
(function (g) {
  'use strict';

  const DB_NAME = 'barra-vbt';
  const STORES = ['sessions', 'blocks', 'sets', 'reps'];

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, BARRA_SESSIONS.SCHEMA_VERSION);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        STORES.forEach(name => {
          if (!db.objectStoreNames.contains(name)) {
            const st = db.createObjectStore(name, { keyPath: 'id' });
            if (name === 'reps') st.createIndex('setId', 'setId', { unique: false });
            if (name === 'sets') st.createIndex('blockId', 'blockId', { unique: false });
          }
        });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = (mode, names) => db.transaction(names, mode);
        const adapter = {
          /* put resuelve al completarse la TRANSACCIÓN (no al éxito del request),
             para que un error posterior no deje escritura a medias. */
          put(store, obj) {
            return new Promise((res, rej) => {
              const t = tx('readwrite', [store]);
              t.objectStore(store).put(obj);
              t.oncomplete = () => res(obj);
              t.onerror = () => rej(t.error);
              t.onabort = () => rej(t.error || new Error('abort'));
            });
          },
          /* varios objetos en una sola transacción: atómico entre ellos. */
          putMany(store, objs) {
            return new Promise((res, rej) => {
              const t = tx('readwrite', [store]);
              const os = t.objectStore(store);
              objs.forEach(o => os.put(o));
              t.oncomplete = () => res(objs);
              t.onerror = () => rej(t.error);
              t.onabort = () => rej(t.error || new Error('abort'));
            });
          },
          get(store, id) {
            return new Promise((res, rej) => {
              const r = tx('readonly', [store]).objectStore(store).get(id);
              r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
            });
          },
          all(store) {
            return new Promise((res, rej) => {
              const r = tx('readonly', [store]).objectStore(store).getAll();
              r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error);
            });
          },
          where(store, index, value) {
            return new Promise((res, rej) => {
              const r = tx('readonly', [store]).objectStore(store).index(index).getAll(value);
              r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error);
            });
          }
        };
        resolve(adapter);
      };
      req.onerror = () => reject(req.error);
    });
  }

  g.BARRA_IDB = { open, DB_NAME };
})(typeof self !== 'undefined' ? self : this);