/* BARRA VBT — respaldo y restauración versionada de perfiles.
   Solo toca localStorage; no depende del DOM ni de la red, así que los tests
   lo cargan con un localStorage simulado. Prefix vigente: barra.2.* */
(function (root) {
  'use strict';
  const translate = globalThis.BARRA_I18N?.t ?? (value => value);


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
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: translate('JSON inválido') }; }
    if (!data || data.format !== FORMAT || !data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries)) {
      return { ok: false, error: translate('Formato no reconocido') };
    }
    if (data.version !== 1 && data.version !== VERSION) return { ok: false, error: translate('Versión de respaldo no soportada') };
    for (const k in data.entries) {
      if (k.indexOf(PREFIX) !== 0) return { ok: false, error: translate('Clave fuera de BARRA: ') + k };
      if (typeof data.entries[k] !== 'string') return { ok: false, error: translate('Entrada inválida: ') + k };
      let p; try { p = JSON.parse(data.entries[k]); } catch (e) { p = null; }
      /* El perfil serializado debe ser un objeto con entries array: 'not json',
         null o primitivos se rechazan antes de sobrescribir un perfil válido. */
      if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: translate('Perfil inválido: ') + k };
      if (!Array.isArray(p.entries)) return { ok: false, error: translate('Perfil inválido: ') + k };
      /* Cada registro debe tener kg y best numéricos finitos (vbt.js hace
         fmt(e.best) y model() destructura {kg,best}); los opcionales se
         validan cuando están presentes. */
      for (const e of p.entries) {
        if (!e || typeof e !== 'object' || Array.isArray(e)) return { ok: false, error: translate('Registro inválido en ') + k };
        // A session-linked set with every rep excluded has no speed or loss.
        const excluded = e.n === 0 && e.best === null && e.loss === null && typeof e.revId === 'string' && e.revId.length > 0;
        if (!Number.isFinite(e.kg) || (!excluded && !Number.isFinite(e.best))) return { ok: false, error: translate('Registro sin kg/best numéricos en ') + k };
        /* n y loss exigidos numéricos finitos cuando están presentes. */
        for (const f of ['n', 'loss']) {
          if (e[f] !== undefined && !Number.isFinite(e[f]) && !(excluded && f === 'loss')) return { ok: false, error: translate('Campo ') + f + translate(' inválido en ') + k };
        }
        /* rpe es anulable: el productor (num('rpe')) escribe null en blanco. */
        if (e.rpe !== undefined && e.rpe !== null && !Number.isFinite(e.rpe)) return { ok: false, error: translate('Campo rpe inválido en ') + k };
        /* n verdadero exige pérdida finita: profile() hace fmt(e.loss). */
        if (e.n && !Number.isFinite(e.loss)) return { ok: false, error: translate('Registro con n pero sin loss en ') + k };
        if (e.date !== undefined && typeof e.date !== 'string') return { ok: false, error: translate('Campo date inválido en ') + k };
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
      /* Deshacer bajo cuota limitada: primero liberar las entradas NUEVAS
         (sin valor previo), que es lo que libera espacio; después restaurar
         las originales en orden inverso y VERIFICAR cada escritura leyendo
         de nuevo. Lo que no se recupera se reporta honestamente en vez de
         prometer un rollback total. */
      const failed = [];
      for (const k of written) {
        if (prev[k] !== null) continue;
        try { localStorage.removeItem(k); if (localStorage.getItem(k) !== null) failed.push(k); } catch (e2) { failed.push(k); }
      }
      for (let i = written.length - 1; i >= 0; i--) {
        const k = written[i];
        if (prev[k] === null) continue;
        try { localStorage.setItem(k, prev[k]); if (localStorage.getItem(k) !== prev[k]) failed.push(k); } catch (e2) { failed.push(k); }
      }
      return { ok: false, error: translate('No se pudo escribir el respaldo') + (failed.length ? translate('; recuperación incompleta en: ') + failed.join(', ') : '') };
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
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: translate('JSON inválido') }; }
    if (!data || data.format !== FORMAT || data.version !== VERSION || !data.sessions) {
      return { ok: false, error: translate('Sin sesiones en el respaldo') };
    }
    const {sessions, blocks, sets, reps} = data.sessions;
    const collections = {sessions, blocks, sets, reps};
    for (const [name, rows] of Object.entries(collections)) {
      if (!Array.isArray(rows)) return {ok: false, error: translate('Colección inválida: ') + name};
      const seen = new Set();
      for (const row of rows) {
        if (typeof row?.id !== 'string' || !row.id.trim()) return {ok: false, error: translate('Entidad sin id en ') + name};
        if (seen.has(row.id)) return {ok: false, error: translate('ID duplicado en ') + name + ': ' + row.id};
        seen.add(row.id);
      }
    }
    const blockSession = new Map(blocks.map(b => [b.id, b.sessionId]));
    const setIds = new Set(sets.map(x => x.id));
    const sessIds = new Set(sessions.map(x => x.id));
    for (const b of blocks) if (!sessIds.has(b.sessionId)) return { ok: false, error: translate('Bloque con sesión inexistente: ') + b.id };
    for (const x of sets) {
      if (x.blockId != null && !blockSession.has(x.blockId)) return { ok: false, error: translate('Set con bloque inexistente: ') + x.id };
      if (x.sessionId != null && (!sessIds.has(x.sessionId) || (x.blockId != null && blockSession.get(x.blockId) !== x.sessionId))) {
        return { ok: false, error: translate('Sesión incorrecta para la serie: ') + x.id };
      }
    }
    for (const r of reps) if (!setIds.has(r.setId)) return { ok: false, error: translate('Rep con set inexistente: ') + r.id };
    /* Un conflicto nunca debe ocultar un documento inválido, incluso con force. */
    const incomingActive = sessions.filter(x => x.status === 'active');
    if (incomingActive.length > 1) return { ok: false, error: translate('El respaldo trae más de una sesión activa') };
    const conflicts = [];
    for (const [name, rows] of Object.entries(collections)) {
      for (const x of rows) { const cur = await store.get(name, x.id); if (cur) conflicts.push(name + ':' + x.id); }
    }
    if (conflicts.length) return { ok: false, conflict: true, keys: conflicts };
    /* Conflicto de sesión activa: el documento entrante trae una activa y el
       workspace ya tiene otra distinta -> quedarían dos activas al importar. */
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

  /* Serializa restauraciones concurrentes (p. ej. dos pestañas o doble click):
     validación, cálculo de cierres y tx ocurren bajo un mismo lock, para que
     dos restores no se pisen ni dejen dos activas (idem createSession). */
  let _restoreChain = Promise.resolve();
  async function restoreSessions(text, store, opts) {
    const prev = _restoreChain;
    let release;
    _restoreChain = new Promise(res => { release = res; });
    await prev;
    try {
      if (store.runTx) {
        // La validación final y la escritura comparten instantánea entre pestañas.
        return await store.runTx(['sessions', 'blocks', 'sets', 'reps'], api => _restoreSessions(text, api, opts));
      }
      return await _restoreSessions(text, store, opts);
    } catch (e) {
      return { ok: false, error: translate('No se pudo escribir el respaldo de sesiones: ') + (e && e.message || translate('fallo')) };
    } finally { release(); }
  }
  /* Restaura la sección de sesiones (v2) sobre un adaptador. Valida IDs únicos,
     campos requeridos y todas las referencias; detecta conflicto en CADA entidad;
     escribe todo en UNA transacción (atómico) y expone el fallo explícitamente. */
  async function _restoreSessions(text, store, opts) {
    opts = opts || {};
    const v = await validateSessions(text, store);
    if (!v.ok && !v.conflict) return v; /* error de validación: no escribe */
    if (v.conflict && !opts.force) return v; /* conflicto sin forzar: no escribe */
    const data = v.data || JSON.parse(text);
    const s = data.sessions;
    const sessions = s.sessions || [], blocks = s.blocks || [], sets = s.sets || [], reps = s.reps || [];
    /* Escritura atómica en una sola transacción multi-store. */
    const blockSession = new Map(blocks.map(b => [b.id, b.sessionId]));
    const ops = []
      .concat(sessions.map(x => ({ store: 'sessions', obj: x })))
      .concat(blocks.map(x => ({ store: 'blocks', obj: x })))
      .concat(sets.map(x => ({ store: 'sets', obj: x.blockId && !x.sessionId ? { ...x, sessionId: blockSession.get(x.blockId) } : x })))
      .concat(reps.map(x => ({ store: 'reps', obj: x })));
    /* Marcador de commit en LA MISMA tx que las entidades restauradas: si la
       tx commitea, el marcador quedó durable junto con los datos; si falla,
       no existe y el arranque revierte los perfiles. Antes se escribía en UNA
       tx separada y una muerte entre ambas escrituras dejaba el journal sin
       marcador: el arranque reversaba perfiles ya restaurados (QA 6383214283).
       setId null -> no ensucia exportaciones (exportAll filtra por setId) ni
       índices; viaja DESPUÉS de validar, así que validateSessions no lo ve. */
    if (opts.marker) {
      ops.push({ store: 'reps', obj: { id: opts.marker.id, setId: null, seq: 0, commit: true, at: opts.marker.at } });
    }
    /* Respaldo válido pero vacío (sin sesiones): no-op exitoso. Una tx de
       lectura/escritura con lista de stores vacía es inválida en IndexedDB. */
    if (!ops.length) return { ok: true, sessions: 0, blocks: 0, sets: 0, reps: 0 };
    const existing = store.all ? await store.all('sessions') : [];
    /* Forzar: cerrar en la MISMA tx sólo las activas existentes que el
       documento NO reemplace. Si la misma sesión viene en el doc (active o
       finished), manda el put entrante: no se pisa su título/finish con datos
       viejos ni con la hora actual. */
    const incomingIds = new Set(sessions.map(x => x.id));
    /* Cerrar una activa NO relacionada SÓLO cuando una entrante activa la
       reemplaza de verdad: si el respaldo trae sólo sesiones finished, las
       activas ajenas quedan intactas (antes se cerraban en silencio ante
       cualquier conflicto con force). El cierre viaja en la MISMA tx que el
       put entrante, así que sólo queda confirmado si la escritura completa
       commitea; si la tx falla, no se cerró nada. */
    const incomingActive = sessions.filter(x => x.status === 'active');
    const closes = opts.force && incomingActive.length
      ? existing
          .filter(es => es.status === 'active' && !incomingIds.has(es.id))
          .map(es => Object.assign({}, es, { status: 'finished', finishedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }))
      : [];
    for (const c of closes) ops.push({ store: 'sessions', obj: c });
    /* Reemplazo de un set: borrar sus reps obsoletas (las existentes que no
       vienen en el respaldo) para que las métricas coincidan con el backup. */
    const incomingRepIds = new Set(reps.map(r => r.id));
    for (const set of sets) {
      const old = await store.where('reps', 'setId', set.id);
      for (const o of old) if (!incomingRepIds.has(o.id)) ops.push({ del: 'reps', id: o.id });
    }
    /* Validar el workspace RESULTANTE antes de aplicar: como máximo una sesión
       activa. El documento manda sobre el registro existente; las activas en
       conflicto genuino se cierran arriba. */
    const result = new Map();
    for (const es of existing) result.set(es.id, es);
    for (const x of sessions) result.set(x.id, x);
    for (const c of closes) result.set(c.id, c);
    const actives = [...result.values()].filter(x => x.status === 'active');
    if (actives.length > 1) return { ok: false, error: translate('El workspace resultante tendría ') + actives.length + translate(' sesiones activas') };
    if (store.tx) await store.tx(ops);
    else for (const o of ops) {
      if (o.del) await store.remove(o.del, o.id);
      else await store.put(o.store, o.obj);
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
