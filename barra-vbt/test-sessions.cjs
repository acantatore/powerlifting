'use strict';
/* Tests de sesiones (issue #3). Node sin navegador: volumen, exclusión de reps,
   comparación entre sesiones, CSV y migración idempotente. Uso: node test-sessions.cjs */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = __dirname;
const read = f => fs.readFileSync(path.join(DIR, f), 'utf8');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log('ok - ' + name); passed++; }
  catch (e) { console.error('not ok - ' + name + '\n  ' + (e && e.message)); failed++; process.exitCode = 1; }
}

function load() {
  const sb = { console, Promise, URL, JSON, Date, Math, Object, Set };
  sb.self = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(read('sessions.js'), sb);
  return sb.BARRA_SESSIONS;
}
const S = load();

function memAdapter() {
  const data = { sessions: [], blocks: [], sets: [], reps: [], tomb: [] };
  return {
    async put(store, obj) { const a = data[store]; const i = a.findIndex(x => x.id === obj.id); if (i >= 0) a[i] = obj; else a.push(obj); return obj; },
    async putMany(store, objs) { for (const o of objs) await this.put(store, o); return objs; },
    async get(store, id) { return data[store].find(x => x.id === id); },
    async all(store) { return data[store].slice(); },
    async where(store, idx, val) { return data[store].filter(x => x[idx] === val); },
    async remove(store, id) { const a = data[store]; const i = a.findIndex(x => x.id === id); if (i >= 0) a.splice(i, 1); },
    async tx(ops) {
      /* atómico: aplica todo o nada (revierte ante fallo). */
      const snap = {}; for (const k of Object.keys(data)) snap[k] = data[k].slice();
      try { for (const o of ops) { if (o.obj != null) await this.put(o.store, o.obj); else await this.remove(o.del, o.id); } return true; }
      catch (e) { for (const k of Object.keys(data)) data[k] = snap[k]; throw e; }
    }
  };
}

/* Construye un documento de sesión: bloques -> sets -> reps. */
function buildDoc(spec) {
  const doc = { session: { id: 's1', status: 'active' }, blocks: [], sets: [], reps: [] };
  let bi = 0, si = 0;
  for (const blk of spec.blocks) {
    const block = { id: 'b' + (bi++), sessionId: 's1', position: bi, lift: blk.lift, variation: blk.variation || null };
    doc.blocks.push(block);
    for (const setSpec of blk.sets) {
      const set = {
        id: 'set' + (si++), blockId: block.id, position: si, loadKg: setSpec.kg,
        rpe: null, view: setSpec.view || 'side', calibDiameterCm: 30, analysisStatus: 'complete',
        algorithmVersion: setSpec.algo || 'v1', includeInProfile: true,
        targetVelocityMs: setSpec.target, lossLimitPct: null, ref1RM: null
      };
      doc.sets.push(set);
      for (let r = 0; r < setSpec.reps; r++) {
        doc.reps.push({
          id: set.id + '-rep-' + (r + 1),
          setId: set.id, seq: r + 1, included: true, startS: r, durationS: 1.5,
          travelCm: 40, meanMs: setSpec.mean, peakMs: setSpec.mean + 0.1, lossPct: r * 2
        });
      }
    }
  }
  return doc;
}

(async () => {
  await test('volumen: 2 bloques, 6 sets, 15 reps y 2040 kg', () => {
    const doc = buildDoc({ blocks: [
      { lift: 'squat', variation: 'paused', sets: [{ kg: 190, reps: 2, mean: 0.5 }, { kg: 190, reps: 2, mean: 0.5 }, { kg: 190, reps: 2, mean: 0.5 }] },
      { lift: 'bench_press', variation: 'spoto', sets: [{ kg: 100, reps: 3, mean: 0.4 }, { kg: 100, reps: 3, mean: 0.4 }, { kg: 100, reps: 3, mean: 0.4 }] }
    ] });
    assert.equal(doc.blocks.length, 2);
    assert.equal(doc.sets.length, 6);
    assert.equal(doc.reps.length, 15);
    assert.equal(S.sessionVolume(doc.blocks, doc.sets, doc.reps), 2040);
  });

  await test('excluir una rep baja el volumen a 1850 y restaurar lo recupera', () => {
    const doc = buildDoc({ blocks: [
      { lift: 'squat', variation: 'paused', sets: [{ kg: 190, reps: 2, mean: 0.5 }, { kg: 190, reps: 2, mean: 0.5 }, { kg: 190, reps: 2, mean: 0.5 }] },
      { lift: 'bench_press', variation: 'spoto', sets: [{ kg: 100, reps: 3, mean: 0.4 }, { kg: 100, reps: 3, mean: 0.4 }, { kg: 100, reps: 3, mean: 0.4 }] }
    ] });
    doc.reps[0].included = false; /* excluir una rep de sentadilla */
    assert.equal(S.sessionVolume(doc.blocks, doc.sets, doc.reps), 1850);
    doc.reps[0].included = true;
    assert.equal(S.sessionVolume(doc.blocks, doc.sets, doc.reps), 2040);
  });

  await test('summarizeSet: mejor media, pérdida final y cumplimiento de objetivo', () => {
    const doc = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 3, mean: 0.6, target: 0.5 }] }] });
    const set = doc.sets[0];
    const reps = doc.reps.filter(r => r.setId === set.id);
    const sum = S.summarizeSet(set, reps);
    assert.equal(sum.bestMeanMs, 0.6);
    assert.equal(sum.includedReps, 3);
    assert.ok(Math.abs(sum.targetAttainment - 1.2) < 1e-9);
  });

  await test('comparar sesiones: sólo grupos coincidentes dan deltas; marca versión', () => {
    const a = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5, algo: 'v1' }] }] });
    const b = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.7, algo: 'v1' }] }] });
    const cmp = S.compareSessions(a, b);
    assert.equal(cmp.matched.length, 1);
    assert.ok(Math.abs(cmp.matched[0].deltaBestMeanMs - 0.2) < 1e-9);
    assert.equal(cmp.unmatched.length, 0);
    /* versión distinta se flaggea */
    b.sets[0].algorithmVersion = 'v2';
    const cmp2 = S.compareSessions(a, b);
    assert.equal(cmp2.algoMismatch, true);
  });

  await test('comparar sesiones: grupo sin par se reporta como no coincidente', () => {
    const a = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5 }] }] });
    const b = buildDoc({ blocks: [{ lift: 'deadlift', sets: [{ kg: 100, reps: 2, mean: 0.5 }] }] });
    const cmp = S.compareSessions(a, b);
    assert.equal(cmp.matched.length, 0);
    assert.equal(cmp.unmatched.length, 2);
  });

  await test('CSV: una fila por rep con IDs estables y unidades', () => {
    const doc = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5 }] }] });
    const csv = S.toCSV(doc);
    const lines = csv.split('\r\n');
    assert.ok(lines[0].includes('session_id') && lines[0].includes('mean_ms'));
    assert.equal(lines.length, 3); /* cabecera + 2 reps */
    assert.ok(lines[1].startsWith('s1,'));
  });

  await test('CSV: coma y comilla en lift/variación no rompen la fila', () => {
    const doc = buildDoc({ blocks: [{ lift: 'squat, pesada', variation: 'pausada "rara"', sets: [{ kg: 100, reps: 1, mean: 0.5 }] }] });
    const csv = S.toCSV(doc);
    const lines = csv.split('\r\n');
    assert.equal(lines.length, 2, 'una rep debe dar una fila');
    assert.ok(lines[1].includes('"squat, pesada"'), 'lift con coma sin entrecomillar: ' + lines[1]);
    assert.ok(lines[1].includes('"pausada ""rara"""'), 'variación con comilla sin escapar: ' + lines[1]);
    /* el número de campos (respetando comillas) coincide con la cabecera */
    const countFields = row => { let n = 1, q = false; for (const ch of row) { if (ch === '"') q = !q; else if (ch === ',' && !q) n++; } return n; };
    assert.equal(countFields(lines[1]), countFields(lines[0]), 'la fila no tiene la misma aridad que la cabecera');
  });

  await test('migración materializa entradas legacy y es idempotente', async () => {
    const m = new Map();
    const ls = {
      get length() { return m.size; }, key: i => [...m.keys()][i] ?? null,
      getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k)
    };
    ls.setItem('barra.2.Sentadilla', '{"entries":[{"kg":100,"best":0.5,"n":2},{"kg":120,"best":0.4}]}');
    ls.setItem('barra.2.Banca', '{"entries":[]}');
    const adapter = memAdapter();
    const r1 = await S.migrateLegacy(ls, adapter);
    assert.equal(r1.migrated, 2);
    const sets = await adapter.all('sets');
    assert.equal(sets.length, 2, 'no materializó las entradas');
    assert.ok(sets.every(s => s.blockId === null && s.analysisStatus === 'legacy'));
    const r2 = await S.migrateLegacy(ls, adapter);
    assert.equal(r2.migrated, 0, 'segunda pasada duplicó');
    assert.equal((await adapter.all('sets')).length, 2);
  });

  await test('store con adaptador: put/get/where round-trip', async () => {
    const store = S.createStore(memAdapter());
    const set = { id: 'x1', blockId: 'b1', loadKg: 100 };
    await store.putSet(set);
    const got = await store.getSession('nope');
    assert.equal(got, undefined);
    await store.putSet(set); /* re-put no duplica (mismo id) */
    const reps = await store.repsOf('x1');
    assert.deepEqual(reps, []);
  });

  await test('respaldo v2: ida y vuelta de sesiones sobre un store', async () => {
    const m = new Map();
    const ls = { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null,
      getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
    const sb = { console, Promise, URL, JSON, Date, Math, Object, Set, localStorage: ls };
    sb.self = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(read('sessions.js'), sb);
    vm.runInContext(read('backup.js'), sb);
    const doc = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5 }] }] });
    doc.session = { id: 's1', status: 'finished' };
    const text = sb.VBT.exportBackup(doc);
    const parsed = JSON.parse(text);
    assert.equal(parsed.version, 2);
    assert.equal(parsed.sessions.sets.length, 1);
    const adapter = memAdapter();
    const res = await sb.VBT.restoreSessions(text, adapter);
    assert.ok(res.ok);
    assert.equal(res.sets, 1);
    assert.equal(res.sessions, 1, 'perdió la entidad sesión al exportar');
    assert.equal((await adapter.all('sessions')).length, 1);
    const store = S.createStore(adapter);
    const sets = await store.setsOf(doc.blocks[0].id);
    assert.equal(sets.length, 1);
  });

  await test('comparar: delta usa el mejor del grupo, invariante al orden', () => {
    const a = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5 }, { kg: 100, reps: 2, mean: 0.6 }] }] });
    const b = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5 }, { kg: 100, reps: 2, mean: 0.8 }] }] });
    const cmp = S.compareSessions(a, b);
    assert.equal(cmp.matched.length, 1);
    assert.ok(Math.abs(cmp.matched[0].deltaBestMeanMs - 0.2) < 1e-9, 'delta ' + cmp.matched[0].deltaBestMeanMs);
    const b2 = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.8 }, { kg: 100, reps: 2, mean: 0.5 }] }] });
    const cmp2 = S.compareSessions(a, b2);
    assert.ok(Math.abs(cmp2.matched[0].deltaBestMeanMs - 0.2) < 1e-9, 'cambió con el orden');
  });

  await test('comparar: versión distinta en un set posterior se flaggea', () => {
    const a = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5, algo: 'v1' }, { kg: 100, reps: 2, mean: 0.5, algo: 'v1' }] }] });
    const b = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 2, mean: 0.5, algo: 'v1' }, { kg: 100, reps: 2, mean: 0.5, algo: 'v2' }] }] });
    assert.equal(S.compareSessions(a, b).algoMismatch, true);
  });

  await test('summarizeSet: pérdida final se recalcula tras excluir una rep', () => {
    const set = { id: 's', targetVelocityMs: null };
    const reps = [
      { setId: 's', seq: 1, included: true, meanMs: 0.5, lossPct: 0 },
      { setId: 's', seq: 2, included: false, meanMs: 0.8, lossPct: 50 },
      { setId: 's', seq: 3, included: true, meanMs: 0.4, lossPct: 50 }
    ];
    const sum = S.summarizeSet(set, reps);
    assert.ok(Math.abs(sum.finalLossPct - 20) < 1e-9, 'finalLoss ' + sum.finalLossPct);
  });

  await test('CSV: fórmula (=1+1) se escapa y set legacy sin reps sale como summary', () => {
    const doc = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 100, reps: 1, mean: 0.5 }] }] });
    doc.blocks[0].variation = '=1+1';
    /* un set legacy sin reps */
    doc.sets.push({ id: 'leg1', blockId: doc.blocks[0].id, loadKg: 120, rpe: null, view: 'side', algorithmVersion: 'v1' });
    const csv = S.toCSV(doc);
    const lines = csv.split('\r\n');
    assert.ok(lines[0].includes('record_type'), 'falta columna record_type');
    assert.ok(csv.includes("'=1+1"), 'fórmula sin escapar: ' + lines[1]);
    const summaryRows = lines.filter(l => l.includes(',summary,'));
    assert.equal(summaryRows.length, 1, 'el set legacy sin reps no se exportó como summary');
    /* aridad constante en todas las filas */
    const countFields = row => { let n = 1, q = false; for (const ch of row) { if (ch === '"') q = !q; else if (ch === ',' && !q) n++; } return n; };
    const hc = countFields(lines[0]);
    lines.slice(1).forEach((l, i) => assert.equal(countFields(l), hc, 'fila ' + i + ' con aridad distinta'));
  });

  await test('migración: id determinista conserva métricas y reintento no duplica', async () => {
    const m = new Map();
    const ls = { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null,
      getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
    ls.setItem('barra.2.Sentadilla', '{"entries":[{"kg":190,"best":0.5,"n":2,"loss":20},{"kg":190,"best":0.4}]}');
    const adapter = memAdapter();
    /* falla el segundo putSet para simular escritura parcial */
    let n = 0;
    const orig = adapter.put;
    adapter.put = async (store, obj) => { if (store === 'sets' && ++n === 2) throw new Error('fallo inyectado'); return orig(store, obj); };
    let threw = false;
    try { await S.migrateLegacy(ls, adapter); } catch (e) { threw = true; }
    assert.ok(threw, 'la migración no propagó el fallo inyectado');
    assert.equal(ls.getItem('barra.session.legacy.barra.2.Sentadilla'), null, 'marcó el perfil pese al fallo');
    /* reintento: ids deterministas -> no duplica, conserva métricas */
    adapter.put = orig;
    const r = await S.migrateLegacy(ls, adapter);
    assert.equal(r.migrated, 1);
    const sets = await adapter.all('sets');
    assert.equal(sets.length, 2, 'el reintento duplicó registros: ' + sets.length);
    assert.equal(sets[0].id, 'legacy-barra.2.Sentadilla-0', 'id no determinista');
    assert.equal(sets[0].bestMeanMs, 0.5, 'perdió la best original');
    assert.equal(sets[0].n, 2);
    assert.equal(sets[0].lossPct, 20);
  });

  await test('saveReviewedSet: doble tap / reintento no duplica (idempotencia)', async () => {
    const adapter = memAdapter();
    await adapter.put('sessions', { id: 's1', status: 'active' });
    await adapter.put('blocks', { id: 'b1', sessionId: 's1' });
    const set = { blockId: 'b1', loadKg: 100, view: 'side', algorithmVersion: 'v1' };
    const reps = [{ seq: 1, meanMs: 0.5 }, { seq: 2, meanMs: 0.6 }];
    await S.saveReviewedSet(adapter, 's1', set, reps, 'idem-1');
    await S.saveReviewedSet(adapter, 's1', set, reps, 'idem-1'); /* doble tap */
    const sets = await adapter.all('sets');
    const rps = await adapter.all('reps');
    assert.equal(sets.length, 1, 'duplicó el set en doble tap');
    assert.equal(sets[0].id, 'idem-1');
    assert.equal(rps.length, 2, 'duplicó las reps en doble tap');
    assert.ok(rps.every(r => r.setId === 'idem-1'));
  });

  await test('restoreSessions: rechaza bloque colgante, aplica conflicto y hace rollback', async () => {
    const sb = { console, Promise, URL, JSON, Date, Math, Object, Set, localStorage: { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} } };
    sb.self = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(read('sessions.js'), sb);
    vm.runInContext(read('backup.js'), sb);
    const doc = { format: 'barra-backup', version: 2, sessions: { sessions: [{ id: 's1' }], blocks: [{ id: 'b1', sessionId: 's1' }], sets: [{ id: 'set1', blockId: 'b9' }], reps: [] } };
    const text = JSON.stringify(doc);
    const adapter = memAdapter();
    const r1 = await sb.VBT.restoreSessions(text, adapter);
    assert.equal(r1.ok, false);
    assert.ok(/bloque inexistente/.test(r1.error), 'no rechazó el bloque colgante: ' + r1.error);
    /* documento válido + sesión ya existente -> conflicto sin force */
    const good = { format: 'barra-backup', version: 2, sessions: { sessions: [{ id: 's2' }], blocks: [{ id: 'b1', sessionId: 's2' }], sets: [{ id: 'set1', blockId: 'b1' }], reps: [] } };
    const gtext = JSON.stringify(good);
    await adapter.put('sessions', { id: 's2' });
    const r2 = await sb.VBT.restoreSessions(gtext, adapter);
    assert.equal(r2.ok, false);
    assert.equal(r2.conflict, true, 'no reportó conflicto sobre sesión existente');
    const r3 = await sb.VBT.restoreSessions(gtext, adapter, { force: true });
    assert.ok(r3.ok, 'force no restauró: ' + r3.error);
    /* rollback ante fallo inyectado en un put */
    const ad2 = memAdapter();
    const orig = ad2.put;
    let n = 0;
    ad2.put = async (store, obj) => { if (store === 'sets' && ++n === 1) throw new Error('fallo'); return orig(store, obj); };
    const r4 = await sb.VBT.restoreSessions(gtext, ad2);
    assert.equal(r4.ok, false, 'no propagó el fallo de escritura');
    assert.equal((await ad2.all('sessions')).length, 0, 'rollback no deshizo la sesión escrita');
  });

  await test('CSV legacy: el summary conserva best/n/loss originales', () => {
    const doc = buildDoc({ blocks: [{ lift: 'squat', sets: [{ kg: 190, reps: 0 }] }] });
    /* set legacy sin reps pero con métricas guardadas por la migración */
    doc.sets.push({ id: 'legacy-barra.2.S-0', blockId: doc.blocks[0].id, loadKg: 190, rpe: null, view: 'side', algorithmVersion: 'v1', bestMeanMs: 0.5, n: 2, lossPct: 15 });
    const csv = S.toCSV(doc);
    const line = csv.split('\r\n').find(l => l.includes('legacy-barra.2.S-0'));
    assert.ok(line, 'no hubo fila summary');
    const cells = line.split(',');
    /* mean_ms (índice 13) no debe quedar en blanco */
    assert.ok(cells[13] !== '' && cells[13] != null, 'mean_ms vacío en summary legacy: ' + line);
    assert.ok(line.includes('2') && line.includes('15'), 'perdió n/loss en el summary: ' + line);
  });

  await test('saveReviewedSet: dos revisiones igual-carga no colisionan', async () => {
    const adapter = memAdapter();
    await adapter.put('sessions', { id: 's1', status: 'active' });
    const base = { blockId: null, loadKg: 190, view: 'Perfil' };
    await S.saveReviewedSet(adapter, 's1', base, [{ seq: 1, meanMs: 0.5 }], 'rev-A');
    await S.saveReviewedSet(adapter, 's1', base, [{ seq: 1, meanMs: 0.62 }], 'rev-B');
    const sets = await adapter.all('sets');
    assert.equal(sets.length, 2, 'dos revisiones distintas se fundieron en una');
    assert.equal(new Set(sets.map(s => s.id)).size, 2);
    const reps = await adapter.all('reps');
    assert.equal(reps.length, 2, 'reps de revisiones distintas se pisaron');
  });

  await test('embed: vbt.js carga sin #expSessions (guard de controles standalone)', () => {
    /* Stub de elemento permissivo: cualquier prop devuelve función/objeto. */
    const mkEl = () => new Proxy(function () {}, {
      get(t, p) {
        if (p === 'value') return '';
        if (p === 'children') return [];
        if (p === 'classList') return { toggle() {} };
        if (p === Symbol.toPrimitive) return () => '';
        return mkEl();
      },
      set() { return true; },
      apply() { return mkEl(); }
    });
    const sb = {
      console, Promise, URL, JSON, Date, Math, Object, Set, Map, Number, String, Array, Boolean,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      document: {
        getElementById: id => id === 'expSessions' ? null : mkEl(),
        createElement: () => mkEl(), querySelector: () => mkEl(), querySelectorAll: () => []
      }
    };
    sb.self = sb; sb.window = sb; sb.globalThis = sb;
    /* globals que app.js normalmente define antes que vbt.js */
    sb.$ = id => sb.document.getElementById(id);
    sb.lift = 'Sentadilla'; sb.rearView = false; sb.fmt = sb.measureText = v => String(v);
    sb.reps = []; sb.example = false; sb.warning = false;
    vm.createContext(sb);
    let threw = null;
    try { vm.runInContext(read('vbt.js'), sb); } catch (e) { threw = e; }
    assert.equal(threw, null, 'vbt.js lanzó con #expSessions ausente: ' + (threw && threw.message));
    assert.equal(typeof sb.$('saveSet').onclick, 'function', 'saveSet quedó sin handler');
  });

  await test('matriz de aceptación issue #3 (ciclo de vida real)', async () => {
    const adapter = memAdapter();
    /* sesión activa con id y bloque inicial */
    const { session, block } = await S.createSession(adapter, { lift: 'squat' });
    assert.ok(session && session.id, 'sesión sin id');
    assert.equal(session.status, 'active', 'la sesión no arranca activa');
    /* Sin bloque ansioso: el bloque se crea perezosamente en el primer guardado. */
    assert.equal(block, null, 'createSession no debe crear un bloque vacío');
    /* serie revisada (el bloque se resuelve/crea por sesión+lift+variación) */
    await S.saveReviewedSet(adapter, session.id,
      { blockId: null, loadKg: 100, view: 'Perfil' }, [{ seq: 1, meanMs: 0.5 }], 'rev-1');
    /* cierre de sesión */
    const fin = await S.finishSession(adapter, session.id);
    assert.ok(fin.ok, 'finishSession falló: ' + (fin && fin.error));
    assert.equal((await adapter.get('sessions', session.id)).status, 'finished');
    /* el CSV de exportAll incluye la rep con carga 100 */
    const store = S.createStore(adapter);
    let doc = await store.exportAll(session.id);
    let lines = S.toCSV(doc).split('\r\n');
    let repRow = lines.find(l => { const c = l.split(','); return c[2] === 'rev-1' && c[16] === 'rep'; });
    assert.ok(repRow, 'CSV sin fila de rep del set rev-1');
    assert.equal(repRow.split(',')[7], '100', 'la rep no exporta load 100: ' + repRow);
    /* edición puntual de carga se refleja en la exportación */
    const ed = await S.editSet(adapter, 'rev-1', { loadKg: 110 });
    assert.ok(ed.ok, 'editSet falló: ' + (ed && ed.error));
    doc = await store.exportAll(session.id);
    lines = S.toCSV(doc).split('\r\n');
    repRow = lines.find(l => { const c = l.split(','); return c[2] === 'rev-1' && c[16] === 'rep'; });
    assert.ok(repRow && repRow.split(',')[7] === '110', 'editSet no se reflejó en el CSV: ' + repRow);
    /* el historial ve la sesión cerrada antes de borrarla */
    const hist = await S.listHistory(adapter);
    const seen = hist.find(s => s.id === session.id);
    assert.ok(seen, 'listHistory no devolvió la sesión');
    assert.equal(seen.status, 'finished');
    /* deleteSet quita el set y sus reps en cascada */
    const del = await S.deleteSet(adapter, 'rev-1');
    assert.ok(del.ok, 'deleteSet falló');
    assert.equal(await adapter.get('sets', 'rev-1'), undefined, 'deleteSet dejó el set');
    assert.equal((await adapter.where('reps', 'setId', 'rev-1')).length, 0, 'deleteSet dejó reps colgando');
    /* deleteSession quita todo en cascada */
    const delS = await S.deleteSession(adapter, session.id);
    assert.ok(delS.ok, 'deleteSession falló');
    assert.equal(await adapter.get('sessions', session.id), undefined, 'deleteSession dejó la sesión');
    assert.equal((await adapter.where('blocks', 'sessionId', session.id)).length, 0, 'deleteSession dejó bloques');
    assert.equal((await adapter.where('sets', 'sessionId', session.id)).length, 0, 'deleteSession dejó sets');
    assert.equal((await adapter.all('reps')).length, 0, 'deleteSession dejó reps');
  });

  await test('createSession: una sola sesión activa por workspace', async () => {
    const a = memAdapter();
    const s1 = await S.createSession(a, { lift: 'squat' });
    const s2 = await S.createSession(a, { lift: 'bench' });
    const all = await a.all('sessions');
    const active = all.filter(s => s.status === 'active');
    assert.equal(active.length, 1, 'quedan varias sesiones activas');
    assert.equal(active[0].id, s2.session.id, 'la activa debe ser la última creada');
    const first = all.find(s => s.id === s1.session.id);
    assert.equal(first.status, 'finished', 'la sesión previa debe quedar cerrada');
  });

  /* --- regresiones de la revisión de sesiones/respaldo (P1) --- */
  function loadBoth() {
    const sb = { console, Promise, URL, JSON, Date, Math, Object, Set };
    sb.self = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(read('sessions.js'), sb);
    vm.runInContext(read('backup.js'), sb);
    return { S: sb.BARRA_SESSIONS, V: sb.VBT };
  }

  await test('saveReviewedSet: sesión borrada no deja filas huérfanas', async () => {
    const { S: SS } = loadBoth();
    const a = memAdapter();
    const { session, block } = await SS.createSession(a, { lift: 'squat' });
    await SS.deleteSession(a, session.id); /* borra sesión y bloque */
    const r = await SS.saveReviewedSet(a, session.id, { id: 'setX', blockId: null, loadKg: 100 }, [{ seq: 1, meanMs: 0.5 }], 'idem');
    assert.equal(r.ok, false, 'guardó pese a la sesión inexistente');
    assert.equal(r.recoverable, true);
    assert.equal((await a.all('sets')).length, 0, 'dejó un set huérfano');
    assert.equal((await a.all('reps')).length, 0, 'dejó una rep huérfana');
  });

  await test('restoreSessions: respaldo vacío es un no-op exitoso', async () => {
    const { V } = loadBoth();
    const a = memAdapter();
    const text = JSON.stringify({ format: 'barra-backup', version: 2, entries: {}, sessions: { sessions: [], blocks: [], sets: [], reps: [] } });
    const r = await V.restoreSessions(text, a);
    assert.equal(r.ok, true, 'respaldo vacío falló');
    assert.equal(r.sessions, 0);
  });

  await test('restoreSessions: dos sesiones activas conflictúan y force cierra la previa', async () => {
    const { V } = loadBoth();
    const a = memAdapter();
    await a.put('sessions', { id: 'A', status: 'active', startedAt: '2026-01-01T00:00:00Z' });
    const text = JSON.stringify({ format: 'barra-backup', version: 2, entries: {}, sessions: { sessions: [{ id: 'B', status: 'active', startedAt: '2026-02-01T00:00:00Z' }], blocks: [], sets: [], reps: [] } });
    const r1 = await V.restoreSessions(text, a);
    assert.equal(r1.ok, false && r1.conflict, 'no detectó el conflicto de activa');
    assert.equal(r1.conflict, true);
    assert.equal(r1.code, 'ACTIVE_SESSION');
    const r2 = await V.restoreSessions(text, a, { force: true });
    assert.equal(r2.ok, true, 'force no restauró');
    const all = await a.all('sessions');
    const active = all.filter(s => s.status === 'active');
    assert.equal(active.length, 1, 'quedan dos activas tras force');
    assert.equal(active[0].id, 'B');
    assert.equal(all.find(s => s.id === 'A').status, 'finished', 'la previa no se cerró');
  });

  await test('restoreSessions: reemplazar un set borra sus reps obsoletas', async () => {
    const { V } = loadBoth();
    const a = memAdapter();
    await a.put('sets', { id: 'S', blockId: null, loadKg: 100 });
    await a.put('reps', { id: 'R1', setId: 'S', seq: 1, meanMs: 0.5 });
    await a.put('reps', { id: 'R2', setId: 'S', seq: 2, meanMs: 0.6 }); /* obsoleta */
    const text = JSON.stringify({ format: 'barra-backup', version: 2, entries: {}, sessions: { sessions: [], blocks: [], sets: [{ id: 'S', blockId: null, loadKg: 100 }], reps: [{ id: 'R1', setId: 'S', seq: 1, meanMs: 0.5 }] } });
    const r = await V.restoreSessions(text, a, { force: true });
    assert.equal(r.ok, true);
    const reps = await a.where('reps', 'setId', 'S');
    assert.equal(reps.length, 1, 'quedaron reps obsoletas tras el reemplazo');
    assert.equal(reps[0].id, 'R1');
  });

  await test('compareSessions: reps excluidas dan delta null y la mezcla se flaggea', () => {
    const mk = (algo, included) => ({
      blocks: [{ id: 'b', sessionId: 's', lift: 'squat', variation: null }],
      sets: [{ id: 'set', blockId: 'b', loadKg: 100, view: 'side', algorithmVersion: algo }],
      reps: [{ id: 'r', setId: 'set', seq: 1, meanMs: 0.5, included }]
    });
    const r = S.compareSessions(mk('v1', false), mk('v2', false));
    assert.equal(r.matched.length, 1, 'perdió el grupo emparejado');
    assert.equal(r.matched[0].deltaBestMeanMs, null, 'delta debió ser null con reps excluidas');
    assert.equal(r.algoMismatch, true, 'no flaggeó la mezcla de versiones');
    /* fmt null-safe: el render no debe lanzar con delta null. */
    const fmt = x => x == null ? '—' : x.toFixed(2);
    assert.doesNotThrow(() => fmt(r.matched[0].deltaBestMeanMs));
  });

  /* --- regresiones de la QA 6382990229 (handlers UI de vbt.js) --- */
  /* Harness: carga vbt.js con DOM simulado, localStorage controlable y el
     adaptador de sesiones inyectado; los handlers se disparan como en la UI. */
  function mkLS() {
    const m = new Map();
    return {
      __m: m, __fail: false,
      get length() { return m.size; },
      key: i => [...m.keys()][i] ?? null,
      getItem: k => m.has(k) ? m.get(k) : null,
      setItem(k, v) { if (this.__fail) throw Object.assign(new Error('storage lleno'), { name: 'QuotaExceededError' }); m.set(k, String(v)); },
      removeItem: k => m.delete(k)
    };
  }
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r, 0)); };
  function loadVbt(opts) {
    opts = opts || {};
    const adapter = opts.adapter || memAdapter();
    const ls = opts.ls || mkLS();
    const els = {};
    const mkEl = () => ({
      value: '', hidden: false, disabled: false, textContent: '', innerHTML: '',
      children: [], dataset: {},
      checkValidity: () => true, reportValidity: () => true,
      classList: { toggle() {} },
      append(...c) { this.children.push(...c); },
      prepend(...c) { this.children.unshift(...c); },
      replaceChildren() { this.children.length = 0; },
      setAttribute() {}, removeAttribute() {}, scrollIntoView() {},
      closest: () => null
    });
    const $ = id => id === 'sessionDialog' ? null : (els[id] || (els[id] = mkEl()));
    const sb = { console, Promise, URL, JSON, Date, Math, Object, Set, Map, Number, String, Array, Boolean, localStorage: ls };
    sb.self = sb; sb.window = sb; sb.globalThis = sb;
    sb.$ = $;
    sb.document = { getElementById: $, createElement: () => mkEl(), querySelector: () => mkEl(), querySelectorAll: () => [] };
    sb.lift = 'Sentadilla'; sb.rearView = false; sb.fmt = sb.measureText = v => String(v);
    sb.reps = []; sb.all = []; sb.example = false; sb.warning = false; sb.busy = false; sb.points = [];
    sb.viewName = () => 'Perfil';
    sb.__prompt = null; sb.__markSaved = 0;
    /* confirm=false -> askSessionMode elige 'nueva' (el diálogo no existe). */
    sb.confirm = () => false;
    sb.prompt = () => sb.__prompt;
    sb.BARRA_MARK_SAVED = () => { sb.__markSaved++; };
    sb.BARRA_IDB = { open: async () => adapter };
    vm.createContext(sb);
    vm.runInContext(read('sessions.js'), sb);
    vm.runInContext(read('backup.js'), sb);
    vm.runInContext(read('vbt.js'), sb);
    return { sb, els, adapter, ls };
  }
  const series = (els, sb, n, mean, kg) => {
    sb.reps = Array.from({ length: n }, (_, i) => ({ mean, peak: mean + 0.1, t: i, dist: 0.4, duration: 1.2 }));
    sb.all = sb.reps.slice();
    /* la carga real la lee el analizador del input kg (metrics spreads config). */
    sb.$('kg').value = String(kg); sb.$('rpe').value = '7';
  };

  await test('Sentadilla: ambos ángulos comparten objetivos y conservan los historiales por separado', async () => {
    const {sb, els, ls} = loadVbt();
    await settle();
    const side = 'barra.2.Sentadilla', rear = side + '.rear';
    ls.setItem(rear, JSON.stringify({goal:.48, limit:12, rm:220, mvt:.19, entries:[{kg:170,best:.52}]}));
    const targets = () => ['goal','limit','rm','mvt'].map(id => els[id].value);
    sb.loadProfile();
    assert.deepEqual(targets(), [.48,12,220,.19]);
    ls.setItem(side, JSON.stringify({goal:.43,limit:null,rm:230,entries:[{kg:180,best:.46}]}));
    sb.rearView=true;
    sb.loadProfile();
    assert.equal(els.targetLift.value,'Sentadilla');
    assert.deepEqual(targets(), [.43,12,230,.19]);
    assert.match(els.history.children[0].textContent,/170 kg/);
    els.goal.value='0.50';
    els.limit.value='';
    els.rm.value='235';
    els.mvt.value='0.2';
    els.goal.oninput();
    els.mass.value='150';
    els.speed.value='0.6';
    els.add.onclick();
    sb.rearView=false;
    sb.loadProfile();
    assert.deepEqual(targets(), [.5,'',235,.2]);
    assert.equal(els.history.children.length,1);
    assert.match(els.history.children[0].textContent,/180 kg/);
    els.goal.value='0.44';
    els.goal.oninput();
    const backup = JSON.parse(sb.VBT.exportBackup());
    const restored = mkLS();
    for(const [id,value] of Object.entries(backup.entries))restored.setItem(id,value);
    const next = loadVbt({ls:restored});
    await settle();
    next.sb.rearView=true;
    next.sb.loadProfile();
    assert.equal(next.els.goal.value,.44);
    assert.equal(next.els.limit.value,'');
    assert.equal(next.els.history.children.length,2);
  });

  await test('Objetivos: editar otro ejercicio conserva el historial, el respaldo y la serie activa', async () => {
    const {sb, els, ls, adapter} = loadVbt();
    await settle();
    await els.newSession.onclick();
    const select = lift => {
      els.targetLift.value = lift;
      els.targetLift.onchange();
    };
    els.goal.value = '0.51';
    els.goal.oninput();
    select('Banca');
    els.goal.value = '0.42';
    els.mvt.value = '0.18';
    els.mass.value = '100';
    els.speed.value = '0.46';
    els.add.onclick();
    els.limit.value = '12';
    els.limit.oninput();
    const backup = JSON.parse(sb.VBT.exportBackup());
    const bench = JSON.parse(backup.entries['barra.2.Banca']);
    assert.equal(bench.entries[0].kg, 100);
    assert.equal(bench.mvt, 0.18);
    assert.equal(bench.limit, 12);
    assert.equal(bench.goal, 0.42);
    assert.equal(JSON.parse(backup.entries['barra.2.Sentadilla']).entries.length, 0);
    series(els, sb, 2, 0.5, 190);
    await els.saveSet.onclick();
    const [set] = await adapter.all('sets');
    assert.equal(set.targetVelocityMs, 0.51);
    assert.equal(set.lossLimitPct, null);
    assert.equal(ls.getItem('barra.2.Banca'), backup.entries['barra.2.Banca']);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0].kg, 190);
    select('Peso muerto');
    assert.equal(els.history.children.length, 0);
    select('Banca');
    assert.equal(els.history.children.length, 1);
    els.goal.value = '';
    els.goal.oninput();
    assert.equal(JSON.parse(ls.getItem('barra.2.Banca')).goal, null);
  });

  await test('QA 6382990229-1: dos lifts en la misma sesión resuelven su propio bloque', async () => {
    const { sb, els, adapter } = loadVbt();
    await settle();
    /* sesión activa vía handler UI (confirm=true -> nueva) */
    await els.newSession.onclick();
    const sess = (await adapter.all('sessions'))[0];
    assert.equal(sess.status, 'active');
    /* double de sentadilla 190 en el bloque inicial */
    series(els, sb, 2, 0.5, 190);
    await els.saveSet.onclick();
    /* cambio de lift a Banca dentro de la MISMA sesión: triple 100 */
    sb.lift = 'Banca'; series(els, sb, 3, 0.4, 100);
    await els.saveSet.onclick();
    const blocks = await adapter.all('blocks');
    assert.equal(blocks.length, 2, 'debió haber un bloque por lift: ' + blocks.length);
    const bS = blocks.find(b => b.lift === 'Sentadilla'), bB = blocks.find(b => b.lift === 'Banca');
    assert.ok(bS && bB && bS.id !== bB.id, 'bloques por lift mal creados');
    const sets = await adapter.all('sets');
    assert.equal(sets.length, 2);
    const setS = sets.find(s => s.loadKg === 190), setB = sets.find(s => s.loadKg === 100);
    assert.equal(setS.blockId, bS.id, 'el double de sentadilla colgó del bloque equivocado');
    assert.equal(setB.blockId, bB.id, 'el triple de banca colgó del bloque de sentadilla');
    /* CSV: cada rep lleva el lift de SU bloque */
    const doc = await sb.BARRA_SESSIONS.createStore(adapter).exportAll(sess.id);
    const rows = sb.BARRA_SESSIONS.toCSV(doc).split('\r\n').slice(1);
    const rowS = rows.filter(r => r.split(',')[7] === '190');
    const rowB = rows.filter(r => r.split(',')[7] === '100');
    assert.equal(rowS.length, 2, 'filas de sentadilla: ' + rowS.length);
    assert.equal(rowB.length, 3, 'filas de banca: ' + rowB.length);
    assert.ok(rowS.every(r => r.split(',')[4] === 'Sentadilla'), 'CSV sentadilla mal etiquetado: ' + rowS[0]);
    assert.ok(rowB.every(r => r.split(',')[4] === 'Banca'), 'CSV banca mal etiquetado: ' + rowB[0]);
    /* bloques repetidos explícitos: elección determinista por posición */
    await adapter.put('blocks', { id: 'blk-rep', sessionId: sess.id, lift: 'Sentadilla', variation: null, position: 9 });
    sb.lift = 'Sentadilla'; series(els, sb, 2, 0.45, 210);
    await els.saveSet.onclick();
    const setS2 = (await adapter.all('sets')).find(s => s.loadKg === 210);
    assert.equal(setS2.blockId, bS.id, 'con bloques repetidos eligió otro que el de menor posición');
  });

  await test('QA 6382990229-2: fallo de perfil deshace el append y mantiene la revisión pendiente', async () => {
    const ls = mkLS();
    const { sb, els, adapter } = loadVbt({ ls });
    await settle();
    ls.__fail = true; /* sin sesión activa: QuotaExceededError en cada setItem */
    series(els, sb, 1, 0.5, 190);
    await els.saveSet.onclick();
    /* no reportó éxito: sin MARK_SAVED, botón habilitado, revisión pendiente */
    assert.equal(sb.__markSaved, 0, 'marcó saved pese al fallo de storage');
    assert.equal(els.saveSet.disabled, false, 'deshabilitó Save pese al fallo');
    assert.ok(/pendiente/.test(els.saved.textContent), 'no anunció pendiente: ' + els.saved.textContent);
    /* el append in-memory se deshizo: storage y perfil sin la entrada */
    assert.equal(ls.getItem('barra.2.Sentadilla'), null, 'escribió el perfil pese al fallo');
    assert.equal(els.history.children.length, 0, 'quedó una entrada fantasma en el perfil');
    /* dirección 1: storage sigue caído -> el reintento tampoco commitea */
    assert.equal(await sb.BARRA_RETRY_LAST_SET(), false, 'el reintento reportó éxito con storage caído');
    assert.equal(sb.__markSaved, 0);
    assert.equal(ls.getItem('barra.2.Sentadilla'), null);
    /* dirección 2: storage recuperado + reload -> el reintento commitea una vez */
    ls.__fail = false;
    const h2 = loadVbt({ ls, adapter });
    await settle(h2.sb);
    series(h2.els, h2.sb, 1, 0.5, 190);
    await h2.els.saveSet.onclick();
    assert.equal(h2.sb.__markSaved, 1, 'no marcó saved tras el reintento exitoso');
    assert.equal(h2.els.saveSet.disabled, true);
    const prof = JSON.parse(ls.getItem('barra.2.Sentadilla'));
    assert.equal(prof.entries.length, 1, 'el reintento duplicó la contribución: ' + prof.entries.length);
    assert.ok(prof.entries[0].revId, 'la contribución no quedó vinculada por revId');
    assert.equal(new Set(prof.entries.map(e => e.revId)).size, 1, 'revIds duplicados');
  });

  await test('QA 6382990229-3: editar carga valida el rango del analizador y preserva el export', async () => {
    const { sb, els, adapter, ls } = loadVbt();
    await settle();
    await els.newSession.onclick();
    const sess = (await adapter.all('sessions'))[0];
    series(els, sb, 1, 0.5, 190);
    await els.saveSet.onclick();
    const set0 = (await adapter.all('sets'))[0];
    const clickEdit = async v => {
      sb.__prompt = v;
      await els.sessionHistory.onclick({ target: { closest: () => ({ dataset: { act: 'edit', id: sess.id } }) } });
    };
    /* inválida: texto -> preserva la carga previa y no toca ningún store */
    await clickEdit('abc');
    assert.equal((await adapter.get('sets', set0.id)).loadKg, 190, 'cargó NaN/null pese a entrada inválida');
    assert.ok(/inválida/.test(els.sessionStatus.textContent), 'no avisó: ' + els.sessionStatus.textContent);
    /* inválidas: fuera de rango por abajo y por arriba */
    await clickEdit('0');
    assert.equal((await adapter.get('sets', set0.id)).loadKg, 190);
    await clickEdit('1501');
    assert.equal((await adapter.get('sets', set0.id)).loadKg, 190);
    /* el perfil también conserva su kg */
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0].kg, 190);
    /* válida: 200 -> set y perfil siguen la carga */
    await clickEdit('200');
    assert.equal((await adapter.get('sets', set0.id)).loadKg, 200);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0].kg, 200);
    /* el export propio sigue siendo restaurable (kg numérico finito) */
    const text = sb.VBT.exportBackup(null);
    ls.removeItem('barra.2.Sentadilla'); /* sin conflicto previo */
    const chk = sb.VBT.checkBackup(text);
    assert.ok(chk.ok, 'el export ya no es restaurable: ' + JSON.stringify(chk));
  });

  await test('QA 6382990229-4: reopen enruta por reopenSession (tx única)', async () => {
    const { sb, els, adapter } = loadVbt();
    await settle();
    /* sesión A activa; B se crea después y cierra A */
    await els.newSession.onclick();
    const A = (await adapter.all('sessions'))[0];
    await els.newSession.onclick();
    const B = (await adapter.all('sessions')).find(s => s.id !== A.id);
    assert.equal((await adapter.get('sessions', A.id)).status, 'finished');
    /* reabrir A por el handler de delegación del historial */
    await els.sessionHistory.onclick({ target: { closest: () => ({ dataset: { act: 'reopen', id: A.id } }) } });
    const a2 = await adapter.get('sessions', A.id);
    assert.equal(a2.status, 'active', 'reopen no dejó la sesión activa');
    assert.equal(a2.finishedAt, null);
    assert.equal((await adapter.get('sessions', B.id)).status, 'finished', 'la otra activa no se cerró');
    assert.ok(/reabierta/.test(els.sessionStatus.textContent), 'no anunció la reapertura: ' + els.sessionStatus.textContent);
    /* la sesión reabierta queda activa en la UI: un guardado va para ella */
    series(els, sb, 1, 0.5, 150);
    await els.saveSet.onclick();
    const set = (await adapter.all('sets'))[0];
    assert.equal(set.sessionId, A.id, 'el set no fue a la sesión reabierta');
  });

  await test('summarizeSet: pérdida final ordena por seq numérico, no por índice', () => {
    /* Rep 10 a 0.25 y reps 1–9 a 0.50, pero en orden de índice la 10 va primera:
       sin orden por seq la pérdida salía 0%; con orden debe ser 50%. */
    const reps = [{ seq: 10, meanMs: 0.25, included: true }]
      .concat(Array.from({ length: 9 }, (_, i) => ({ seq: i + 1, meanMs: 0.5, included: true })));
    const sum = S.summarizeSet({ loadKg: 100 }, reps);
    assert.equal(sum.bestMeanMs, 0.5, 'mejor mal');
    assert.ok(Math.abs(sum.finalLossPct - 50) < 1e-9, 'pérdida final mal ordenada: ' + sum.finalLossPct);
  });

  await test('restoreExcluded: sincroniza perfil aunque no haya reps que reincorporar', async () => {
    /* Sandbox propio con un localStorage controlable: syncProfileEntry lee el
       localStorage del contexto de sessions.js, no el global de Node. */
    const m = new Map();
    const ls = {
      get length() { return m.size; },
      key: i => [...m.keys()][i] ?? null,
      getItem: k => m.has(k) ? m.get(k) : null,
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: k => m.delete(k)
    };
    ls.setItem('barra.2.Sentadilla', JSON.stringify({ entries: [{ revId: 'set1', kg: 100, best: 0.4, n: 1, loss: null }] }));
    const sb = { console, Promise, URL, JSON, Date, Math, Object, Set, localStorage: ls };
    vm.createContext(sb);
    vm.runInContext(read('sessions.js'), sb);
    const SS = sb.BARRA_SESSIONS;
    const adapter = memAdapter();
    await adapter.put('sessions', { id: 's1', status: 'active' });
    await adapter.put('sets', { id: 'set1', sessionId: 's1', blockId: null, loadKg: 100 });
    await adapter.put('reps', { id: 'r1', setId: 'set1', seq: 1, meanMs: 0.5, included: true });
    const res = await SS.restoreExcluded(adapter, 's1');
    assert.equal(res.ok, true);
    assert.equal(res.restored, 0, 'no debía reincorporar nada');
    /* Aun con 0 reps recuperadas, el perfil se sincroniza al summary real. */
    const prof = JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0];
    assert.equal(prof.best, 0.5, 'perfil quedó stale tras restore sin flips');
    assert.equal(prof.n, 1);
  });


  await test('fresh identical analyses are separate sets, including across sessions', async () => {
    const { sb, els, ls, adapter } = loadVbt();
    await settle();
    await els.newSession.onclick();
    const A = (await adapter.all('sessions'))[0];
    for (let i=0;i<3;i++) {
      series(els,sb,2,0.5,190); sb.$('variation').value='pausa';
      await els.saveSet.onclick();
    }
    sb.lift='Banca';
    for (let i=0;i<3;i++) {
      series(els,sb,3,0.4,100); sb.$('variation').value='spoto';
      await els.saveSet.onclick();
    }
    const doc=await sb.BARRA_SESSIONS.createStore(adapter).exportAll(A.id);
    assert.equal(doc.blocks.length,2);
    assert.equal(doc.sets.length,6);
    assert.equal(doc.reps.length,15);
    assert.equal(sb.BARRA_SESSIONS.sessionVolume(doc.blocks,doc.sets,doc.reps),2040);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries.length,3);
    await els.finishSession.onclick();
    const next=loadVbt({adapter,ls}); await settle();
    await next.els.newSession.onclick();
    const B=(await adapter.all('sessions')).find(s=>s.id!==A.id);
    series(next.els,next.sb,2,0.5,190); next.sb.$('variation').value='pausa';
    await next.els.saveSet.onclick();
    assert.equal((await adapter.all('sets')).filter(s=>s.sessionId===A.id).length,6);
    assert.equal((await adapter.all('sets')).filter(s=>s.sessionId===B.id).length,1);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries.length,4);
    next.sb.confirm=()=>true;
    const button={dataset:{act:'delete',id:B.id}};
    await next.els.sessionHistory.onclick({target:{closest:()=>button}});
    assert.equal((await adapter.all('sets')).filter(s=>s.sessionId===B.id).length,0);
    assert.equal((await adapter.all('sets')).filter(s=>s.sessionId===A.id).length,6);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries.length,3);
  });

  await test('reloading a pending save cannot substitute an independent analysis; retry selects its ID', async () => {
    const h=loadVbt(); await settle();
    await h.els.newSession.onclick();
    const tx=h.adapter.tx.bind(h.adapter);
    h.adapter.tx=async ops=>{ if(ops.some(o=>o.store==='sets'))throw Error('abort'); return tx(ops); };
    series(h.els,h.sb,2,0.5,190); await h.els.saveSet.onclick();
    const pending=JSON.parse(h.ls.getItem([...h.ls.__m.keys()].find(k=>k.startsWith('barra.pending.op.'))));
    h.adapter.tx=tx;
    const next=loadVbt({adapter:h.adapter,ls:h.ls}); await settle();
    series(next.els,next.sb,2,0.5,165); next.sb.$('variation').value='box';
    await next.els.saveSet.onclick();
    let sets=await h.adapter.all('sets');
    assert.equal(sets.length,1);
    assert.equal(sets[0].loadKg,165);
    assert.equal(sets[0].variation,'box');
    assert.notEqual(sets[0].id,pending.id);
    assert.equal(await next.sb.BARRA_RETRY_LAST_SET(pending.id),true);
    sets=await h.adapter.all('sets');
    assert.equal(sets.length,2);
    assert.equal(sets.find(s=>s.id===pending.id).loadKg,190);
    assert.equal(JSON.parse(h.ls.getItem('barra.2.Sentadilla')).entries.length,2);
  });

  await test('bench: pending candidates never enter history, CSV, recovery or the profile', async () => {
    const { sb, els, adapter, ls } = loadVbt();
    await settle();
    sb.lift = 'Banca';
    await els.newSession.onclick();
    series(els, sb, 1, 0.5, 100);
    const confirmed = sb.reps[0];
    // Only a deliberate exclusion is eligible for restoration in history.
    sb.all = [
      { ...confirmed, reason: 'Sin descenso previo', mean: 1.2 },
      confirmed,
      { ...confirmed, excluded: true, mean: 0.4 },
      { ...confirmed, reason: 'Edición manual', dist: -0.12, mean: -0.2 }
    ];
    assert.equal(sb.exportData().length, 2);
    await els.saveSet.onclick();
    const [set] = await adapter.all('sets');
    const reps = await adapter.all('reps');
    assert.deepEqual(reps.map(r => r.seq), [2, 3]);
    assert.equal(reps[0].included, true);
    assert.equal(reps[1].included, false);
    assert.equal(set.n, 1);
    const profile = JSON.parse(ls.getItem('barra.2.Banca')).entries[0];
    assert.equal(profile.n, 1);
    assert.equal(profile.best, 0.5);
    const doc = await sb.BARRA_SESSIONS.createStore(adapter).exportAll(set.sessionId);
    assert.equal(sb.BARRA_SESSIONS.toCSV(doc).trim().split('\r\n').length, 3);
    await sb.BARRA_SESSIONS.restoreExcluded(adapter, set.sessionId);
    const recovered = await adapter.all('reps');
    assert.equal(recovered.filter(r => r.included).length, 2);
    assert.ok(recovered.every(r => r.meanMs > 0 && r.meanMs <= 0.5));
  });

  await test('same analysis cannot duplicate a successful save on a subsequent click', async () => {
    const {sb,els,adapter,ls}=loadVbt(); await settle();
    await els.newSession.onclick(); series(els,sb,2,0.5,190);
    await els.saveSet.onclick(); await els.saveSet.onclick();
    assert.equal((await adapter.all('sets')).length,1);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries.length,1);
  });

  await test('existing set ID cannot be moved into another workout', async () => {
    const a=memAdapter();
    await a.put('sessions',{id:'A',status:'finished'});
    await a.put('sessions',{id:'B',status:'active'});
    await a.put('sets',{id:'same',sessionId:'A',blockId:null,loadKg:190});
    const res=await S.saveReviewedSet(a,'B',{blockId:null,loadKg:165},[{seq:1,meanMs:.5}],'same');
    assert.equal(res.ok,false);
    assert.equal((await a.get('sets','same')).sessionId,'A');
    assert.equal((await a.all('reps')).length,0);
  });

  await test('aborted recovery transaction does not publish uncommitted profile metrics', async () => {
    const {sb,ls,adapter}=loadVbt(); await settle();
    await adapter.put('sessions',{id:'A',status:'active'});
    await adapter.put('sets',{id:'set1',sessionId:'A',loadKg:190,bestMeanMs:.4,n:1,lossPct:0});
    await adapter.put('reps',{id:'r1',setId:'set1',seq:1,meanMs:.5,included:false});
    await adapter.put('reps',{id:'r2',setId:'set1',seq:2,meanMs:.4,included:true});
    ls.setItem('barra.2.Sentadilla',JSON.stringify({entries:[{revId:'set1',kg:190,best:.4,n:1,loss:0}]}));
    /* runTx mirrors the production boundary: writes are queued and reads
       are cloned; rejection after the callback discards all queued ops. */
    let abort=true;
    adapter.runTx=async (names,fn)=>{
      const ops=[],clone=x=>JSON.parse(JSON.stringify(x));
      const value=await fn({
        all:async k=>clone(await adapter.all(k)),
        where:async (k,i,v)=>clone(await adapter.where(k,i,v)),
        get:async (k,id)=>clone(await adapter.get(k,id)??null),
        put:(k,obj)=>ops.push({store:k,obj:clone(obj)}),
        remove:(k,id)=>ops.push({del:k,id})
      });
      if(abort)throw Error('abort after enqueue');
      await adapter.tx(ops); return value;
    };
    await assert.rejects(sb.BARRA_SESSIONS.restoreExcluded(adapter,'A'),/abort after enqueue/);
    assert.equal((await adapter.get('sets','set1')).n,1);
    assert.equal((await adapter.get('reps','r1')).included,false);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0].n,1);
    abort=false;
    await sb.BARRA_SESSIONS.restoreExcluded(adapter,'A');
    assert.equal((await adapter.get('sets','set1')).n,2);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0].n,2);
  });

  await test('history exposes saved targets and allows restoring one selected rep', async () => {
    const {sb,els,adapter,ls}=loadVbt(); await settle();
    await els.newSession.onclick();
    const session=(await adapter.all('sessions'))[0];
    series(els,sb,3,0.5,190); els.goal.value='0.42'; els.rm.value='230';
    sb.reps=[sb.all[2]];
    await els.saveSet.onclick();
    const set=(await adapter.all('sets'))[0];
    els.goal.value='0.59'; els.rm.value='250';
    await els.histSessions.onclick();
    const walk=el=>[el,...el.children.flatMap(walk)];
    const nodes=walk(els.sessionHistory);
    assert.ok(nodes.some(e=>e.textContent.includes('0.42')&&e.textContent.includes('230')), 'missing stored target/1RM');
    const rep=(await adapter.where('reps','setId',set.id)).find(r=>r.seq===1);
    const button=nodes.find(e=>e.dataset.repId===rep.id);
    assert.ok(button,'missing per-rep action');
    await els.sessionHistory.onclick({target:{closest:()=>button}});
    assert.equal((await adapter.get('reps',rep.id)).included,true);
    assert.equal((await adapter.where('reps','setId',set.id)).filter(r=>r.included).length,2);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0].n,2);
  });

  await test('excluding every historical rep preserves a restorable backup and excludes it from the model', async () => {
    const {sb,els,adapter,ls}=loadVbt(); await settle();
    await els.newSession.onclick();
    const session=(await adapter.all('sessions'))[0];
    series(els,sb,1,0.5,190); await els.saveSet.onclick();
    const set=(await adapter.all('sets'))[0];
    const rep=(await adapter.all('reps'))[0];
    await sb.BARRA_SESSIONS.setRepIncluded(adapter,session.id,set.id,rep.id,false);
    const entry=JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0];
    assert.equal(entry.best,null);
    assert.equal(entry.n,0);
    assert.equal(entry.loss,null);
    assert.equal(sb.model([entry],null).n,0);
    const doc=await sb.BARRA_SESSIONS.createStore(adapter).exportAll();
    assert.equal(sb.VBT.importBackup(sb.VBT.exportBackup(doc),{force:true}).ok,true);
    await sb.BARRA_SESSIONS.setRepIncluded(adapter,session.id,set.id,rep.id,true);
    assert.equal(JSON.parse(ls.getItem('barra.2.Sentadilla')).entries[0].n,1);
  });



  await test('editSet: valida padre en tx y no resucita un set borrado', async () => {
    const adapter = memAdapter();
    await adapter.put('sessions', { id: 's1', status: 'active' });
    await adapter.put('blocks', { id: 'b1', sessionId: 's1', lift: 'Sentadilla' });
    await adapter.put('sets', { id: 'set1', sessionId: 's1', blockId: 'b1', loadKg: 190 });
    /* edición válida dentro de la tx */
    const ok = await S.editSet(adapter, 'set1', { loadKg: 200 });
    assert.equal(ok.ok, true);
    assert.equal((await adapter.get('sets', 'set1')).loadKg, 200);
    /* set inexistente -> fallo explícito, sin lanzar */
    const miss = await S.editSet(adapter, 'nope', { loadKg: 1 });
    assert.equal(miss.ok, false);
    /* bloque inexistente -> rechazo recuperable */
    await adapter.put('sets', { id: 'set2', sessionId: 's1', blockId: 'bx', loadKg: 100 });
    const bad = await S.editSet(adapter, 'set2', { loadKg: 110 });
    assert.equal(bad.ok, false, 'aceptó un bloque inexistente');
  });

  await test('deleteSession: la tombstone entra en la tx de producción (scope enforced)', async () => {
    const adapter = memAdapter();
    await adapter.put('sessions', { id: 's1', status: 'active' });
    await adapter.put('blocks', { id: 'b1', sessionId: 's1', lift: 'Sentadilla' });
    await adapter.put('sets', { id: 'set1', sessionId: 's1', blockId: 'b1', loadKg: 190 });
    await adapter.put('reps', { id: 'r1', setId: 'set1', seq: 1, meanMs: 0.5 });
    /* runTx que EXIGE que cada store escrito esté en el scope de la tx. */
    const SCOPE = ['sessions', 'blocks', 'sets', 'reps', 'tomb'];
    adapter.runTx = async (names, fn) => {
      for (const n of names) if (!SCOPE.includes(n)) throw new Error('scope inválido ' + n);
      const ops = [];
      const value = await fn({
        all: async k => adapter.all(k),
        where: async (k, i, v) => adapter.where(k, i, v),
        get: async (k, id) => adapter.get(k, id),
        put: (k, obj) => { if (!names.includes(k)) throw new Error('objectStore ' + k + ' is not in transaction scope'); ops.push({ store: k, obj }); },
        remove: (k, id) => { if (!names.includes(k)) throw new Error('objectStore ' + k + ' is not in transaction scope'); ops.push({ del: k, id }); }
      });
      await adapter.tx(ops);
      return value;
    };
    const res = await S.deleteSession(adapter, 's1');
    assert.ok(res.ok, 'deleteSession falló con scope enforced: ' + (res && res.error));
    assert.equal((await adapter.all('sessions')).length, 0);
    assert.equal((await adapter.all('sets')).length, 0);
    const tomb = await adapter.all('tomb');
    assert.equal(tomb.length, 1, 'no quedó tombstone');
    assert.ok(tomb[0].setIds.includes('set1'), 'tombstone sin el id borrado');
  });

  await test('sesiones locales retroactivas: dos en el mismo día, filtros por bloque y edición de metadatos', async () => {
    const a = memAdapter();
    const opts = { startedAt: '2024-04-30T23:45', title: 'Doble', notes: 'Descanso' };
    const {session:s} = await S.createSession(a, opts);
    assert.equal(s.localDate, '2024-04-30');
    assert.equal(s.startedAt, new Date(opts.startedAt).toISOString());
    assert.equal(s.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
    assert.ok(s.createdAt && s.updatedAt && s.title === opts.title && s.notes === opts.notes);
    const reps = [{seq:1, meanMs:0.5234567}];
    for (const [lift,variation] of [['Sentadilla','pausa'],['Banca','spoto']]) {
      await S.saveReviewedSet(a,s.id,{resolveBlock:true,loadKg:100,lift,variation},reps,lift);
    }
    await S.editSession(a,s.id,{title:'Corregida',notes:'Día 1'});
    await S.finishSession(a,s.id);
    const {session:t} = await S.createSession(a,{...opts,startedAt:'2024-04-30T23:55'});
    const restarted = load();
    assert.deepEqual((await restarted.listHistory(a,{from:s.localDate,to:s.localDate})).map(x=>x.id),[t.id,s.id]);
    assert.equal((await restarted.listHistory(a,{from:'2024-05-01'})).length,0);
    const [found] = await restarted.listHistory(a,{lift:'Banca',variation:'spoto'});
    assert.equal(found.title,'Corregida');
    assert.equal(found.notes,'Día 1');
    assert.equal(found.status,'finished');
    assert.equal((await restarted.listHistory(a,{lift:'Banca',variation:'pausa'})).length,0);
    assert.equal((await restarted.listHistory(a,{variation:'__base__'})).length,0);
    await assert.rejects(S.createSession(a,{startedAt:'sin fecha'}));
    assert.equal((await a.get('sessions',t.id)).status,'active');
  });

  await test('bloques repetidos, reanálisis explícito y borrado individual mantienen identidad y orden', async () => {
    const a = memAdapter(), {session:s} = await S.createSession(a);
    const base = {resolveBlock:true, lift:'Banca', variation:'spoto', view:'Perfil', loadKg:100,
      notes:'Técnica', rpe:7, targetVelocityMs:.42, analysisStatus:'complete', includeInProfile:true};
    const reps = [{seq:1, meanMs:.51123}, {seq:2, meanMs:.41}];
    const save = (id,patch={},rs=reps) => S.saveReviewedSet(a,s.id,{...base,...patch},rs,id);
    for (const analysisStatus of ['partial','simulated']) assert.equal((await save('bad',{analysisStatus})).ok,false);
    assert.equal((await a.all('blocks')).length,0);
    const first = (await save('z')).set;
    const second = (await save('b',{newBlock:true})).set;
    const third = (await save('a')).set;
    assert.notEqual(first.blockId,second.blockId);
    assert.equal(second.blockId,third.blockId);
    assert.equal(third.position,2);
    const replace = {replaceSetId:'b', rpe:null, notes:null};
    assert.equal((await save('r',{...replace,view:'¾ trasero'})).ok,false);
    const result = await save('r',replace,[{seq:1,meanMs:.612345}]);
    assert.ok(result.ok);
    assert.equal(result.set.id,'b');
    assert.equal(result.set.lastReviewId,'r');
    assert.equal(result.set.position,second.position);
    assert.equal(result.set.blockId,second.blockId);
    assert.equal(result.set.notes,'Técnica');
    assert.equal(result.set.rpe,7);
    assert.equal((await a.where('reps','setId','b')).length,1);
    assert.equal((await S.editSet(a,'b',{rpe:11})).ok,false);
    await S.editSet(a,'b',{loadKg:110,rpe:8.5,notes:'OK'});
    const retry = await save('r',replace);
    assert.equal(retry.set.loadKg,110);
    assert.equal(retry.set.rpe,8.5);
    assert.equal(retry.set.notes,'OK');
    assert.equal(retry.set.targetVelocityMs,.42);
    assert.equal((await a.where('reps','setId','b'))[0].meanMs,.612345);
    assert.equal((await a.all('sets')).length,3);
    assert.equal((await S.deleteSet(a,'b','otra')).ok,false);
    await S.deleteSet(a,'b',s.id);
    assert.equal((await a.where('reps','setId','b')).length,0);
    assert.equal((await a.all('tomb'))[0].setIds[0],'b');
    assert.equal((await save('b')).ok,false,'un reintento obsoleto resucitó la serie borrada');
    assert.equal((await a.all('sets')).length,2);
  });

  await test('migración y asignación explícita conservan la vista, el perfil y el resumen sin inventar reps', async () => {
    const a = memAdapter(), ls = mkLS(), k = 'barra.2.Sentadilla.rear';
    ls.setItem(k,JSON.stringify({goal:.43,entries:[
      {kg:190,best:.51,n:2,loss:6,date:'1/2/2020'}, {kg:180,best:.54,revId:'standalone'}
    ]}));
    await S.initSessions(a,ls);
    await S.initSessions(a,ls);
    const [row] = await a.all('sets');
    assert.equal((await a.all('sets')).length,1);
    assert.equal(row.lift,'Sentadilla');
    assert.equal(row.view,'¾ trasero');
    const profile = JSON.parse(ls.getItem(k));
    assert.equal(profile.entries[0].revId,row.id);
    assert.equal(profile.entries[1].revId,'standalone');
    assert.equal(profile.goal,.43);
    const store = S.createStore(a);
    const csv = S.toCSV(await store.exportAll());
    assert.ok(csv.includes(',Sentadilla,,¾ trasero,190,'));
    const {session:s} = await S.createSession(a);
    assert.ok((await S.assignLegacy(a,row.id,s.id,{variation:'pausa'})).ok);
    assert.equal((await S.assignLegacy(a,row.id,s.id,{})).ok,false);
    const doc = await store.exportAll(s.id);
    assert.equal(doc.blocks[0].variation,'pausa');
    assert.equal(doc.reps.length,0);
    assert.equal(doc.sets[0].bestMeanMs,.51);
    assert.equal(S.sessionVolume(doc.blocks,doc.sets,doc.reps),380);
  });

  await test('respaldo: rechaza bloques sin padre, sets cruzados y referencias inválidas antes de force', async () => {
    const {V} = loadBoth(), a = memAdapter();
    const doc = buildDoc({blocks:[{lift:'Banca',sets:[{kg:95,reps:1,mean:.4}]}]});
    doc.sessions = [doc.session,{id:'s2',status:'finished'}];
    await a.put('sessions',{id:'s1',status:'finished'});
    for (const mutate of [
      d=>delete d.blocks[0].sessionId, d=>{d.sets[0].sessionId='s2'}, d=>{d.sets[0].sessionId='otra'},
      d=>{d.reps={}}, d=>{d.reps[0].id=''}, d=>{d.sessions[1].status='active'}
    ]) {
      const d = structuredClone(doc);
      mutate(d);
      const text = JSON.stringify({format:'barra-backup',version:2,sessions:d});
      assert.equal((await V.checkSessions(text,a)).conflict,undefined);
      assert.equal((await V.restoreSessions(text,a,{force:true})).ok,false);
      assert.equal((await a.get('sessions','s1')).status,'finished');
      assert.equal((await a.all('sets')).length,0);
    }
  });

  await test('respaldo: la exportación conserva orden, objetivos y exclusiones aunque el índice devuelva por ID', async () => {
    const {V} = loadBoth(), a = memAdapter(), b = memAdapter();
    const {session} = await S.createSession(a);
    const set = {resolveBlock:true,lift:'Sentadilla',variation:'pausa',view:'Perfil',loadKg:190,targetVelocityMs:.42,ref1RM:230};
    const reps = [{seq:2,meanMs:.5123456},{seq:10,meanMs:.3,included:false}];
    for (const id of ['z','a']) await S.saveReviewedSet(a,session.id,set,reps,id);
    const doc = await S.createStore(a).exportAll();
    const text = JSON.stringify({format:'barra-backup',version:2,sessions:doc});
    assert.ok((await V.restoreSessions(text,b)).ok);
    const all = b.all;
    b.all = async store => (await all(store)).sort((x,y)=>x.id.localeCompare(y.id));
    const restored = await S.createStore(b).exportAll();
    assert.deepEqual(restored,JSON.parse(JSON.stringify(doc)));
    assert.deepEqual(restored.reps.map(r=>r.seq),[2,10,2,10]);
    const cmp = S.compareSessions(doc,restored);
    assert.equal(cmp.matched[0].deltaBestMeanMs,0);
    restored.sets[0].view='¾ trasero';
    assert.equal(S.compareSessions(doc,restored).unmatched.length,1);
    restored.blocks[0].variation=null;
    assert.equal(S.compareSessions(doc,restored).matched.length,0);
  });

  await test('PWA: importar v1 dos veces conserva el vínculo, cancelar o fallar no modifica perfiles ni sesiones', async () => {
    const adapter = memAdapter(), ls = mkLS();
    const k = 'barra.2.Sentadilla';
    await S.initSessions(adapter, ls);
    const text = JSON.stringify({format:'barra-backup',version:1,entries:{
      [k]:JSON.stringify({goal:.49,entries:[{kg:190,best:.51,n:2,loss:10},{kg:190,best:.51,n:2,loss:10}]})
    }});
    const input = {files:[{text:async()=>text}],addEventListener(type,fn){this[type]=fn;}};
    const status = {};
    let refreshes = 0;
    const sb = {localStorage:ls, navigator:{}, addEventListener(){}, confirm:()=>false,
      BARRA_IDB:{open:async()=>adapter}, refreshSessionUI:async()=>{refreshes++;},
      document:{getElementById:id=>({'pwa-restore':input,'pwa-status':status})[id]}};
    sb.self = sb; sb.window = sb;
    vm.createContext(sb);
    for (const f of ['sessions.js','backup.js','pwa.js']) vm.runInContext(read(f),sb);
    const tx = adapter.tx;
    adapter.tx = async()=>{throw Error('abort');};
    await input.change();
    assert.equal(ls.getItem(k),null);
    assert.equal((await adapter.all('sets')).length,0);
    adapter.tx = tx;
    await input.change();
    assert.equal(refreshes,1);
    const rows = await adapter.all('sets');
    assert.equal(rows.length,2);
    const {session} = await S.createSession(adapter);
    await S.assignLegacy(adapter,rows[0].id,session.id);
    const prev = ls.getItem(k);
    await input.change();
    assert.equal(refreshes,1);
    assert.equal(ls.getItem(k),prev);
    sb.confirm = ()=>true;
    await input.change();
    assert.equal(refreshes,2);
    assert.equal((await adapter.all('sets')).length,2);
    assert.equal((await adapter.get('sets',rows[0].id)).sessionId,session.id);
    assert.equal((await adapter.all('reps')).length,0);
    assert.deepEqual(JSON.parse(ls.getItem(k)).entries.map(e=>e.revId),rows.map(x=>x.id));
  });

  await test('IndexedDB: si falla el encolado síncrono se abortan las escrituras previas', async () => {
    const committed = [];
    const db = { transaction(){
      const pending = [];
      let aborted = false;
      const t = {
        objectStore:()=>({put:row=>pending.push(structuredClone(row))}),
        abort(){aborted=true;}
      };
      setImmediate(()=>{
        if (aborted) return t.onabort();
        committed.push(...pending);
        t.oncomplete?.();
      });
      return t;
    }};
    const sb = {BARRA_SESSIONS:S, indexedDB:{open(){
      const req = {result:db};
      setImmediate(()=>req.onsuccess());
      return req;
    }}};
    sb.self = sb;
    vm.createContext(sb);
    vm.runInContext(read('idb.js'),sb);
    const a = await sb.BARRA_IDB.open();
    const good = {id:'ok'}, bad = {id:'bad',value:()=>1};
    await assert.rejects(a.putMany('sets',[good,bad]),{name:'DataCloneError'});
    await assert.rejects(a.tx([{store:'sets',obj:good},{store:'reps',obj:bad}]),{name:'DataCloneError'});
    await assert.rejects(a.runTx(['sets'],api=>{api.put('sets',good);throw Error('abort');}),/abort/);
    await new Promise(r=>setImmediate(r));
    assert.equal(committed.length,0);
    await a.putMany('sets',[good]);
    assert.deepEqual(committed,[good]);
  });

  console.log('\n' + passed + ' ok, ' + failed + ' fail');
  if (failed) process.exitCode = 1;
})();
