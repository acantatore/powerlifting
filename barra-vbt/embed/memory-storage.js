/* BARRA VBT — storage de sólo memoria para el modo embed (issue #1).
   Reemplaza window.localStorage antes de cargar app.js/vbt.js: nada de lo que
   el embed lee o escribe toca el historial standalone del mismo origen.
   Se carga como primer <script> de embed/index.html. */
(function (root) {
  'use strict';

  function createMemoryStorage() {
    const mem = new Map();
    return {
      get length() { return mem.size; },
      key: i => (Array.from(mem.keys())[i] !== undefined ? Array.from(mem.keys())[i] : null),
      getItem: k => (mem.has(String(k)) ? mem.get(String(k)) : null),
      setItem: (k, v) => { mem.set(String(k), String(v)); },
      removeItem: k => { mem.delete(String(k)); },
      clear: () => mem.clear()
    };
  }

  /* Instala el adapter en window si existe (navegador) y devuelve el storage. */
  function installMemoryStorage(rootObj) {
    const store = createMemoryStorage();
    if (rootObj && 'window' in rootObj) {
      try {
        Object.defineProperty(rootObj.window, 'localStorage', {
          configurable: true,
          value: store
        });
      } catch (e) { /* entorno sin window real: sólo se usa el objeto devuelto */ }
    }
    return store;
  }

  root.BARRA_MEMORY_STORAGE = { createMemoryStorage, installMemoryStorage };
})(typeof self !== 'undefined' ? self : this);