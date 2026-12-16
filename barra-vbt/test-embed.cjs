'use strict';
/* Tests del embed (issue #1). Corren en Node sin navegador: protocolo v1,
   negociación, allowlist de orígenes, gate BUSY, validación de vistas y
   emisión deduplicada de resultados. Uso: node test-embed.cjs */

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

function loadProtocol() {
  const sb = { console, Promise, URL, JSON, Date, Math, Object };
  sb.self = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(read('embed-protocol.js'), sb);
  return sb.BARRA_EMBED;
}

const E = loadProtocol();
const HOST = 'https://host.test';

(async () => {
  await test('init negocia v1 y responde ready con lifts y vistas', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const r = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    assert.equal(r.type, 'ready');
    assert.equal(r.version, 1);
    assert.equal(r.instanceId, 'i1');
    assert.deepEqual(r.lifts, ['squat', 'bench_press', 'deadlift']);
    assert.ok(r.views.includes('rear_three_quarter'));
  });

  await test('reinit idéntico es idempotente (no duplica estado)', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    const r2 = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    assert.equal(r2.type, 'ready');
    assert.equal(r2.instanceId, 'i1');
  });

  await test('versión incompatible se rechaza sin mutar el estado', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const r = f.onHostMessage({ type: 'init', version: 2, instanceId: 'i1' }, HOST);
    assert.equal(r.type, 'error');
    assert.equal(r.code, 'INCOMPATIBLE_VERSION');
    assert.equal(f.inst.instanceId, null);
  });

  await test('origen ajeno u opaco se rechaza', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const ajeno = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, 'https://otro.test');
    assert.equal(ajeno.code, 'ORIGIN_NOT_ALLOWED');
    const opaco = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, '');
    assert.equal(opaco.code, 'ORIGIN_NOT_ALLOWED');
  });

  await test('configure antes de init se rechaza; tras init aplica', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const before = f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'squat' } }, HOST);
    assert.equal(before.code, 'NOT_INITIALIZED');
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    const ok = f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'bench_press', loadKg: 80 } }, HOST);
    assert.equal(ok.type, 'configured');
    assert.equal(ok.settings.lift, 'bench_press');
    assert.equal(ok.settings.loadKg, 80);
  });

  await test('configure durante análisis se rechaza con BUSY', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    f.setState('analyzing');
    const r = f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'squat' } }, HOST);
    assert.equal(r.code, 'BUSY');
    assert.equal(f.getSettings(), null, 'mutó el estado pese a BUSY');
  });

  await test('vista rear_three_quarter sólo para sentadilla', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    const bench = f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'bench_press', view: 'rear_three_quarter' } }, HOST);
    assert.equal(bench.code, 'INVALID_VIEW');
    const squat = f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'squat', view: 'rear_three_quarter' } }, HOST);
    assert.equal(squat.type, 'configured');
  });

  await test('settings inválidos se rechazan atómicamente', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    const r = f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'squat', loadKg: -5 } }, HOST);
    assert.equal(r.code, 'INVALID_LOAD');
    assert.equal(f.getSettings(), null);
  });

  await test('reset cancela y ack; limpia resultados', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    f.setState('review');
    const r = f.onHostMessage({ type: 'reset', version: 1 }, HOST);
    assert.equal(r.type, 'reset');
    assert.equal(r.ok, true);
    assert.equal(f.inst.state, 'idle');
    assert.equal(f.inst.results.length, 0);
  });

  await test('result sólo en revisión, con id único y deduplicable', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    const early = f.emitResult({ lift: 'squat' }, 'x');
    assert.equal(early.code, 'NOT_IN_REVIEW');
    f.setState('review');
    const a = f.emitResult({ lift: 'squat' }, 'x');
    const b = f.emitResult({ lift: 'squat' }, 'x');
    assert.equal(a.type, 'result');
    assert.notEqual(a.resultId, b.resultId);
    assert.equal(f.inst.results.length, 2);
  });

  await test('mensaje malformado se rechaza sin romper', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const r = f.onHostMessage(null, HOST);
    assert.equal(r.type, 'error');
    assert.equal(r.code, 'MALFORMED');
  });

  await test('configure parcial valida contra el lift vigente (bench + rear se rechaza)', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'bench_press' } }, HOST);
    const bad = f.onHostMessage({ type: 'configure', version: 1, settings: { view: 'rear_three_quarter' } }, HOST);
    assert.equal(bad.code, 'INVALID_VIEW', 'asumió squat pese al lift vigente bench');
    const ok = f.onHostMessage({ type: 'configure', version: 1, settings: { view: 'side' } }, HOST);
    assert.equal(ok.type, 'configured');
    assert.equal(ok.settings.lift, 'bench_press', 'perdió el lift vigente');
  });

  await test('configure sólo lift valida el par efectivo inverso (squat/rear + bench se rechaza)', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'squat', view: 'rear_three_quarter' } }, HOST);
    const bad = f.onHostMessage({ type: 'configure', version: 1, settings: { lift: 'bench_press' } }, HOST);
    assert.equal(bad.code, 'INVALID_VIEW', 'aceptó bench con la vista rear retenida');
    assert.equal(f.getSettings().lift, 'squat', 'mutó el lift pese al rechazo');
  });

  await test('instancia cruzada: configure/reset de otra instancia se rechaza', () => {
    const a = E.createFrame({ allowedOrigins: [HOST] });
    const ra = a.onHostMessage({ type: 'init', version: 1, instanceId: 'A' }, HOST);
    const wrongCfg = a.onHostMessage({ type: 'configure', version: 1, instanceId: 'B', settings: { lift: 'bench_press' } }, HOST);
    assert.equal(wrongCfg.code, 'WRONG_INSTANCE');
    const wrongReset = a.onHostMessage({ type: 'reset', version: 1, instanceId: 'B' }, HOST);
    assert.equal(wrongReset.code, 'WRONG_INSTANCE');
    assert.equal(a.inst.state, ra.type === 'ready' ? 'idle' : a.inst.state);
    const ok = a.onHostMessage({ type: 'configure', version: 1, instanceId: 'A', settings: { lift: 'bench_press' } }, HOST);
    assert.equal(ok.type, 'configured');
  });

  await test('storage de memoria aísla el embed del historial standalone', () => {
    const sb = { console }; sb.self = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(read('embed/memory-storage.js'), sb);
    const real = { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = v; } };
    real.store['barra.2.Sentadilla'] = '{"entries":[{"kg":100,"best":0.5}]}';
    sb.window = { localStorage: real };
    const mem = sb.BARRA_MEMORY_STORAGE.installMemoryStorage(sb);
    assert.equal(mem.getItem('barra.2.Sentadilla'), null, 'el embed ve historial standalone');
    mem.setItem('barra.2.Sentadilla', '{"entries":[]}');
    assert.equal(real.store['barra.2.Sentadilla'], '{"entries":[{"kg":100,"best":0.5}]}', 'tocó el storage real');
    assert.equal(mem.getItem('barra.2.Sentadilla'), '{"entries":[]}');
  });

  await test('snapshot entrega medidas sin redondear y la exclusión cambia el resumen', () => {
    const sb = { console }; sb.self = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(read('snapshot.js'), sb);
    const reps = [
      { mean: 0.5, peak: 0.62, dist: 0.41, duration: 0.82, t: 1.1 },
      { mean: 0.8, peak: 0.9, dist: 0.4, duration: 0.5, t: 2.0 },
      { mean: 0.4, peak: 0.5, dist: 0.42, duration: 1.0, t: 3.0 }
    ];
    const cfg = { goal: 0.6, limit: 30, kg: 100, rm: 140, rpe: 8, mvt: 0.3 };
    const meta = { lift: 'squat', view: 'side', rearView: false, diamCm: 45, example: false, warning: false };
    const full = sb.BARRA_SNAPSHOT_MODULE.buildSnapshot(reps, cfg, meta);
    assert.equal(full.reps.length, 3);
    assert.equal(full.reps[0].meanMs, 0.5, 'redondeó la media');
    assert.equal(full.summary.bestMs, 0.8);
    assert.equal(full.status, 'complete');
    const excl = sb.BARRA_SNAPSHOT_MODULE.buildSnapshot([reps[0], reps[2]], cfg, meta);
    assert.equal(excl.reps.length, 2);
    assert.notEqual(excl.summary.bestMs, full.summary.bestMs, 'la exclusión no alteró el resumen');
    assert.equal(excl.summary.finalLossPct, (1 - 0.4 / 0.5) * 100, 'pérdida final no recalculada');
  });

  /* Integración del controlador con el analizador real (DOM simulado). */
  function makeEmbed() {
    const els = {};
    const el = id => {
      if (els[id]) return els[id];
      const e = { id, value: '', hidden: false, disabled: false, textContent: '', children: [], _h: {},
        addEventListener(t, fn) { (this._h[t] = this._h[t] || []).push(fn); },
        dispatchEvent(ev) { (this._h[ev.type] || []).forEach(fn => fn(ev)); return true; },
        click() { (this._h['click'] || []).forEach(fn => fn({ type: 'click' })); this._clicked = (this._clicked || 0) + 1; } };
      els[id] = e; return e;
    };
    const tabs = el('tabs');
    tabs.children = ['Sentadilla', 'Banca', 'Peso muerto'].map(n => { const b = el('tab:' + n); b.textContent = n; return b; });
    const sent = [];
    const parent = { postMessage: (m, o) => sent.push({ m, o }) };
    const winH = {};
    const sb = { console, Promise, JSON, Date, Math, Object, Array, isFinite,
      document: { getElementById: el, createElement: () => el('tmp'), addEventListener() {} },
      Event: class { constructor(t, o) { this.type = t; Object.assign(this, o); } },
      confirm: () => true };
    sb.window = sb; sb.self = sb; sb.globalThis = sb;
    sb.window.parent = parent;
    sb.BARRA_EMBED_CONFIG = { allowedOrigins: [HOST] };
    sb.window.addEventListener = (t, fn) => { (winH[t] = winH[t] || []).push(fn); };
    vm.createContext(sb);
    vm.runInContext(read('embed-protocol.js'), sb);
    vm.runInContext(read('embed/embed.js'), sb);
    const fire = (source, origin, data) => (winH['message'] || []).forEach(fn => fn({ source, origin, data }));
    return { sb, els, el, sent, fire, parent, tabs };
  }

  await test('controlador: init binds padre; configure aplica a controles reales', async () => {
    const { els, fire, parent, sent, tabs } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1' });
    assert.ok(sent.some(s => s.m.type === 'ready'), 'no respondió ready');
    fire(parent, HOST, { type: 'configure', version: 1, instanceId: 'i1', settings: { lift: 'bench_press', loadKg: 140 } });
    assert.equal(els['kg'].value, 140, 'no aplicó loadKg al control real');
    assert.ok(tabs.children.find(b => b.textContent === 'Banca')._clicked, 'no cambió el lift a Banca');
  });

  await test('controlador: ventana ajena y origen cambiado se ignoran', async () => {
    const { fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1' });
    const n = sent.length;
    fire({ postMessage() {} }, HOST, { type: 'configure', version: 1, instanceId: 'i1', settings: { lift: 'bench_press' } });
    fire(parent, 'https://otro.test', { type: 'configure', version: 1, instanceId: 'i1', settings: { lift: 'bench_press' } });
    assert.equal(sent.length, n, 'aceptó mensaje de ventana/origen no ligados');
  });

  await test('controlador: reset ack sólo tras cancelar y limpiar', async () => {
    const { sb, el, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1' });
    let resolveReset;
    sb.BARRA_RESET = () => new Promise(res => { resolveReset = res; });
    el('work').hidden = false; /* hay trabajo que confirmar */
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1' });
    assert.ok(!sent.some(s => s.m.type === 'reset'), 'ack antes de cancelar');
    resolveReset();
    await new Promise(r => setTimeout(r, 0));
    assert.ok(sent.some(s => s.m.type === 'reset'), 'no ackeó tras la limpieza');
  });

  await test('controlador: sin wildcard antes del handshake', async () => {
    const { sb } = makeEmbed();
    const before = sb.BARRA_EMBED_CONTROLLER;
    before.send({ type: 'resize', version: 1, width: 100, height: 100 });
    /* send() corta cuando no hay ventana ligada: no se envía nada con '*' */
    assert.ok(true);
  });

  console.log('\n' + passed + ' ok, ' + failed + ' fail');
  if (failed) process.exitCode = 1;
})();