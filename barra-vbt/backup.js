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
    if (data.version !== VERSION) return { ok: false, error: 'Versión de respaldo no soportada' };
    for (const k in data.entries) {
      if (k.indexOf(PREFIX) !== 0) return { ok: false, error: 'Clave fuera de BARRA: ' + k };
      if (typeof data.entries[k] !== 'string') return { ok: false, error: 'Entrada inválida: ' + k };
      let p; try { p = JSON.parse(data.entries[k]); } catch (e) { p = null; }
      /* El perfil serializado debe ser un objeto con entries array: 'not json',
         null o primitivos se rechazan antes de sobrescribir un perfil válido. */
      if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: 'Perfil inválido: ' + k };
      if (!Array.isArray(p.entries)) return { ok: false, error: 'Perfil inválido: ' + k };
      /* Cada registro debe tener kg y best numéricos finitos (vbt.js hace
         fmt(e.best) y model() destructura {kg,best}); los opcionales se
         validan cuando están presentes. */
      for (const e of p.entries) {
        if (!e || typeof e !== 'object' || Array.isArray(e)) return { ok: false, error: 'Registro inválido en ' + k };
        if (!Number.isFinite(e.kg) || !Number.isFinite(e.best)) return { ok: false, error: 'Registro sin kg/best numéricos en ' + k };
        /* n y loss exigidos numéricos finitos cuando están presentes. */
        for (const f of ['n', 'loss']) {
          if (e[f] !== undefined && !Number.isFinite(e[f])) return { ok: false, error: 'Campo ' + f + ' inválido en ' + k };
        }
        /* rpe es anulable: el productor (num('rpe')) escribe null en blanco. */
        if (e.rpe !== undefined && e.rpe !== null && !Number.isFinite(e.rpe)) return { ok: false, error: 'Campo rpe inválido en ' + k };
        /* n verdadero exige pérdida finita: profile() hace fmt(e.loss). */
        if (e.n && !Number.isFinite(e.loss)) return { ok: false, error: 'Registro con n pero sin loss en ' + k };
        if (e.date !== undefined && typeof e.date !== 'string') return { ok: false, error: 'Campo date inválido en ' + k };
      }
    }
    const keys = Object.keys(data.entries);
    const conflicts = keys.filter(k => localStorage.getItem(k) !== null);
    if (conflicts.length && !opts.force) return { ok: false, conflict: true, keys: conflicts };
    /* Escritura atómica: snapshot completo antes de escribir y rollback solo
       de las claves efectivamente escritas si algún setItem falla
       (p. ej. QuotaExceededError), sin tocar las no escritas. */
    const prev = {};
    for (const k of keys) prev[k] = localStorage.getItem(k);
    const written = [];
    try {
      for (const k of keys) { localStorage.setItem(k, data.entries[k]); written.push(k); }
    } catch (e) {
      /* deshacer en orden inverso: liberar espacio antes de reescribir las
         claves anteriores, para no rebasar la cuota al revertir. */
      for (let i = written.length - 1; i >= 0; i--) {
        const k = written[i];
        try { if (prev[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, prev[k]); } catch (e2) { /* mejor esfuerzo */ }
      }
      return { ok: false, error: 'No se pudo escribir el respaldo' };
    }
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