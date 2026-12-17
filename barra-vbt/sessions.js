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

  const SCHEMA_VERSION = 2;

  let seq = 0;
  const newId = p => (p || 'id') + '-' + Date.now().toString(36) + '-' + (seq++).toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const now = () => new Date().toISOString();

  /* --- volumen y resúmenes --- */
  const includedReps = reps => (reps || []).filter(r => r.included !== false);
  function volumeOfSet(set, reps) {
    const kg = typeof set.loadKg === 'number' ? set.loadKg : 0;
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
      rows.push([sessionOf(s), s.blockId, s.id, '', bl.lift || '', bl.variation || '',
        s.view || '', s.loadKg, s.rpe, '', '', '', '',
        sum.bestMeanMs, sum.peakMs, s.algorithmVersion || '', 'summary',
        sum.includedReps, sum.finalLossPct].map(csvField).join(','));
    });
    return rows.join('\r\n');
  }

  /* --- migración idempotente de perfiles barra.2.* a registros sin asignar
     Materializa cada entrada histórica como un set sin bloque. El id es
     determinista (legacy-<clave>-<índice>) para que reintentar tras un fallo
     no duplique; conserva las métricas originales (best/n/loss). Marca el
     perfil sólo tras guardar todos los sets. */
  async function migrateLegacy(ls, store) {
    if (!ls) return { migrated: 0 };
    let migrated = 0;
    const st = store ? createStore(store) : null;
    const keys = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.indexOf('barra.2.') === 0) keys.push(k);
    }
    for (const k of keys) {
      const mark = 'barra.session.legacy.' + k;
      if (ls.getItem(mark)) continue; /* ya migrado */
      let entries = [];
      try { entries = (JSON.parse(ls.getItem(k)) || {}).entries || []; } catch (e) { entries = []; }
      if (st) {
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          await st.putSet({
            id: 'legacy-' + k + '-' + i, /* determinista: el reintento no duplica */
            blockId: null, position: null, loadKg: e.kg, rpe: e.rpe ?? null,
            view: null, calibDiameterCm: null, analysisStatus: 'legacy', algorithmVersion: null,
            includeInProfile: true, targetVelocityMs: null, lossLimitPct: null, ref1RM: null,
            legacyKey: k, note: e.date || null,
            bestMeanMs: e.best ?? null, n: e.n ?? null, lossPct: e.loss ?? null /* métricas originales */
          });
        }
      }
      ls.setItem(mark, '1');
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
        const sessions = await adapter.all('sessions');
        const blocks = await adapter.all('blocks');
        const sets = await adapter.all('sets');
        const reps = await adapter.all('reps');
        const sel = sessionId ? sessions.filter(s => s.id === sessionId) : sessions;
        const sessIds = new Set(sel.map(s => s.id));
        const blks = blocks.filter(b => sessIds.has(b.sessionId));
        const blkIds = new Set(blks.map(b => b.id));
        const sts = sets.filter(s => blkIds.has(s.blockId) || sessIds.has(s.sessionId));
        /* Exportación completa (sin sessionId): también los registros sin
           asignar (sin bloque ni sesión), p. ej. la migración legacy, para que
           no se pierdan del CSV/respaldo. */
        if (!sessionId) {
          for (const s of sets) {
            if (s.blockId == null && s.sessionId == null && !sts.some(x => x.id === s.id)) sts.push(s);
          }
        }
        const setIds = new Set(sts.map(s => s.id));
        const rps = reps.filter(r => setIds.has(r.setId));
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

  /* Guardado atómico e idempotente de una serie revisada: la validación del
     padre (sesión + bloque) Y las escrituras ocurren dentro de UNA tx
     readwrite sobre los cuatro stores, serializada contra el borrado por
     datos. La sesión debe existir y estar en un estado de ciclo de vida
     permisible (active o reabierta), y el bloque (si lo hay) debe existir Y
     pertenecer a ESTA sesión. Una pestaña vieja, un reintento tras borrar la
     sesión o un block de otra sesión no deben dejar huérfanos ni editar una
     sesión cerrada; se devuelve un fallo explícito. El id es estable por
     revisión (idemKey), así un reintento sobrescribe en vez de duplicar. */
  async function saveReviewedSet(store, sessionId, set, reps, idemKey) {
    return withIO(() => _saveReviewedSet(store, sessionId, set, reps, idemKey));
  }
  async function _saveReviewedSet(store, sessionId, set, reps, idemKey) {
    const id = idemKey || set.id;
    return withDataTx(store, async (api, inTx) => {
      const sess = await api.get('sessions', sessionId);
      if (!sess) return { ok: false, error: 'sesión inexistente: ' + sessionId, recoverable: true };
      const existing = await api.get('sets', id);
      if (existing && existing.sessionId !== sessionId) {
        return { ok: false, error: 'ID de set de otra sesión: ' + id, recoverable: false };
      }
      // A committed UI retry must not replace subsequent edits or move the set.
      if (existing && set.resolveBlock) return { ok: true, set: existing };
      if (sess.status !== 'active' && sess.status !== 'reopened') {
        return { ok: false, error: 'sesión no editable (estado: ' + sess.status + ')', recoverable: false };
      }
      const blockOps = [];
      if (set.resolveBlock) {
        const blocks = (await api.all('blocks')).filter(b => b.sessionId === sessionId);
        const maxPos = list => list.reduce((m, x) => Math.max(m, Number(x.position) || 0), 0);
        let block = blocks.find(b => b.lift === set.lift && (b.variation || null) === (set.variation || null));
        if (!block) {
          block = { id: newId('blk'), sessionId, lift: set.lift, variation: set.variation || null, position: maxPos(blocks) + 1 };
          blockOps.push({ store: 'blocks', obj: block });
        }
        set = Object.assign({}, set, { blockId: block.id, position: maxPos(await api.where('sets', 'blockId', block.id)) + 1 });
        delete set.resolveBlock;
      }
      if (set.blockId != null && !blockOps.length) {
        const blk = await api.get('blocks', set.blockId);
        if (!blk) return { ok: false, error: 'bloque inexistente: ' + set.blockId, recoverable: true };
        if (blk.sessionId !== sessionId) {
          return { ok: false, error: 'bloque de otra sesión: ' + set.blockId, recoverable: false };
        }
      }
      const s = Object.assign({}, set, { id, sessionId });
      const rs = (reps || []).map((r, i) => Object.assign({}, r, { id: id + '-rep-' + (r.seq != null ? r.seq : i), setId: id }));
      const old = await api.where('reps', 'setId', id);
      const keep = new Set(rs.map(r => r.id));
      const ops = blockOps.concat([{ store: 'sets', obj: s }]).concat(rs.map(r => ({ store: 'reps', obj: r })))
        .concat(old.filter(o => !keep.has(o.id)).map(o => ({ del: 'reps', id: o.id })));
      await commitOps(store, api, ops, inTx);
      return { ok: true, set: s };
    });
  }

  /* --- ciclo de vida de sesión --- */
  /* Crea sesión activa + primer bloque inicial; devuelve ambos para enlazar sets.
     Aplica "una sesión activa por workspace": en modo 'new' (default) cierra
     cualquier sesión activa previa Y crea la nueva EN UNA sola transacción
     multi-store (lectura previa + escrituras atómicas), de modo que nunca
     quedan dos activas a la vez. En modo 'resume' no cierra la previa: reusá
     la activa existente si hay (y su bloque inicial, creándolo si falta). */
  /* Lock serializado POR ADAPTADOR: reemplaza al viejo _createChain global
     (que además bloqueaba adaptadores distintos). La unicidad de sesión activa
     se resuelve leyendo y escribiendo bajo un mismo lock por adaptador; el
     lock local no se comparte entre pestañas, pero cada contexto serializa sus
     propias ops y la tx readwrite de cierre+alta hace el resto. */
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
      .map(s => ({ store: 'sessions', obj: Object.assign({}, s, { status: 'finished', finishedAt: now() }) }));
    if (ops.length && adapter.tx) await adapter.tx(ops);
  }

  async function createSession(adapter, opts) {
    /* Serializa creaciones concurrentes (p. ej. Promise.all o doble click) por
       adaptador: la lectura de activas + el alta ocurren bajo un mismo lock. */
    return withAdapterLock(adapter, () => _createSession(adapter, opts));
  }
  async function _createSession(adapter, opts) {
    const mode = (opts && opts.mode) || 'new';
    const lift = (opts && opts.lift) || null;
    const prev = await adapter.all('sessions');
    const active = prev.filter(s => s.status === 'active');
    if (mode === 'resume' && active.length) {
      /* Reusá la activa: tomá su primer bloque o creá uno si no tiene. */
      const session = active[0];
      const blocks = (await adapter.all('blocks')).filter(b => b.sessionId === session.id);
      /* Sin bloque ansioso: el bloque se crea de forma perezosa en el primer
         guardado por sesión+lift+variación (issue #3: nada de bloque vacío). */
      return { session, block: blocks[0] || null };
    }
    const session = { id: newId('ses'), lift, status: 'active', startedAt: now(), finishedAt: null };
    /* Cierre de la previa + alta de sesión en UNA tx: atómico. El bloque se
         crea perezosamente en el primer guardado (sin bloque vacío unvaried). */
    const ops = [];
    if (mode !== 'resume') {
      for (const s of active) {
        ops.push({ store: 'sessions', obj: Object.assign({}, s, { status: 'finished', finishedAt: now() }) });
      }
    }
    ops.push({ store: 'sessions', obj: session });
    if (adapter.tx) await adapter.tx(ops);
    else for (const o of ops) await adapter.put(o.store, o.obj);
    /* Convergencia por si otra pestaña dejó también una activa. */
    await convergeActive(adapter);
    return { session, block: null };
  }

  /* Cierra una sesión activa marcando finishedAt; idempotente en cuanto a que
     si ya no existe devuelve error en vez de lanzar. */
  async function finishSession(adapter, sessionId) {
    const st = createStore(adapter);
    const session = await st.getSession(sessionId);
    if (!session) return { ok: false, error: 'sesión no encontrada' };
    session.status = 'finished';
    session.finishedAt = now();
    await st.putSession(session);
    return { ok: true, session };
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
      if (!session) return { ok: false, error: 'sesión no encontrada: ' + sessionId };
      const actives = (await api.all('sessions')).filter(s => s.status === 'active' && s.id !== sessionId);
      const reopened = Object.assign({}, session, { status: 'active', finishedAt: null });
      /* Cierre de las otras + reapertura en UNA sola tx: atómico y serializado. */
      const ops = actives.map(s => ({ store: 'sessions', obj: Object.assign({}, s, { status: 'finished', finishedAt: now() }) }));
      ops.push({ store: 'sessions', obj: reopened });
      await commitOps(adapter, api, ops, inTx);
      /* Convergencia por si otra pestaña creó también una activa entremedio. */
      if (!inTx) await convergeActive(adapter);
      return { ok: true, session: reopened, closed: actives.map(s => s.id) };
    });
  }

  /* Edición puntual de un set (carga, vista, etc.) sobre el registro existente.
     La lectura dependiente, la validación del padre y la escritura corren en UNA
     tx de datos (withDataTx), igual que saveReviewedSet y deleteSession: un
     deleteSession concurrente entre la lectura y el putSet ya no puede dejar un
     set huérfano ni resucitar uno borrado. */
  async function editSet(adapter, setId, patch) {
    return withDataTx(adapter, async (api, inTx) => {
      const set = await api.get('sets', setId);
      if (!set) return { ok: false, error: 'set no encontrado' };
      if (set.blockId != null) {
        const blk = await api.get('blocks', set.blockId);
        if (!blk) return { ok: false, error: 'bloque inexistente: ' + set.blockId, recoverable: true };
      }
      const next = Object.assign({}, set, patch);
      await commitOps(adapter, api, [{ store: 'sets', obj: next }], inTx);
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
        const mine = sets.filter(s => s.sessionId === sessionId && (!setId || s.id === setId));
        if (setId && !mine.length) return { ok: false, error: 'set no encontrado en la sesión' };
        const ops = [], touched = [];
        let n = 0;
        for (const s of mine) {
          const reps = await api.where('reps', 'setId', s.id);
          if (repId && !reps.some(r => r.id === repId)) return { ok: false, error: 'rep no encontrada en el set' };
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
        await commitOps(adapter, api, ops, inTx);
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
  async function deleteSet(adapter, setId) {
    return withIO(() => _deleteSet(adapter, setId));
  }
  async function _deleteSet(adapter, setId) {
    const reps = await adapter.where('reps', 'setId', setId);
    const ops = reps.map(r => ({ del: 'reps', id: r.id }));
    ops.push({ del: 'sets', id: setId });
    if (adapter.tx) await adapter.tx(ops);
    else {
      for (const r of reps) await adapter.remove('reps', r.id);
      await adapter.remove('sets', setId);
    }
    return { ok: true, removedReps: reps.length };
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
  const MIGRATION_MARK = 'barra.session.migrated.v' + SCHEMA_VERSION;
  async function initSessions(adapter, ls) {
    const storage = ls || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (storage && storage.getItem(MIGRATION_MARK)) return { migrated: 0, skipped: true };
    const res = await migrateLegacy(storage, adapter);
    if (storage) storage.setItem(MIGRATION_MARK, now());
    return res;
  }

  /* Historial de sesiones del workspace, más recientes primero. */
  async function listHistory(adapter) {
    const sessions = await adapter.all('sessions');
    return sessions.slice().sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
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
    summarizeSet, compareSessions, groupKey, toCSV, csvField, migrateLegacy, initSessions, createStore, saveReviewedSet,
    createSession, finishSession, reopenSession, editSet, deleteSet, deleteSession, listHistory, restoreExcluded, setRepIncluded,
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