/* BARRA VBT — respaldo y restauración versionada de perfiles.
   Solo toca localStorage; no depende del DOM ni de la red, así que los tests
   lo cargan con un localStorage simulado. Prefix vigente: barra.2.* */
(function (root) {
  'use strict';

  const PREFIX = 'barra.2.';
  const FORMAT = 'barra-backup';
  const VERSION = 1;

  function exportBackup() {
    const out = { format: FORMAT, version: VERSION, exported: new Date().toISOString(), entries: {} };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(PREFIX) === 0) out.entries[k] = localStorage.getItem(k);
    }
    return JSON.stringify(out, null, 2);
  }

  /* Valida antes de escribir. Si hay claves existentes y no se fuerza, reporta
     el conflicto sin tocar nada. */
  function importBackup(text, opts) {
    opts = opts || {};
    let data;
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'JSON inválido' }; }
    if (!data || data.format !== FORMAT || !data.entries || typeof data.entries !== 'object') {
      return { ok: false, error: 'Formato no reconocido' };
    }
    for (const k in data.entries) {
      if (typeof data.entries[k] !== 'string') return { ok: false, error: 'Entrada inválida: ' + k };
      let p; try { p = JSON.parse(data.entries[k]); } catch (e) { p = null; }
      if (p && typeof p === 'object' && !Array.isArray(p.entries)) return { ok: false, error: 'Perfil inválido: ' + k };
    }
    const keys = Object.keys(data.entries);
    const conflicts = keys.filter(k => localStorage.getItem(k) !== null);
    if (conflicts.length && !opts.force) return { ok: false, conflict: true, keys: conflicts };
    for (const k in data.entries) localStorage.setItem(k, data.entries[k]);
    return { ok: true, restored: keys.length };
  }

  /* barra.2.* es el formato vigente: la migración es idempotente y no destruye
     datos. Si el formato cambia, se versiona acá antes de borrar lo viejo. */
  function migrate() { return true; }

  root.VBT = root.VBT || {};
  root.VBT.backupPrefix = PREFIX;
  root.VBT.exportBackup = exportBackup;
  root.VBT.importBackup = importBackup;
  root.VBT.migrate = migrate;
})(typeof self !== 'undefined' ? self : globalThis);