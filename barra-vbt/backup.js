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

  /* Valida el documento de perfiles SIN escribir nada: formato, versión,
     claves y contenido de cada perfil. Devuelve {ok:true, data} o
     {ok:false, error}. */
  function validateBackup(text) {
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
    return { ok: true, data };
  }

  /* Chequeo previo de perfiles: valida y reporta conflictos SIN tocar nada.
     Así pwa.js puede confirmar una sola vez antes de escribir ningún store. */
  function checkBackup(text) {
    const v = validateBackup(text);
    if (!v.ok) return v;
    const conflicts = Object.keys(v.data.entries).filter(k => localStorage.getItem(k) !== null);
    if (conflicts.length) return { ok: false, conflict: true, keys: conflicts };
    return { ok: true };
  }

  /* Valida antes de escribir. Si hay claves existentes y no se fuerza, reporta
     el conflicto sin tocar nada. */
  function importBackup(text, opts) {
    opts = opts || {};
    const v = validateBackup(text);
    if (!v.ok) return v;
    const data = v.data;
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

  /* Valida la sección de sesiones SIN escribir: estructura, IDs únicos,
     referencias y conflictos contra el store. Devuelve {ok:true, data} o
     {ok:false, error|conflict}. */
  async function validateSessions(text, store) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'JSON inválido' }; }
    if (!data || data.format !== FORMAT || data.version !== VERSION || !data.sessions) {
      return { ok: false, error: 'Sin sesiones en el respaldo' };
    }
    const s = data.sessions;
    const sessions = s.sessions || [], blocks = s.blocks || [], sets = s.sets || [], reps = s.reps || [];
    const uniq = (arr, name) => { const seen = new Set(); for (const x of arr) { if (!x || x.id == null) return 'entidad sin id en ' + name; if (seen.has(x.id)) return 'id duplicado en ' + name + ': ' + x.id; seen.add(x.id); } return null; };
    for (const [arr, name] of [[sessions, 'sessions'], [blocks, 'blocks'], [sets, 'sets'], [reps, 'reps']]) {
      const err = uniq(arr, name); if (err) return { ok: false, error: err };
    }
    const blockIds = new Set(blocks.map(b => b.id));
    const setIds = new Set(sets.map(x => x.id));
    const sessIds = new Set(sessions.map(x => x.id));
    for (const b of blocks) if (b.sessionId != null && !sessIds.has(b.sessionId)) return { ok: false, error: 'Bloque con sesión inexistente: ' + b.id };
    for (const x of sets) if (x.blockId != null && !blockIds.has(x.blockId)) return { ok: false, error: 'Set con bloque inexistente: ' + x.id };
    for (const r of reps) if (!setIds.has(r.setId)) return { ok: false, error: 'Rep con set inexistente: ' + r.id };
    /* Conflicto en cada entidad ya presente. */
    const conflicts = [];
    for (const [arr, name] of [[sessions, 'sessions'], [blocks, 'blocks'], [sets, 'sets'], [reps, 'reps']]) {
      for (const x of arr) { const cur = await store.get(name, x.id); if (cur) conflicts.push(name + ':' + x.id); }
    }
    if (conflicts.length) return { ok: false, conflict: true, keys: conflicts };
    /* Conflicto de sesión activa: el documento entrante trae una activa y el
       workspace ya tiene otra distinta -> quedarían dos activas al importar. */
    const incomingActive = sessions.filter(x => x.status === 'active');
    if (incomingActive.length && store.all) {
      const existing = await store.all('sessions');
      const clash = existing.some(x => x.status === 'active' && !incomingActive.some(i => i.id === x.id));
      if (clash) return { ok: false, conflict: true, keys: ['ACTIVE_SESSION'], code: 'ACTIVE_SESSION' };
    }
    return { ok: true, data };
  }

  /* Chequeo previo de sesiones: valida y reporta conflictos SIN tocar nada. */
  async function checkSessions(text, store) {
    const v = await validateSessions(text, store);
    return v.ok ? { ok: true } : v;
  }

  /* Restaura la sección de sesiones (v2) sobre un adaptador. Valida IDs únicos,
     campos requeridos y todas las referencias; detecta conflicto en CADA entidad;
     escribe todo en UNA transacción (atómico) y expone el fallo explícitamente. */
  async function restoreSessions(text, store, opts) {
    opts = opts || {};
    const v = await validateSessions(text, store);
    if (!v.ok && !v.conflict) return v; /* error de validación: no escribe */
    if (v.conflict && !opts.force) return v; /* conflicto sin forzar: no escribe */
    const data = v.data || JSON.parse(text);
    const s = data.sessions;
    const sessions = s.sessions || [], blocks = s.blocks || [], sets = s.sets || [], reps = s.reps || [];
    /* Escritura atómica en una sola transacción multi-store. */
    const ops = []
      .concat(sessions.map(x => ({ store: 'sessions', obj: x })))
      .concat(blocks.map(x => ({ store: 'blocks', obj: x })))
      .concat(sets.map(x => ({ store: 'sets', obj: x })))
      .concat(reps.map(x => ({ store: 'reps', obj: x })));
    /* Respaldo válido pero vacío (sin sesiones): no-op exitoso. Una tx de
       lectura/escritura con lista de stores vacía es inválida en IndexedDB. */
    if (!ops.length) return { ok: true, sessions: 0, blocks: 0, sets: 0, reps: 0 };
    /* Forzar: cerrar en la MISMA tx cualquier sesión activa existente que no
       esté en el documento entrante, para no dejar dos activas. */
    if (opts.force && store.all) {
      const incomingActive = new Set(sessions.filter(x => x.status === 'active').map(x => x.id));
      const existing = await store.all('sessions');
      for (const es of existing) {
        if (es.status === 'active' && !incomingActive.has(es.id)) {
          ops.push({ store: 'sessions', obj: Object.assign({}, es, { status: 'finished', finishedAt: new Date().toISOString() }) });
        }
      }
    }
    /* Reemplazo de un set: borrar sus reps obsoletas (las existentes que no
       vienen en el respaldo) para que las métricas coincidan con el backup. */
    const incomingRepIds = new Set(reps.map(r => r.id));
    for (const set of sets) {
      const old = await store.where('reps', 'setId', set.id);
      for (const o of old) if (!incomingRepIds.has(o.id)) ops.push({ del: 'reps', id: o.id });
    }
    try {
      if (store.tx) await store.tx(ops);
      else for (const o of ops) await store.put(o.store, o.obj);
    } catch (e) {
      return { ok: false, error: 'No se pudo escribir el respaldo de sesiones: ' + (e && e.message || 'fallo') };
    }
    return { ok: true, sessions: sessions.length, blocks: blocks.length, sets: sets.length, reps: reps.length };
  }

  root.VBT = root.VBT || {};
  root.VBT.backupPrefix = PREFIX;
  root.VBT.exportBackup = exportBackup;
  root.VBT.importBackup = importBackup;
  root.VBT.checkBackup = checkBackup;
  root.VBT.checkSessions = checkSessions;
  root.VBT.restoreSessions = restoreSessions;
  root.VBT.migrate = migrate;
})(typeof self !== 'undefined' ? self : globalThis);