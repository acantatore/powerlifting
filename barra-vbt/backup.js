/* BARRA VBT — respaldo y restauración versionada de perfiles.
   Solo toca localStorage; no depende del DOM ni de la red, así que los tests
   lo cargan con un localStorage simulado. Prefix vigente: barra.2.* */
(function (root) {
  'use strict';

  const PREFIX = 'barra.2.';
  const FORMAT = 'barra-backup';
  const VERSION = 2; /* v2 añade sesiones/blocks/sets/reps; v1 sigue siendo legible */

  function exportBackup(sessionsDoc) {
    const out = { format: FORMAT, version: VERSION, exported: new Date().toISOString(), entries: {} };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(PREFIX) === 0) out.entries[k] = localStorage.getItem(k);
    }
    if (sessionsDoc) {
      out.sessions = {
        /* Un documento de sesión única trae `session`; se normaliza a la colección. */
        sessions: sessionsDoc.sessions || (sessionsDoc.session ? [sessionsDoc.session] : []),
        blocks: sessionsDoc.blocks || [],
        sets: sessionsDoc.sets || [],
        reps: sessionsDoc.reps || []
      };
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
    if (data.version !== 1 && data.version !== VERSION) return { ok: false, error: 'Versión de respaldo no soportada' };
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

  /* Restaura la sección de sesiones (v2) sobre un adaptador de store. Valida
     referencias (bloque/set), aplica política de conflicto sobre sesiones ya
     existentes y escribe de forma atómica (rollback si algún put falla). */
  async function restoreSessions(text, store, opts) {
    opts = opts || {};
    let data;
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'JSON inválido' }; }
    if (!data || data.format !== FORMAT || data.version !== VERSION || !data.sessions) {
      return { ok: false, error: 'Sin sesiones en el respaldo' };
    }
    const st = root.BARRA_SESSIONS.createStore(store);
    const s = data.sessions;
    const sessions = s.sessions || [], blocks = s.blocks || [], sets = s.sets || [], reps = s.reps || [];
    /* Validación de integridad referencial antes de escribir nada. */
    const blockIds = new Set(blocks.map(b => b.id));
    const setIds = new Set(sets.map(x => x.id));
    for (const x of sets) if (x.blockId != null && !blockIds.has(x.blockId)) return { ok: false, error: 'Set con bloque inexistente: ' + x.id };
    for (const r of reps) if (!setIds.has(r.setId)) return { ok: false, error: 'Rep con set inexistente: ' + r.id };
    /* Política de conflicto: sesión ya presente y sin force -> conflicto. */
    const existing = [];
    for (const x of sessions) { const cur = await st.getSession(x.id); if (cur) existing.push(x.id); }
    if (existing.length && !opts.force) return { ok: false, conflict: true, keys: existing };
    /* Escritura atómica: snapshot y rollback de lo efectivamente escrito. */
    const written = [];
    try {
      for (const x of sessions) { await st.putSession(x); written.push(['sessions', x.id]); }
      for (const x of blocks) { await st.putBlock(x); written.push(['blocks', x.id]); }
      for (const x of sets) { await st.putSet(x); written.push(['sets', x.id]); }
      for (const x of reps) { await st.putRep(x); written.push(['reps', x.id]); }
    } catch (e) {
      for (let i = written.length - 1; i >= 0; i--) {
        const [storeName, id] = written[i];
        try { await store.remove ? store.remove(storeName, id) : null; } catch (e2) { /* mejor esfuerzo */ }
      }
      return { ok: false, error: 'No se pudo escribir el respaldo de sesiones' };
    }
    return { ok: true, sessions: sessions.length, blocks: blocks.length, sets: sets.length, reps: reps.length };
  }

  root.VBT = root.VBT || {};
  root.VBT.backupPrefix = PREFIX;
  root.VBT.exportBackup = exportBackup;
  root.VBT.importBackup = importBackup;
  root.VBT.restoreSessions = restoreSessions;
  root.VBT.migrate = migrate;
})(typeof self !== 'undefined' ? self : globalThis);