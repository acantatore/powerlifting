/* BARRA VBT — sesiones de entrenamiento (issue #3). Lógica pura sobre entidades
   (sesión, bloque, set, repetición) + un store con adaptador inyectable, para
   testear en Node con un store en memoria y en el navegador con IndexedDB.

   Contratos del issue:
   - ID estable independiente de fecha/título; una sesión activa por workspace.
   - volumen = suma(carga × reps incluidas); métricas VBT reusadas.
   - comparar por lift+variación+vista+carga; nunca mezclar pérdida entre sets.
   - migración idempotente de perfiles barra.2.* como registros sin asignar.
   - nada de videos/audio/rutas por defecto. */
(function (g) {
  'use strict';
  const translate = globalThis.BARRA_I18N?.t ?? (value => value);


  const SCHEMA_VERSION = 2;

  let seq = 0;
  const newId = p => (p || 'id') + '-' + Date.now().toString(36) + '-' + (seq++).toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const now = () => new Date().toISOString();
  const optionalText = value => typeof value === 'string' && value.trim() || null;
  function localDate(d) {
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }
  const sessionOp = (s, patch = {}) => ({ store: 'sessions', obj: { ...s, ...patch, updatedAt: now() } });
  const closeOp = s => sessionOp(s, { status: 'finished', finishedAt: now() });

  /* --- volumen y resúmenes --- */
  const includedReps = reps => (reps || []).filter(r => r.included !== false);
  function volumeOfSet(set, reps) {
    const kg = typeof set.loadKg === 'number' ? set.loadKg : 0;
    if (set.analysisStatus === 'legacy' && set.sessionId && !reps?.length && Number.isInteger(set.n)) return kg * set.n;
    return kg * includedReps(reps).length;
  }
  function sessionVolume(blocks, sets, reps) {
    const byBlock = {};
    (blocks || []).forEach(b => { byBlock[b.id] = b; });
    return (sets || []).reduce((acc, s) => acc + volumeOfSet(s, reps ? reps.filter(r => r.setId === s.id) : []), 0);
  }
  function summarizeSet(set, reps) {
    const inc = includedReps(reps);
    const means = inc.map(r => r.meanMs).filter(v => typeof v === 'number');
    const best = means.length ? Math.max(...means) : null;
    const peak = inc.map(r => r.peakMs).filter(v => typeof v === 'number');
    /* Fallback legacy: sólo para registros que SON summary-only (sin reps y
       sin datos en vivo, p. ej. la migración barra.2.*). Un set con reps
       todas excluidas NO debe resucitar métricas stale: cae al recálculo
       desde las reps incluidas (acá, ninguna). */
    const summaryOnly = !reps || reps.length === 0;
    if (summaryOnly && set && typeof set.bestMeanMs === 'number') {
      return {
        bestMeanMs: set.bestMeanMs,
        peakMs: null,
        finalLossPct: typeof set.lossPct === 'number' ? set.lossPct : null,
        targetAttainment: null,
        includedReps: typeof set.n === 'number' ? set.n : 0
      };
    }
    /* Pérdida final recalculada desde las reps incluidas (mejor parcial en curso),
       como en el analizador; no se fía del lossPct precomputado de una rep fuera. */
    let finalLoss = null;
    if (inc.length) {
      /* Orden por seq numérico: el orden del índice/insert no garantiza que la
         rep 10 venga después de la 1; sin orden, la pérdida final sale mal. */
      const ordered = inc.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0));
      let bestSoFar = -Infinity;
      for (const r of ordered) {
        if (typeof r.meanMs !== 'number') continue;
        bestSoFar = Math.max(bestSoFar, r.meanMs);
        finalLoss = (1 - r.meanMs / bestSoFar) * 100;
      }
    }
    const target = typeof set.targetVelocityMs === 'number' ? set.targetVelocityMs : null;
    return {
      bestMeanMs: best,
      peakMs: peak.length ? Math.max(...peak) : null,
      finalLossPct: finalLoss,
      targetAttainment: (best != null && target) ? best / target : null,
      includedReps: inc.length
    };
  }

  /* --- comparación de dos sesiones --- */
  function groupKey(s) { return [s.lift, s.variation || '', s.view || '', s.loadKg].join('|'); }
  function compareSessions(a, b) {
    /* a, b: {blocks, sets, reps} ya resueltos por sesión */
    const index = doc => {
      const m = {};
      const blockOf = {};
      doc.blocks.forEach(bl => { blockOf[bl.id] = bl; });
      doc.sets.forEach(s => {
        const bl = blockOf[s.blockId] || {};
        const k = groupKey({ lift: bl.lift, variation: bl.variation, view: s.view, loadKg: s.loadKg });
        (m[k] || (m[k] = [])).push(s);
      });
      return m;
    };
    const A = index(a), B = index(b);
    const keys = new Set([...Object.keys(A), ...Object.keys(B)]);
    const matched = [], unmatched = [];
    let algoMismatch = false;
    for (const k of keys) {
      const ga = A[k], gb = B[k];
      if (!ga || !gb) { unmatched.push({ key: k, side: ga ? 'a' : 'b' }); continue; }
      const va = ga.map(s => summarizeSet(s, a.reps.filter(r => r.setId === s.id)).bestMeanMs).filter(v => v != null);
      const vb = gb.map(s => summarizeSet(s, b.reps.filter(r => r.setId === s.id)).bestMeanMs).filter(v => v != null);
      const volA = ga.reduce((x, s) => x + volumeOfSet(s, a.reps.filter(r => r.setId === s.id)), 0);
      const volB = gb.reduce((x, s) => x + volumeOfSet(s, b.reps.filter(r => r.setId === s.id)), 0);
      /* Versión de algoritmo: se comparan TODAS las versiones del grupo, no sólo
         la del primer set, para no flaggear una mezcla silenciosa. */
      const verA = new Set(ga.map(s => s.algorithmVersion).filter(v => v));
      const verB = new Set(gb.map(s => s.algorithmVersion).filter(v => v));
      if (verA.size && verB.size &&
          (![...verA].every(v => verB.has(v)) || ![...verB].every(v => verA.has(v)))) algoMismatch = true;
      /* Delta de velocidad sobre el mejor del grupo agregado (invariante al orden). */
      const bestA = va.length ? Math.max(...va) : null;
      const bestB = vb.length ? Math.max(...vb) : null;
      matched.push({
        key: k,
        deltaBestMeanMs: (bestA != null && bestB != null) ? (bestB - bestA) : null,
        deltaVolumeKg: volB - volA
      });
    }
    return { matched, unmatched, algoMismatch };
  }

  /* --- CSV: una fila por rep registrada, con IDs estables --- */
  /* Campo CSV: se entrecomilla si trae coma, comilla o salto de línea; las
     comillas internas se duplican (RFC 4180). Además, un campo que empieza con
     =, +, -, @ (o tab/CR) se antepone un apóstrofe para que hojas de cálculo no
     lo interpretaden como fórmula (inyección de fórmula). */
  function csvField(v) {
    if (v == null) return '';
    let s = String(v);
    if (/^[=+\-@\t\r\n]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(doc) {
    const blockOf = {}; doc.blocks.forEach(b => { blockOf[b.id] = b; });
    const setOf = {}; doc.sets.forEach(s => { setOf[s.id] = s; });
    /* Sesión real de cada fila, derivada de las relaciones: rep -> set ->
       bloque -> sessionId; set sin bloque cae a su propio sessionId. El doc
       viejo de una sola sesión (doc.session) sigue funcionando como último
       recurso. */
    const sessionOf = s => {
      const bl = blockOf[s && s.blockId];
      if (bl && bl.sessionId) return bl.sessionId;
      if (s && s.sessionId) return s.sessionId;
      /* Filas explícitamente NO asignadas (migración legacy: sin bloque ni
         sesión): session_id VACÍO, sin inventar asignación ni caer en
         doc.session.id. Se distinguen por legacyKey / analysisStatus. */
      if (s && (s.legacyKey != null || s.analysisStatus === 'legacy')) return '';
      /* Documento legacy de sesión única (doc.session): sólo acá se atribuye. */
      return (doc.session && doc.session.id) || '';
    };
    const head = ['session_id', 'block_id', 'set_id', 'rep_seq', 'lift', 'variation', 'view',
      'load_kg', 'rpe', 'included', 'start_s', 'duration_s', 'travel_cm', 'mean_ms', 'peak_ms',
      'algorithm_version', 'record_type', 'summary_reps', 'summary_loss_pct'];
    const rows = [head.join(',')];
    (doc.reps || []).forEach(r => {
      const s = setOf[r.setId] || {};
      const bl = blockOf[s.blockId] || {};
      rows.push([sessionOf(s), s.blockId, r.setId, r.seq, bl.lift || '', bl.variation || '',
        s.view || '', s.loadKg, s.rpe, r.included !== false, r.startS, r.durationS, r.travelCm,
        r.meanMs, r.peakMs, s.algorithmVersion || '', 'rep', '', ''].map(csvField).join(','));
    });
    /* Sets sin reps (p. ej. legacy materializado): se exportan como registro
       'summary' con sus métricas agregadas, para no perderlos del CSV. */
    (doc.sets || []).forEach(s => {
      const reps = (doc.reps || []).filter(r => r.setId === s.id);
      if (reps.length) return;
      const bl = blockOf[s.blockId] || {};
      const sum = summarizeSet(s, []);
      rows.push([sessionOf(s), s.blockId, s.id, '', bl.lift || s.lift || '', bl.variation || '',
        s.view || '', s.loadKg, s.rpe, '', '', '', '',
        sum.bestMeanMs, sum.peakMs, s.algorithmVersion || '', 'summary',
        s.n ?? null, sum.finalLossPct].map(csvField).join(','));
    });
    return rows.join('\r\n');
  }

  /* --- migración idempotente de perfiles barra.2.* a registros sin asignar
     Materializa cada entrada histórica como un set sin bloque. El id es
     determinista (legacy-<clave>-<índice>) para que reintentar tras un fallo
     no duplique; conserva las métricas originales (best/n/loss). Marca el
     perfil sólo tras guardar todos los sets. */
  function legacySource(k) {
    const lift = k.slice('barra.2.'.length).replace(/\.rear$/, '');
    const view = k.endsWith('.rear') ? '¾ trasero' : 'Perfil';
    return {lift, view};
  }
  async function legacyRows(api, k, profile, previous) {
    const {lift, view} = legacySource(k);
    const rows = [];
    for (const [i, e] of profile.entries.entries()) {
      // Las revisiones modernas, incluso las de perfil sin sesión, ya tienen identidad.
      if (!e || e.revId || !Number.isFinite(e.kg) || !Number.isFinite(e.best)) continue;
      const base = 'legacy-' + k + '-' + i;
      let id = base, old = await api.get('sets', id);
      // El mismo índice en otro respaldo puede representar una serie distinta.
      for (let n = 1; old && (old.legacyKey !== k || old.loadKg !== e.kg || old.bestMeanMs !== e.best ||
           old.n !== (e.n ?? null) || old.lossPct !== (e.loss ?? null) || old.note !== (e.date || null)); n++) {
        id = base + '-' + n;
        old = await api.get('sets', id);
      }
      // Al actualizar una instalación previa no recrear lo que ya se borró.
      if (previous && !old) continue;
      const set = old || {
        id, sessionId: null, blockId: null, position: null, loadKg: e.kg, rpe: e.rpe ?? null, notes: null,
        calibDiameterCm: null, analysisStatus: 'legacy', algorithmVersion: null,
        includeInProfile: true, targetVelocityMs: null, lossLimitPct: null, ref1RM: null,
        legacyKey: k, note: e.date || null, bestMeanMs: e.best, n: e.n ?? null, lossPct: e.loss ?? null
      };
      rows.push({ ...set, lift, view });
      e.revId = id;
    }
    return rows;
  }

  /* La importación v1 pasa por la misma validación, confirmación y transacción
     del respaldo v2. No requiere reiniciar ni altera una asignación previa. */
  async function upgradeLegacyBackup(adapter, doc) {
    const entries = {}, sets = [];
    for (const [k, value] of Object.entries(doc.entries)) {
      const profile = JSON.parse(value);
      const rows = await legacyRows(adapter, k, profile);
      for (const row of rows) if (!row.sessionId && !row.blockId) sets.push(row);
      entries[k] = JSON.stringify(profile);
    }
    return { ...doc, version: 2, entries, sessions: { sessions: [], blocks: [], sets, reps: [] } };
  }

  async function migrateLegacy(ls, store) {
    if (!ls || !store) return { migrated: 0 };
    let migrated = 0;
    const keys = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.indexOf('barra.2.') === 0) keys.push(k);
    }
    for (const k of keys) {
      const mark = 'barra.session.legacy.' + k;
      const previous = ls.getItem(mark);
      if (previous === '2') continue;
      const original = ls.getItem(k);
      let profile;
      try { profile = JSON.parse(original); } catch { continue; }
      if (!Array.isArray(profile?.entries)) continue;
      const linked = await withDataTx(store, async (api, inTx) => {
        const rows = await legacyRows(api, k, profile, previous);
        if (rows.length) await commitOps(store, api, rows.map(obj => ({ store: 'sets', obj })), inTx);
        return rows.length;
      });
      if (linked) {
        const current = ls.getItem(k), updated = JSON.stringify(profile);
        if (current === original) ls.setItem(k, updated);
        else if (current !== updated) throw new Error(translate('El perfil cambió durante la migración'));
      }
      ls.setItem(mark, '2');
      migrated++;
    }
    return { migrated };
  }

  /* --- store con adaptador inyectable --- */
  /* Lock que serializa escrituras y borrados sobre el store: un saveReviewedSet
     concurrente con un deleteSession no puede dejar filas huérfanas, porque la
     validación del padre y la escritura corren bajo el mismo lock. */
  let _ioChain = Promise.resolve();
  function withIO(fn) {
    const prev = _ioChain;
    let release;
    _ioChain = new Promise(res => { release = res; });
    return prev.then(() => fn()).finally(() => release());
  }
  function createStore(adapter) {
    return {
      putSession: s => adapter.put('sessions', s),
      getSession: id => adapter.get('sessions', id),
      listSessions: () => adapter.all('sessions'),
      putBlock: b => adapter.put('blocks', b),
      putSet: s => adapter.put('sets', s),
      putRep: r => adapter.put('reps', r),
      putMany: (store, objs) => adapter.putMany(store, objs),
      repsOf: setId => adapter.where('reps', 'setId', setId),
      setsOf: blockId => adapter.where('sets', 'blockId', blockId),
      /* Recorre las relaciones reales y arma un documento exportable completo.
         SIN sessionId: TODAS las sesiones con sus bloques/sets/reps. CON
         sessionId: sólo esa sesión y sus dependientes (bloques por sessionId;
         sets por blockId o por su propio sessionId; reps por setId). */
      exportAll: async sessionId => {
        // Un respaldo no debe mezclar estados de antes y después de una edición.
        const names = ['sessions', 'blocks', 'sets', 'reps'];
        const read = api => Promise.all(names.map(name => api.all(name)));
        const [sessions, blocks, sets, reps] = await (adapter.runTx
          ? adapter.runTx(names, read, 'readonly') : read(adapter));
        const sel = sessionId ? sessions.filter(s => s.id === sessionId) : sessions;
        const sessIds = new Set(sel.map(s => s.id));
        // IndexedDB devuelve por clave, no por posición ni secuencia (10 antes de 2).
        const order = rows => new Map(rows.map((x, i) => [x.id, i]));
        const byParent = (parent, ids, field) => (a,b) =>
          (ids.get(a[parent]) ?? Infinity) - (ids.get(b[parent]) ?? Infinity) || a[field] - b[field];
        const blks = blocks.filter(b => sessIds.has(b.sessionId)).sort(byParent('sessionId', order(sel), 'position'));
        const blkOrder = order(blks);
        const sts = sets.filter(s => blkOrder.has(s.blockId) || sessIds.has(s.sessionId) ||
          (!sessionId && s.blockId == null && s.sessionId == null)).sort(byParent('blockId', blkOrder, 'position'));
        const setOrder = order(sts);
        const rps = reps.filter(r => setOrder.has(r.setId)).sort(byParent('setId', setOrder, 'seq'));
        return { sessions: sel, session: sel[0] || null, blocks: blks, sets: sts, reps: rps };
      }
    };
  }

  /* --- serialización POR DATOS (no por adaptador) ---
     El lock WeakMap de abajo es local a cada adaptador: dos adaptadores sobre
     los mismos datos no se serializan entre sí. Cuando el adaptador trae
     `runTx` (IDB), las operaciones dependientes corren dentro de UNA tx
     readwrite sobre los cuatro stores: IndexedDB serializa entre sí las tx
     readwrite que tocan los mismos stores aunque sean de conexiones
     distintas, así que el borrado y el guardado se excluyen por datos. Sin
     `runTx` (adaptador de memoria en tests) cae al lock local. */
  const ALL_STORES = ['sessions', 'blocks', 'sets', 'reps', 'tomb'];
  function dataApi(adapter) {
    return {
      get: (s, id) => adapter.get(s, id),
      all: s => adapter.all(s),
      where: (s, i, v) => adapter.where(s, i, v),
      put: (s, o) => adapter.put(s, o),
      remove: (s, id) => adapter.remove(s, id)
    };
  }
  async function withDataTx(adapter, fn) {
    if (adapter.runTx) return adapter.runTx(ALL_STORES, api => fn(api, true));
    return withAdapterLock(adapter, () => fn(dataApi(adapter), false));
  }
  /* Aplica ops: dentro de la tx en curso (inTx) vía api; fuera, en UNA
     adapter.tx si existe (atómico) o put/remove sueltos como último recurso. */
  async function commitOps(adapter, api, ops, inTx) {
    if (inTx) { for (const o of ops) { if (o.obj != null) api.put(o.store, o.obj); else api.remove(o.del, o.id); } return; }
    if (adapter.tx) { await adapter.tx(ops); return; }
    for (const o of ops) { if (o.obj != null) await api.put(o.store, o.obj); else await api.remove(o.del, o.id); }
  }

  const maxPosition = list => list.reduce((m, x) => Math.max(m, Number(x.position) || 0), 0);

  /* Los bloques nacen junto con su primera serie. Al repetir un ejercicio,
     las siguientes series van al último bloque usado, no al primero por ID. */
  async function placeSet(api, sessionId, set, ops) {
    const blocks = (await api.all('blocks')).filter(b => b.sessionId === sessionId);
    if (!set.newBlock) {
      const matching = blocks.filter(b => b.lift === set.lift && (b.variation || null) === (set.variation || null));
      matching.sort((a, b) => b.position - a.position);
      for (const b of matching) {
        const sets = await api.where('sets', 'blockId', b.id);
        if (sets.length || b === matching.at(-1)) return { blockId: b.id, position: maxPosition(sets) + 1 };
      }
    }
    const block = { id: newId('blk'), sessionId, lift: set.lift, variation: set.variation || null, position: maxPosition(blocks) + 1 };
    ops.push({ store: 'blocks', obj: block });
    return { blockId: block.id, position: 1 };
  }

  async function assignLegacy(adapter, setId, sessionId, { variation } = {}) {
    return withDataTx(adapter, async (api, inTx) => {
      const session = await api.get('sessions', sessionId);
      if (session?.status !== 'active') return { ok: false, error: translate('Se necesita una sesión activa') };
      const row = await api.get('sets', setId);
      if (!row || row.analysisStatus !== 'legacy' || row.blockId || row.sessionId) {
        return { ok: false, error: translate('El registro histórico no está disponible para asignar') };
      }
      const source = row.legacyKey?.startsWith('barra.2.') ? legacySource(row.legacyKey) : {};
      if (!row.lift && !source.lift) return { ok: false, error: translate('Falta el ejercicio original') };
      const ops = [sessionOp(session)];
      const set = { ...row, sessionId, lift: row.lift || source.lift, view: row.view || source.view || null, variation: optionalText(variation) };
      Object.assign(set, await placeSet(api, sessionId, set, ops));
      ops.push({ store: 'sets', obj: set });
      await commitOps(adapter, api, ops, inTx);
      return { ok: true, set };
    });
  }

  /* La identidad de cada revisión es estable al reintentarla. Sólo un reemplazo
     explícito modifica las mediciones de otra revisión ya confirmada. */
  async function saveReviewedSet(store, sessionId, set, reps, idemKey) {
    return withIO(() => _saveReviewedSet(store, sessionId, set, reps, idemKey));
  }
  async function _saveReviewedSet(store, sessionId, set, reps, idemKey) {
    const { resolveBlock, newBlock, replaceSetId, ...fields } = set;
    const reviewId = idemKey || set.id;
    const id = replaceSetId || reviewId;
    return withDataTx(store, async (api, inTx) => {
      const sess = await api.get('sessions', sessionId);
      if (!sess) return { ok: false, error: translate('sesión inexistente: ') + sessionId, recoverable: true };
      const existing = await api.get('sets', id);
      if (existing && existing.sessionId !== sessionId) {
        return { ok: false, error: translate('ID de set de otra sesión: ') + id, recoverable: false };
      }
      if (existing && (!replaceSetId || existing.lastReviewId === reviewId)) return { ok: true, set: existing };
      if (sess.status !== 'active' && sess.status !== 'reopened') {
        return { ok: false, error: translate('sesión no editable (estado: ') + sess.status + ')', recoverable: false };
      }
      if (!reviewId || (set.analysisStatus && set.analysisStatus !== 'complete') || !includedReps(reps).length) {
        return { ok: false, error: translate('Falta una revisión completa con repeticiones incluidas') };
      }
      if (!existing && await api.get('tomb', 'set-' + id)) return { ok: false, error: translate('La serie fue borrada') };
      const ops = [sessionOp(sess)];
      const s = { ...fields, id, sessionId, lastReviewId: reviewId, notes: optionalText(set.notes) };
      if (replaceSetId) {
        if (!existing || existing.analysisStatus === 'legacy' || existing.lift !== set.lift ||
            (existing.variation || null) !== (set.variation || null) || existing.view !== set.view) {
          return { ok: false, error: translate('El reemplazo requiere la misma serie, ejercicio, variación y vista') };
        }
        s.blockId = existing.blockId;
        s.position = existing.position;
        s.includeInProfile = existing.includeInProfile;
        s.rpe ??= existing.rpe ?? null;
        s.notes ??= existing.notes ?? null;
      } else if (resolveBlock) {
        Object.assign(s, await placeSet(api, sessionId, set, ops));
      }
      if (s.blockId != null && (replaceSetId || !resolveBlock)) {
        const blk = await api.get('blocks', s.blockId);
        if (!blk) return { ok: false, error: translate('bloque inexistente: ') + s.blockId, recoverable: true };
        if (blk.sessionId !== sessionId) {
          return { ok: false, error: translate('bloque de otra sesión: ') + s.blockId, recoverable: false };
        }
      }
      const rs = reps.map((r, i) => ({ ...r, id: id + '-rep-' + (r.seq ?? i + 1), setId: id }));
      const keep = new Set(rs.map(r => r.id));
      if (keep.size !== rs.length) return { ok: false, error: translate('Secuencia de repeticiones duplicada') };
      const sum = summarizeSet(s, rs);
      Object.assign(s, { bestMeanMs: sum.bestMeanMs, n: sum.includedReps, lossPct: sum.finalLossPct });
      ops.push({ store: 'sets', obj: s });
      for (const r of rs) ops.push({ store: 'reps', obj: r });
      if (existing) {
        const old = await api.where('reps', 'setId', id);
        for (const r of old) if (!keep.has(r.id)) ops.push({ del: 'reps', id: r.id });
      }
      await commitOps(store, api, ops, inTx);
      return { ok: true, set: s };
    });
  }

  /* --- ciclo de vida de sesión --- */
  /* Los adaptadores sin runTx usan un lock local. */
  const _adapterLocks = new WeakMap();
  async function withAdapterLock(adapter, fn) {
    let l = _adapterLocks.get(adapter);
    if (!l) { l = { chain: Promise.resolve() }; _adapterLocks.set(adapter, l); }
    const prev = l.chain;
    let release;
    l.chain = new Promise(res => { release = res; });
    await prev;
    try { return await fn(); } finally { release(); }
  }

  /* Convergencia cross-context: el lock es local a cada contexto, así que dos
     pestañas podrían crear a la vez. Tras la tx principal se re-lean las
     activas y se cierran todas MENOS un ganador determinista: orden estable
     por startedAt y, a igual fecha, por id (siempre el mismo para todos los
     contextos, sin preferencias locales). Así queda "a lo sumo una activa". */
  async function convergeActive(adapter) {
    const actives = (await adapter.all('sessions')).filter(s => s.status === 'active');
    if (actives.length <= 1) return;
    const byAge = actives.slice().sort((a, b) =>
      (a.startedAt || '').localeCompare(b.startedAt || '') || a.id.localeCompare(b.id));
    const winner = byAge[byAge.length - 1].id;
    const ops = actives.filter(s => s.id !== winner)
      .map(closeOp);
    if (ops.length && adapter.tx) await adapter.tx(ops);
  }

  /* La lectura de la activa y su reemplazo comparten transacción entre pestañas. */
  async function createSession(adapter, opts = {}) {
    return withDataTx(adapter, async (api, inTx) => {
      const active = (await api.all('sessions')).filter(s => s.status === 'active');
      if (opts.mode === 'resume' && active.length) {
        const session = active[0];
        const block = (await api.all('blocks')).find(b => b.sessionId === session.id);
        return { session, block: block || null };
      }
      const createdAt = now();
      const start = new Date(opts.startedAt || createdAt);
      if (!Number.isFinite(start.getTime())) throw new Error(translate('Fecha de inicio inválida'));
      const session = {
        id: newId('ses'), lift: opts.lift || null, status: 'active', finishedAt: null,
        startedAt: start.toISOString(), localDate: localDate(start),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
        title: optionalText(opts.title), notes: optionalText(opts.notes),
        createdAt, updatedAt: createdAt
      };
      const ops = active.map(closeOp);
      ops.push({ store: 'sessions', obj: session });
      await commitOps(adapter, api, ops, inTx);
      if (!inTx) await convergeActive(adapter);
      return { session, block: null };
    });
  }

  async function finishSession(adapter, sessionId) {
    return withDataTx(adapter, async (api, inTx) => {
      const session = await api.get('sessions', sessionId);
      if (!session) return { ok: false, error: translate('sesión no encontrada') };
      if (session.status === 'finished') return { ok: true, session };
      const op = closeOp(session);
      await commitOps(adapter, api, [op], inTx);
      return { ok: true, session: op.obj };
    });
  }

  async function editSession(adapter, sessionId, patch) {
    return withDataTx(adapter, async (api, inTx) => {
      const session = await api.get('sessions', sessionId);
      if (!session) return { ok: false, error: translate('sesión no encontrada') };
      const op = sessionOp(session);
      for (const field of ['title', 'notes']) if (field in patch) op.obj[field] = optionalText(patch[field]);
      await commitOps(adapter, api, [op], inTx);
      return { ok: true, session: op.obj };
    });
  }

  /* Reabrir una sesión cerrada: la reabre Y cierra cualquier otra activa EN LA
     MISMA tx readwrite serializada por datos (no en tx separadas), respetando
     la invariante de una sola activa. Como la tx se serializa contra otras
     tx de los mismos stores, dos reaperturas concurrentes (A en un contexto,
     B en otro) se ejecutan una tras otra: la segunda ve el estado de la
     primera, cierra su activa y reapreura la suya. Queda siempre UNA activa
     (la de la última reapertura) y ambas devuelven success. Idempotente en
     cuanto a que si la sesión ya existe devuelve el estado; si no existe,
     error en vez de lanzar. */
  async function reopenSession(adapter, sessionId) {
    return withDataTx(adapter, async (api, inTx) => {
      const session = await api.get('sessions', sessionId);
      if (!session) return { ok: false, error: translate('sesión no encontrada: ') + sessionId };
      const actives = (await api.all('sessions')).filter(s => s.status === 'active' && s.id !== sessionId);
      const reopened = sessionOp(session, { status: 'active', finishedAt: null });
      /* Cierre de las otras + reapertura en UNA sola tx: atómico y serializado. */
      const ops = actives.map(closeOp);
      ops.push(reopened);
      await commitOps(adapter, api, ops, inTx);
      /* Convergencia por si otra pestaña creó también una activa entremedio. */
      if (!inTx) await convergeActive(adapter);
      return { ok: true, session: reopened.obj, closed: actives.map(s => s.id) };
    });
  }

  /* Edición de metadatos sin modificar mediciones ni la configuración original.
     La lectura dependiente, la validación del padre y la escritura corren en UNA
     tx de datos (withDataTx), igual que saveReviewedSet y deleteSession: un
     deleteSession concurrente entre la lectura y el putSet ya no puede dejar un
     set huérfano ni resucitar uno borrado. */
  async function editSet(adapter, setId, patch) {
    return withDataTx(adapter, async (api, inTx) => {
      const set = await api.get('sets', setId);
      if (!set) return { ok: false, error: translate('set no encontrado') };
      if (set.blockId != null) {
        const blk = await api.get('blocks', set.blockId);
        if (!blk) return { ok: false, error: translate('bloque inexistente: ') + set.blockId, recoverable: true };
      }
      const next = { ...set };
      if ('loadKg' in patch) {
        if (!Number.isFinite(patch.loadKg) || patch.loadKg < 1 || patch.loadKg > 1500) return { ok: false, error: translate('Carga inválida') };
        next.loadKg = patch.loadKg;
      }
      if ('rpe' in patch) {
        const rpe = patch.rpe;
        if (rpe !== null && (!Number.isFinite(rpe) || rpe < 1 || rpe > 10 || !Number.isInteger(rpe * 2))) {
          return { ok: false, error: translate('RPE inválido') };
        }
        next.rpe = rpe;
      }
      if ('notes' in patch) next.notes = optionalText(patch.notes);
      if (typeof patch.includeInProfile === 'boolean') next.includeInProfile = patch.includeInProfile;
      const ops = [{ store: 'sets', obj: next }];
      const session = set.sessionId && await api.get('sessions', set.sessionId);
      if (session) ops.push(sessionOp(session));
      await commitOps(adapter, api, ops, inTx);
      return { ok: true, set: next };
    });
  }

  /* Reincorpora las reps excluidas de todos los sets de una sesión: marca
     included=true en las reps con included=false. Devuelve cuántas se
     recuperaron. Útil para el botón del historial (issue #3).
     Las ops viajan como {store,obj}: el adaptador de producción (idb.js)
     lee la operación como o.store || o.del, así que un op armado con
     {put:...} llegaba con store undefined y no escribía nada (QA
     4955898921). Además de las reps, se sincronizan los DOS destinos
     derivados: el summary del set afectado (bestMeanMs/n/lossPct, en la
     MISMA tx que las reps) y la entrada del perfil vinculado por revId. */
  /* Sincroniza la entrada del perfil barra.2.* vinculada a un set (revId =
     setId) con el summary recalculado. El perfil vive en localStorage, fuera
     del store, así que se sincroniza tras el commit de las ops. */
  function syncProfileEntry(setId, sum) {
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    if (!ls) return;
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k || k.indexOf('barra.2.') !== 0) continue;
      let d;
      try { d = JSON.parse(ls.getItem(k)); } catch (e) { continue; }
      if (!d || !Array.isArray(d.entries)) continue;
      let hit = false;
      for (const e of d.entries) if (e.revId === setId) {
        e.best = sum.bestMeanMs; e.n = sum.includedReps; e.loss = sum.finalLossPct;
        hit = true;
      }
      if (hit) ls.setItem(k, JSON.stringify(d));
    }
  }
  async function restoreExcluded(adapter, sessionId) {
    return updateRepInclusion(adapter, sessionId, null, null, true);
  }
  async function setRepIncluded(adapter, sessionId, setId, repId, included) {
    return updateRepInclusion(adapter, sessionId, setId, repId, included === true);
  }
  async function updateRepInclusion(adapter, sessionId, setId, repId, included) {
    return withIO(async () => {
      const result = await withDataTx(adapter, async (api, inTx) => {
        const sets = await api.all('sets');
        const mine = sets.filter(s => s.sessionId === sessionId && s.analysisStatus !== 'legacy' && (!setId || s.id === setId));
        if (setId && !mine.length) return { ok: false, error: translate('set no encontrado en la sesión') };
        const ops = [], touched = [];
        let n = 0;
        for (const s of mine) {
          const reps = (await api.where('reps', 'setId', s.id)).map(r => ({ ...r }));
          if (repId && !reps.some(r => r.id === repId)) return { ok: false, error: translate('rep no encontrada en el set') };
          for (const r of reps) if ((!repId || r.id === repId) && (r.included !== false) !== included) {
            r.included = included; ops.push({ store: 'reps', obj: r }); n++;
          }
          // Recompute even on retry; the previous profile write may have failed.
          const sum = summarizeSet(s, reps);
          ops.push({ store: 'sets', obj: Object.assign({}, s, {
            bestMeanMs: sum.bestMeanMs, n: sum.includedReps, lossPct: sum.finalLossPct
          }) });
          touched.push({ id: s.id, sum });
        }
        if (n) {
          const session = await api.get('sessions', sessionId);
          if (session) ops.push(sessionOp(session));
        }
        if (ops.length) await commitOps(adapter, api, ops, inTx);
        return { ok: true, restored: n, touched };
      });
      if (!result.ok) return result;
      // runTx resolves only after oncomplete, not after enqueuing writes.
      for (const t of result.touched) syncProfileEntry(t.id, t.sum);
      return { ok: true, restored: result.restored };
    });
  }

  /* Borra un set y sus reps en cascada: DEPENDIENTES PRIMERO (reps vía índice
     reps.setId), luego el set, todo en UNA tx. Devuelve cuántas reps se quitaron. */
  async function deleteSet(adapter, setId, sessionId) {
    return withDataTx(adapter, async (api, inTx) => {
      const set = await api.get('sets', setId);
      if (!set || (sessionId && set.sessionId !== sessionId)) return { ok: false, error: translate('Serie no encontrada en la sesión') };
      const reps = await api.where('reps', 'setId', setId);
      const ops = reps.map(r => ({ del: 'reps', id: r.id }));
      ops.push({ del: 'sets', id: setId });
      if (set.blockId && (await api.where('sets', 'blockId', set.blockId)).length === 1) {
        ops.push({ del: 'blocks', id: set.blockId });
      }
      const session = set.sessionId && await api.get('sessions', set.sessionId);
      if (session) ops.push(sessionOp(session));
      ops.push({ store: 'tomb', obj: { id: 'set-' + setId, setIds: [setId], at: Date.now() } });
      await commitOps(adapter, api, ops, inTx);
      return { ok: true, setIds: [setId], removedReps: reps.length };
    });
  }

  /* Borra una sesión completa en cascada: reps de sus sets, sus sets, sus
     bloques y la sesión, DEPENDIENTES PRIMERO y en UNA sola tx readwrite sobre
     los cuatro stores (la misma que usa saveReviewedSet), de modo que un
     guardado concurrente y un borrado se serializan POR DATOS aunque sean de
     adaptadores distintos: no pueden entremezclarse lecturas y escrituras ni
     dejar sets/reps huérfanos. Los índices existentes son reps.setId y
     sets.blockId; los bloques se filtran por relación (blocks con sessionId).
     No se borra el padre antes de consultar. */
  async function deleteSession(adapter, sessionId) {
    return withDataTx(adapter, async (api, inTx) => {
      if (!(await api.get('sessions', sessionId))) return { ok: false, error: translate('Sesión no encontrada') };
      const blocks = (await api.all('blocks')).filter(b => b.sessionId === sessionId);
      const blockIds = new Set(blocks.map(b => b.id));
      const sets = [];
      for (const b of blocks) {
        const ss = await api.where('sets', 'blockId', b.id);
        for (const s of ss) sets.push(s);
      }
      /* Sets colgados por relación directa (sessionId propio, blockId null):
         también dependen de esta sesión y se borran con ella. */
      const allSets = await api.all('sets');
      for (const s of allSets) {
        if (s.sessionId === sessionId && !blockIds.has(s.blockId) && !sets.some(x => x.id === s.id)) sets.push(s);
      }
      const reps = [];
      for (const s of sets) {
        const rs = await api.where('reps', 'setId', s.id);
        for (const r of rs) reps.push(r);
      }
      /* Orden de borrado: reps -> sets -> blocks -> sesión (dependientes primero). */
      const ops = []
        .concat(reps.map(r => ({ del: 'reps', id: r.id })))
        .concat(sets.map(s => ({ del: 'sets', id: s.id })))
        .concat(blocks.map(b => ({ del: 'blocks', id: b.id })))
        .concat([{ del: 'sessions', id: sessionId }]);
      /* Marca de borrado DURABLE dentro de la MISMA tx: si localStorage falla
         (cuota) o el proceso se corta, el registro sobrevive en IndexedDB. */
      ops.push({ store: 'tomb', obj: { id: 'del-' + sessionId, setIds: sets.map(s => s.id), at: Date.now() } });
      await commitOps(adapter, api, ops, inTx);
      /* IDs de los sets borrados, para que la UI los registre como borrado
         durable y la reconciliación los quite del perfil (no sólo por ausencia). */
      return { ok: true, setIds: sets.map(s => s.id), removed: { reps: reps.length, sets: sets.length, blocks: blocks.length } };
    });
  }

  /* Entrypoint de producción: corre la migración legacy UNA vez por arranque
     y registra la marca global (barra.session.migrated.v<SCHEMA_VERSION>) para
     no reintentarla en cada carga. La migración por clave sigue siendo
     idempotente, así un arranque repetido es inocuo. */
  const MIGRATION_MARK = 'barra.session.migrated.v' + SCHEMA_VERSION + '.linked';
  async function initSessions(adapter, ls) {
    const storage = ls || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (storage && storage.getItem(MIGRATION_MARK)) return { migrated: 0, skipped: true };
    const res = await migrateLegacy(storage, adapter);
    if (storage) storage.setItem(MIGRATION_MARK, now());
    return res;
  }

  /* Historial de sesiones del workspace, más recientes primero. */
  async function listHistory(adapter, {from, to, lift, variation} = {}) {
    const sessions = await adapter.all('sessions');
    let matches;
    if (lift || variation) {
      const blocks = await adapter.all('blocks');
      matches = new Set(blocks.filter(b => (!lift || b.lift === lift) &&
        (!variation || (variation === '__base__' ? !b.variation : b.variation === variation))).map(b => b.sessionId));
    }
    return sessions.filter(s => {
      const day = s.localDate || (s.startedAt && localDate(new Date(s.startedAt)));
      return (!from || day >= from) && (!to || day <= to) && (!matches || matches.has(s.id));
    }).sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  }

  /* --- regresión: contrato del adaptador + ambos destinos (QA 4955898921) --
     Corre bajo Node sin navegador (`node sessions.js`). El adaptador de
     prueba EXIGE el contrato de producción: idb.js lee cada op como
     o.store || o.del, así que una op sin ninguno de los dos lanza (el bug
     original armaba {put:'reps'} y el adaptador veía store undefined).
     Además verifica los DOS destinos de restoreExcluded: el summary del set
     afectado y la entrada del perfil vinculado por revId. */
  async function regressionRestoreContract() {
    const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
    const data = { sessions: [], blocks: [], sets: [], reps: [] };
    const adapter = {
      async put(store, obj) {
        const a = data[store]; const i = a.findIndex(x => x.id === obj.id);
        if (i >= 0) a[i] = obj; else a.push(obj); return obj;
      },
      async get(store, id) { return data[store].find(x => x.id === id); },
      async all(store) { return data[store].slice(); },
      async where(store, idx, val) { return data[store].filter(x => x[idx] === val); },
      async tx(ops) {
        for (const o of ops) {
          const store = o.store || o.del; /* la misma lectura que hace idb.js */
          if (!store) throw new Error('op sin store ni del: ' + JSON.stringify(o));
          if (o.obj != null) await this.put(store, o.obj);
        }
        return true;
      }
    };
    /* localStorage de prueba: el perfil vive fuera del store. */
    const m = new Map();
    const ls = {
      get length() { return m.size; },
      key: i => [...m.keys()][i] ?? null,
      getItem: k => m.has(k) ? m.get(k) : null,
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: k => m.delete(k)
    };
    const prevLS = globalThis.localStorage;
    globalThis.localStorage = ls;
    try {
      const sess = { id: 'ses-r', status: 'active' };
      data.sessions.push(sess);
      const set = { id: 'set-r', sessionId: sess.id, blockId: null, loadKg: 190 };
      data.sets.push(set);
      /* Double en pausa: una rep a 0.50 incluida y otra a 0.40 excluida. */
      data.reps.push({ id: 'set-r-rep-1', setId: set.id, seq: 1, included: true, meanMs: 0.5, peakMs: 0.6 });
      data.reps.push({ id: 'set-r-rep-2', setId: set.id, seq: 2, included: false, meanMs: 0.4, peakMs: 0.5 });
      /* Perfil vinculado por revId con el summary stale de la rep excluida. */
      ls.setItem('barra.2.Sentadilla', JSON.stringify({
        entries: [{ revId: set.id, kg: 190, best: 0.4, n: 1, loss: null, date: 'x' }]
      }));
      const res = await restoreExcluded(adapter, sess.id);
      ok(res.ok && res.restored === 1, 'no recuperó la rep excluida: ' + JSON.stringify(res));
      /* Destino 1: reps y summary del set quedan sincronizados. */
      const reps = await adapter.where('reps', 'setId', set.id);
      ok(reps.every(r => r.included !== false), 'quedó una rep excluida tras recuperar');
      const set2 = data.sets.find(s => s.id === set.id);
      ok(set2.bestMeanMs === 0.5 && set2.n === 2, 'summary del set desincronizado: ' + JSON.stringify(set2));
      /* Destino 2: el perfil vinculado deja de mostrar la rep a 0.40. */
      const prof = JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0];
      ok(prof.best === 0.5 && prof.n === 2, 'perfil vinculado desincronizado: ' + JSON.stringify(prof));
    } finally {
      if (prevLS === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLS;
    }
  }

  g.BARRA_SESSIONS = {
    SCHEMA_VERSION, newId, now, includedReps, volumeOfSet, sessionVolume,
    summarizeSet, compareSessions, groupKey, toCSV, csvField, migrateLegacy, upgradeLegacyBackup, initSessions, createStore, saveReviewedSet,
    createSession, finishSession, reopenSession, editSession, assignLegacy, editSet, deleteSet, deleteSession, listHistory, restoreExcluded, setRepIncluded,
    regressionRestoreContract
  };
})(typeof self !== 'undefined' ? self : this);

/* Auto-ejecución de la regresión sólo bajo Node ejecutado directo (en el
   navegador y en el vm de test-sessions.cjs no hay require.main). */
if (typeof module !== 'undefined' && typeof require !== 'undefined' && require.main === module) {
  module.exports.BARRA_SESSIONS.regressionRestoreContract()
    .then(() => console.log('ok - regresión: contrato del adaptador y ambos destinos (set summary + perfil)'))
    .catch(e => { console.error('not ok - regresión restoreExcluded\n  ' + (e && e.message)); process.exitCode = 1; });
}
