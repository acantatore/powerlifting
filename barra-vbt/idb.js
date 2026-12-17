/* BARRA VBT — adaptador IndexedDB para sesiones (issue #3). Store versionado y
   transaccional, compartido con el flujo offline de #2. Expone BARRA_IDB.open()
   que resuelve un adaptador {put,get,all,where} usado por BARRA_SESSIONS. */
(function (g) {
  'use strict';

  const DB_NAME = 'barra-vbt';
  const STORES = ['sessions', 'blocks', 'sets', 'reps', 'tomb'];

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
          },
          remove(store, id) {
            return new Promise((res, rej) => {
              const t = tx('readwrite', [store]);
              t.objectStore(store).delete(id);
              t.oncomplete = () => res(true);
              t.onerror = () => rej(t.error);
              t.onabort = () => rej(t.error || new Error('abort'));
            });
          },
          /* ops: [{store,obj}] o [{del:store,id}] en UNA transacción multi-store;
             resuelve sólo al completarse toda la transacción (atómico). */
          tx(ops) {
            return new Promise((res, rej) => {
              const names = [...new Set(ops.map(o => o.store || o.del))];
              const t = tx('readwrite', names);
              for (const o of ops) {
                const os = t.objectStore(o.store || o.del);
                if (o.obj != null) os.put(o.obj); else os.delete(o.id);
              }
              t.oncomplete = () => res(true);
              t.onerror = () => rej(t.error);
              t.onabort = () => rej(t.error || new Error('abort'));
            });
          },
          /* Serialización POR DATOS (no por adaptador): corre fn(api) dentro de
             UNA tx readwrite sobre todos los stores indicados. IndexedDB serializa
             entre sí las tx readwrite que tocan los mismos stores, AUNQUE sean de
             conexiones/pestañas distintas; así dos adaptadores sobre los mismos
             datos no se pisan. api da lecturas/escrituras ligadas a ESA tx: las
             lecturas dependientes y sus escrituras ven el mismo snapshot y nada
             intermedio (p.ej. un borrado concurrente) puede colarse entre ambas.
             fn puede ser async; se resuelve con su valor al completarse la tx. */
          runTx(names, fn) {
            return new Promise((res, rej) => {
              const t = tx('readwrite', names);
              const bind = store => t.objectStore(store);
              const api = {
                get: (store, id) => new Promise((r2, j2) => {
                  const q = bind(store).get(id);
                  q.onsuccess = () => r2(q.result); q.onerror = () => j2(q.error);
                }),
                all: store => new Promise((r2, j2) => {
                  const q = bind(store).getAll();
                  q.onsuccess = () => r2(q.result || []); q.onerror = () => j2(q.error);
                }),
                where: (store, index, value) => new Promise((r2, j2) => {
                  const q = bind(store).index(index).getAll(value);
                  q.onsuccess = () => r2(q.result || []); q.onerror = () => j2(q.error);
                }),
                put: (store, obj) => bind(store).put(obj),
                remove: (store, id) => bind(store).delete(id)
              };
              let outcome; /* {value} si fn terminó bien, {error} si lanzó */
              Promise.resolve(fn(api)).then(
                value => { outcome = { value }; },
                error => { outcome = { error }; try { t.abort(); } catch (_) {} }
              );
              t.oncomplete = () => res(outcome && outcome.value);
              t.onerror = () => rej(t.error);
              t.onabort = () => rej((outcome && outcome.error) || t.error || new Error('abort'));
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