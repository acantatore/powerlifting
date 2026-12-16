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
    const finalLoss = inc.length && typeof inc[inc.length - 1].lossPct === 'number' ? inc[inc.length - 1].lossPct : null;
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
      if (ga.some(s => s.algorithmVersion) && gb.some(s => s.algorithmVersion) &&
          ga[0].algorithmVersion !== gb[0].algorithmVersion) algoMismatch = true;
      matched.push({
        key: k,
        deltaBestMeanMs: (va.length && vb.length) ? (vb[0] - va[0]) : null,
        deltaVolumeKg: volB - volA
      });
    }
    return { matched, unmatched, algoMismatch };
  }

  /* --- CSV: una fila por rep registrada, con IDs estables --- */
  function toCSV(doc) {
    const blockOf = {}; doc.blocks.forEach(b => { blockOf[b.id] = b; });
    const setOf = {}; doc.sets.forEach(s => { setOf[s.id] = s; });
    const head = ['session_id', 'block_id', 'set_id', 'rep_seq', 'lift', 'variation', 'view',
      'load_kg', 'rpe', 'included', 'start_s', 'duration_s', 'travel_cm', 'mean_ms', 'peak_ms', 'algorithm_version'];
    const rows = [head.join(',')];
    (doc.reps || []).forEach(r => {
      const s = setOf[r.setId] || {};
      const bl = blockOf[s.blockId] || {};
      rows.push([doc.session.id, s.blockId, r.setId, r.seq, bl.lift || '', bl.variation || '',
        s.view || '', s.loadKg, s.rpe, r.included !== false, r.startS, r.durationS, r.travelCm,
        r.meanMs, r.peakMs, s.algorithmVersion || ''].map(v => (v == null ? '' : String(v))).join(','));
    });
    return rows.join('\r\n');
  }

  /* --- migración idempotente de perfiles barra.2.* a registros sin asignar --- */
  function migrateLegacy(ls) {
    if (!ls) return { migrated: 0 };
    let migrated = 0;
    const existing = new Set();
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.indexOf('barra.2.') === 0) existing.add(k);
    }
    existing.forEach(k => {
      const mark = 'barra.session.legacy.' + k;
      if (ls.getItem(mark)) return; /* ya migrado */
      ls.setItem(mark, '1');
      migrated++;
    });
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
      repsOf: setId => adapter.where('reps', 'setId', setId),
      setsOf: blockId => adapter.where('sets', 'blockId', blockId)
    };
  }

  g.BARRA_SESSIONS = {
    SCHEMA_VERSION, newId, now, includedReps, volumeOfSet, sessionVolume,
    summarizeSet, compareSessions, groupKey, toCSV, migrateLegacy, createStore
  };
})(typeof self !== 'undefined' ? self : this);