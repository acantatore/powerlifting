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

  const SCHEMA_VERSION = 1;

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
    /* Sin reps pero con métricas guardadas (p. ej. migración legacy): se usan
       los valores originales en vez de inventar un resumen vacío. */
    if (!inc.length && set && typeof set.bestMeanMs === 'number') {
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
      let bestSoFar = -Infinity;
      for (const r of inc) {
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
    const head = ['session_id', 'block_id', 'set_id', 'rep_seq', 'lift', 'variation', 'view',
      'load_kg', 'rpe', 'included', 'start_s', 'duration_s', 'travel_cm', 'mean_ms', 'peak_ms',
      'algorithm_version', 'record_type', 'summary_reps', 'summary_loss_pct'];
    const rows = [head.join(',')];
    (doc.reps || []).forEach(r => {
      const s = setOf[r.setId] || {};
      const bl = blockOf[s.blockId] || {};
      rows.push([doc.session.id, s.blockId, r.setId, r.seq, bl.lift || '', bl.variation || '',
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
      rows.push([doc.session.id, s.blockId, s.id, '', bl.lift || '', bl.variation || '',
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
      /* Recorre las relaciones reales y arma un documento exportable completo. */
      exportAll: async sessionId => {
        const sessions = await adapter.all('sessions');
        const sess = sessionId ? sessions.find(s => s.id === sessionId) : (sessions[0] || { id: 'all' });
        const blocks = await adapter.all('blocks');
        const sets = await adapter.all('sets');
        const reps = await adapter.all('reps');
        return { session: sess, blocks, sets, reps };
      }
    };
  }

  /* Guardado atómico e idempotente de una serie revisada: set + reps en UNA
     transacción multi-store, reemplazando las reps obsoletas del mismo set. El
     id es estable por revisión (idemKey), así un reintento sobrescribe en vez de
     duplicar; un fallo deja el store sin cambios parciales. */
  async function saveReviewedSet(store, sessionId, set, reps, idemKey) {
    const id = idemKey || set.id;
    const s = Object.assign({}, set, { id, sessionId });
    const rs = (reps || []).map((r, i) => Object.assign({}, r, { id: id + '-rep-' + (r.seq != null ? r.seq : i), setId: id }));
    const old = await store.where('reps', 'setId', id);
    const keep = new Set(rs.map(r => r.id));
    const ops = [{ store: 'sets', obj: s }].concat(rs.map(r => ({ store: 'reps', obj: r })))
      .concat(old.filter(o => !keep.has(o.id)).map(o => ({ del: 'reps', id: o.id })));
    if (store.tx) await store.tx(ops);
    else { await store.put('sets', s); for (const r of rs) await store.put('reps', r); }
    return s;
  }

  /* --- ciclo de vida de sesión --- */
  /* Crea sesión activa + primer bloque inicial; devuelve ambos para enlazar sets.
     Aplica "una sesión activa por workspace": cierra cualquier sesión activa
     previa antes de crear la nueva. */
  async function createSession(adapter, opts) {
    const st = createStore(adapter);
    const lift = (opts && opts.lift) || null;
    const prev = await adapter.all('sessions');
    for (const s of prev) {
      if (s.status === 'active') { s.status = 'finished'; s.finishedAt = now(); await st.putSession(s); }
    }
    const session = { id: newId('ses'), lift, status: 'active', startedAt: now(), finishedAt: null };
    const block = { id: newId('blk'), sessionId: session.id, lift, variation: null, position: 1 };
    await st.putSession(session);
    await st.putBlock(block);
    return { session, block };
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

  /* Edición puntual de un set (carga, vista, etc.) sobre el registro existente. */
  async function editSet(adapter, setId, patch) {
    const st = createStore(adapter);
    const set = await adapter.get('sets', setId);
    if (!set) return { ok: false, error: 'set no encontrado' };
    Object.assign(set, patch);
    await st.putSet(set);
    return { ok: true, set };
  }

  /* Borra un set y sus reps en cascada; devuelve cuántas reps se quitaron. */
  async function deleteSet(adapter, setId) {
    const st = createStore(adapter);
    await adapter.remove('sets', setId);
    const reps = await st.repsOf(setId);
    for (const r of reps) await adapter.remove('reps', r.id);
    return { ok: true, removedReps: reps.length };
  }

  /* Borra una sesión completa en cascada: bloques, sets y sus reps. */
  async function deleteSession(adapter, sessionId) {
    const st = createStore(adapter);
    await adapter.remove('sessions', sessionId);
    const blocks = await adapter.where('blocks', 'sessionId', sessionId);
    for (const b of blocks) await adapter.remove('blocks', b.id);
    const sets = await adapter.where('sets', 'sessionId', sessionId);
    for (const s of sets) {
      const reps = await st.repsOf(s.id);
      for (const r of reps) await adapter.remove('reps', r.id);
      await adapter.remove('sets', s.id);
    }
    return { ok: true };
  }

  /* Historial de sesiones del workspace, más recientes primero. */
  async function listHistory(adapter) {
    const sessions = await adapter.all('sessions');
    return sessions.slice().sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  }

  g.BARRA_SESSIONS = {
    SCHEMA_VERSION, newId, now, includedReps, volumeOfSet, sessionVolume,
    summarizeSet, compareSessions, groupKey, toCSV, csvField, migrateLegacy, createStore, saveReviewedSet,
    createSession, finishSession, editSet, deleteSet, deleteSession, listHistory
  };
})(typeof self !== 'undefined' ? self : this);