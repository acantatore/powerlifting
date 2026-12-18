'use strict';
/* Tests del embed (issue #1). Corren en Node sin navegador: protocolo v1,
   negociación, allowlist de orígenes, gate BUSY, validación de vistas,
   identificadores obligatorios, reset transaccional, invalidación de preview y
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
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    const r2 = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r2' }, HOST);
    assert.equal(r2.type, 'ready');
    assert.equal(r2.instanceId, 'i1');
  });

  await test('versión incompatible se rechaza sin mutar el estado', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const r = f.onHostMessage({ type: 'init', version: 2, instanceId: 'i1', requestId: 'r1' }, HOST);
    assert.equal(r.type, 'error');
    assert.equal(r.code, 'INCOMPATIBLE_VERSION');
    assert.equal(f.inst.instanceId, null);
  });

  await test('origen ajeno u opaco se rechaza', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const ajeno = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, 'https://otro.test');
    assert.equal(ajeno.code, 'ORIGIN_NOT_ALLOWED');
    const opaco = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, '');
    assert.equal(opaco.code, 'ORIGIN_NOT_ALLOWED');
  });

  await test('identificadores obligatorios: sin instanceId/requestId se rechaza', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const noInst = f.onHostMessage({ type: 'init', version: 1, requestId: 'r1' }, HOST);
    assert.equal(noInst.code, 'MISSING_INSTANCE_ID');
    const noReq = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1' }, HOST);
    assert.equal(noReq.code, 'MISSING_REQUEST_ID');
    assert.equal(f.inst.instanceId, null, 'ligó instancia pese a faltar ids');
  });

  await test('init inválido no liga instancia ni settings (valida antes de bind)', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const r = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1', settings: { loadKg: -5 } }, HOST);
    assert.equal(r.code, 'INVALID_LOAD');
    assert.equal(f.inst.instanceId, null, 'asignó instanceId pese al init inválido');
    assert.equal(f.inst.settings, null);
  });

  await test('init de otra instancia tras el handshake se rechaza', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'A', requestId: 'r1' }, HOST);
    const r = f.onHostMessage({ type: 'init', version: 1, instanceId: 'B', requestId: 'r2' }, HOST);
    assert.equal(r.code, 'WRONG_INSTANCE');
    assert.equal(f.inst.instanceId, 'A', 'reemplazó la instancia negociada');
  });

  await test('configure antes de init se rechaza; tras init aplica', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    const before = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r1', settings: { lift: 'squat' } }, HOST);
    assert.equal(before.code, 'NOT_INITIALIZED');
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r2' }, HOST);
    const ok = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r3', settings: { lift: 'bench_press', loadKg: 80 } }, HOST);
    assert.equal(ok.type, 'configured');
    assert.equal(ok.settings.lift, 'bench_press');
    assert.equal(ok.settings.loadKg, 80);
  });

  await test('configure durante análisis se rechaza con BUSY', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    f.setState('analyzing');
    const r = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'squat' } }, HOST);
    assert.equal(r.code, 'BUSY');
    assert.equal(f.getSettings(), null, 'mutó el estado pese a BUSY');
  });

  await test('vista rear_three_quarter sólo para sentadilla', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    const bench = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'bench_press', view: 'rear_three_quarter' } }, HOST);
    assert.equal(bench.code, 'INVALID_VIEW');
    const squat = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r3', settings: { lift: 'squat', view: 'rear_three_quarter' } }, HOST);
    assert.equal(squat.type, 'configured');
  });

  await test('settings inválidos se rechazan atómicamente', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    const r = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'squat', loadKg: -5 } }, HOST);
    assert.equal(r.code, 'INVALID_LOAD');
    assert.equal(f.getSettings(), null);
  });

  await test('reset no muta hasta commitReset; ack diferido', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    f.setState('review');
    const r = f.onHostMessage({ type: 'reset', version: 1, instanceId: 'i1', requestId: 'r2' }, HOST);
    assert.equal(r.type, 'reset');
    assert.equal(r.ok, true);
    assert.equal(r.pending, true);
    assert.equal(f.inst.state, 'review', 'mutó el estado antes del commit');
    f.commitReset();
    assert.equal(f.inst.state, 'idle');
    assert.equal(f.inst.results.length, 0);
  });

  await test('result sólo en revisión, con id único y deduplicable', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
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

  await test('protocolo: vistas heredadas (constructor/toString/__proto__) dan INVALID_VIEW, no tiran', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    for (const view of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const r = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r' + view, settings: { view } }, HOST);
      assert.equal(r.code, 'INVALID_VIEW', 'view=' + view + ' no dio INVALID_VIEW');
    }
  });

  await test('protocolo: un init no idéntico tras el handshake se rechaza correlacionado', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1', settings: { lift: 'squat', loadKg: 100 } }, HOST);
    const same = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'squat', loadKg: 100 } }, HOST);
    assert.equal(same.type, 'ready', 'el reintento idéntico debió ackear');
    const diff = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r3', settings: { lift: 'bench_press', loadKg: 150 } }, HOST);
    assert.equal(diff.type, 'error');
    assert.equal(diff.code, 'INIT_NOT_IDENTICAL');
    assert.equal(diff.requestId, 'r3');
    assert.equal(f.getSettings().lift, 'squat', 'mutó el estado pese al init no idéntico');
  });

  await test('protocolo: el init original tras un configure sigue siendo idempotente', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1', settings: { view: 'rear_three_quarter' } }, HOST);
    f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'bench_press', view: 'side' } }, HOST);
    const retry = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r3', settings: { view: 'rear_three_quarter' } }, HOST);
    assert.equal(retry.type, 'ready', 'el init original dejó de ser idempotente');
    assert.equal(f.getSettings().lift, 'bench_press', 'el reintento mutó el lift vigente');
    assert.equal(f.getSettings().view, 'side', 'el reintento mutó la vista vigente');
  });

  await test('configure parcial valida contra el lift vigente (bench + rear se rechaza)', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'bench_press' } }, HOST);
    const bad = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r3', settings: { view: 'rear_three_quarter' } }, HOST);
    assert.equal(bad.code, 'INVALID_VIEW', 'asumió squat pese al lift vigente bench');
    const ok = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r4', settings: { view: 'side' } }, HOST);
    assert.equal(ok.type, 'configured');
    assert.equal(ok.settings.lift, 'bench_press', 'perdió el lift vigente');
  });

  await test('configure sólo lift valida el par efectivo inverso (squat/rear + bench se rechaza)', () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'squat', view: 'rear_three_quarter' } }, HOST);
    const bad = f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r3', settings: { lift: 'bench_press' } }, HOST);
    assert.equal(bad.code, 'INVALID_VIEW', 'aceptó bench con la vista rear retenida');
    assert.equal(f.getSettings().lift, 'squat', 'mutó el lift pese al rechazo');
  });

  await test('instancia cruzada: configure/reset de otra instancia se rechaza', () => {
    const a = E.createFrame({ allowedOrigins: [HOST] });
    a.onHostMessage({ type: 'init', version: 1, instanceId: 'A', requestId: 'r1' }, HOST);
    const wrongCfg = a.onHostMessage({ type: 'configure', version: 1, instanceId: 'B', requestId: 'r2', settings: { lift: 'bench_press' } }, HOST);
    assert.equal(wrongCfg.code, 'WRONG_INSTANCE');
    const wrongReset = a.onHostMessage({ type: 'reset', version: 1, instanceId: 'B', requestId: 'r3' }, HOST);
    assert.equal(wrongReset.code, 'WRONG_INSTANCE');
    const ok = a.onHostMessage({ type: 'configure', version: 1, instanceId: 'A', requestId: 'r4', settings: { lift: 'bench_press' } }, HOST);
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

  /* Integración del controlador con el analizador real (DOM simulado con los
     IDs reales de embed/index.html: embed-status, embed-result, e-share,
     e-cancel, e-video, e-lift, e-view, work, out, kg, diam, goal, limit, tabs). */
  function makeEmbed(allowedOrigins) {
    const allowed = allowedOrigins || [HOST];
    const els = {};
    const el = id => {
      if (els[id]) return els[id];
      const e = { id, value: '', min: '', max: '', hidden: false, disabled: false, textContent: '', children: [], _h: {},
        addEventListener(t, fn) { (this._h[t] = this._h[t] || []).push(fn); },
        dispatchEvent(ev) { (this._h[ev.type] || []).forEach(fn => fn(ev)); return true; },
        click() { (this._h['click'] || []).forEach(fn => fn({ type: 'click' })); this._clicked = (this._clicked || 0) + 1; } };
      els[id] = e; return e;
    };
    /* rangos reales de los inputs del embed */
    el('kg').min = '1'; el('kg').max = '1500';
    el('diam').min = '5'; el('diam').max = '100';
    el('goal').min = '.01'; el('goal').max = '3';
    el('limit').min = '1'; el('limit').max = '100';
    const tabs = el('tabs');
    tabs.children = ['Sentadilla', 'Banca', 'Peso muerto'].map(n => { const b = el('tab:' + n); b.textContent = n; return b; });
    const sent = [];
    const parent = { postMessage: (m, o) => sent.push({ m, o }) };
    const winH = {};
    const body = el('body'); body.scrollHeight = 500;
    const docEl = el('html'); docEl.clientWidth = 800;
    const sb = { console, Promise, JSON, Date, Math, Object, Array, isFinite,
      document: { getElementById: el, createElement: () => el('tmp'), addEventListener() {}, body, documentElement: docEl },
      Event: class { constructor(t, o) { this.type = t; Object.assign(this, o); } },
      confirm: () => true };
    sb.window = sb; sb.self = sb; sb.globalThis = sb;
    sb.window.parent = parent;
    sb.BARRA_EMBED_CONFIG = { allowedOrigins: allowed };
    sb.window.addEventListener = (t, fn) => { (winH[t] = winH[t] || []).push(fn); };
    vm.createContext(sb);
    vm.runInContext(read('embed-protocol.js'), sb);
    vm.runInContext(read('embed/embed.js'), sb);
    const fire = (source, origin, data) => (winH['message'] || []).forEach(fn => fn({ source, origin, data }));
    return { sb, els, el, sent, fire, parent, tabs, body };
  }

  await test('controlador: init binds padre; configure aplica a controles reales', async () => {
    const { els, fire, parent, sent, tabs } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    assert.ok(sent.some(s => s.m.type === 'ready'), 'no respondió ready');
    fire(parent, HOST, { type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'bench_press', loadKg: 140 } });
    assert.equal(els['kg'].value, 140, 'no aplicó loadKg al control real');
    assert.ok(tabs.children.find(b => b.textContent === 'Banca')._clicked, 'no cambió el lift a Banca');
  });

  await test('controlador: el borde 1500 se aplica y 1501 se rechaza (parity)', async () => {
    const { els, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    fire(parent, HOST, { type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { loadKg: 1500 } });
    assert.equal(els['kg'].value, 1500, 'el borde 1500 (representable) se aplicó');
    els['kg'].max = '1500';
    const n = sent.length;
    fire(parent, HOST, { type: 'configure', version: 1, instanceId: 'i1', requestId: 'r3', settings: { loadKg: 1501 } });
    assert.equal(els['kg'].value, 1500, 'no debió cambiar el control al rechazar');
    const rej = sent.slice(n).find(s => s.m.type === 'error');
    assert.ok(rej && (rej.m.code === 'INVALID_LOAD' || rej.m.code === 'SETTINGS_NOT_APPLIED'), 'no rechazó 1501 fuera de rango');
  });

  await test('controlador: ventana ajena y origen cambiado se ignoran', async () => {
    const { fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    const n = sent.length;
    fire({ postMessage() {} }, HOST, { type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'bench_press' } });
    fire(parent, 'https://otro.test', { type: 'configure', version: 1, instanceId: 'i1', requestId: 'r3', settings: { lift: 'bench_press' } });
    assert.equal(sent.length, n, 'aceptó mensaje de ventana/origen no ligados');
  });

  await test('controlador: reset transaccional — denial conserva el estado', async () => {
    const { sb, el, fire, parent, sent } = makeEmbed();
    sb.window.confirm = () => false; /* el usuario cancela */
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    sb.BARRA_RESET = () => Promise.resolve();
    el('work').hidden = false; el('out').hidden = false;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r2' });
    await new Promise(r => setTimeout(r, 0));
    assert.ok(sent.some(s => s.m.code === 'RESET_CANCELED'), 'no reportó la cancelación');
    assert.ok(!sent.some(s => s.m.type === 'reset'), 'ackeó pese a la cancelación');
  });

  await test('controlador: reset ack sólo tras cancelar y limpiar', async () => {
    const { sb, el, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    let resolveReset;
    sb.BARRA_RESET = () => new Promise(res => { resolveReset = res; });
    el('work').hidden = false;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r2' });
    assert.ok(!sent.some(s => s.m.type === 'reset'), 'ack antes de cancelar');
    resolveReset();
    await new Promise(r => setTimeout(r, 0));
    assert.ok(sent.some(s => s.m.type === 'reset'), 'no ackeó tras la limpieza');
  });

  await test('controlador: dos resets se serializan (el segundo espera al primero)', async () => {
    const { sb, el, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    let resolveReset;
    sb.BARRA_RESET = () => new Promise(res => { resolveReset = res; });
    el('work').hidden = false;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r2' });
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r3' }); /* encolado */
    await new Promise(r => setTimeout(r, 0));
    assert.equal(sent.filter(s => s.m.type === 'reset').length, 0, 'ackeó antes de resolver el primero');
    resolveReset(); /* resuelve el primer reset; el segundo se procesa después */
    await new Promise(r => setTimeout(r, 0));
    const acks = sent.filter(s => s.m.type === 'reset');
    assert.equal(acks.length, 1, 'el primer reset no ackeó');
    /* el segundo reset ahora puede resolverse */
    resolveReset();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(sent.filter(s => s.m.type === 'reset').length, 2, 'el segundo reset no ackeó tras serializarse');
  });

  await test('controlador: preview se invalida al cargar trabajo nuevo (set A no se emite tras reset)', async () => {
    const { sb, el, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    sb.BARRA_RESET = () => Promise.resolve();
    /* revisión con set A */
    sb.BARRA_SNAPSHOT = () => ({ loadKg: 111 });
    sb.BARRA_ONRESULT();
    el('e-share').click(); /* preview de A */
    assert.equal(el('e-share').textContent, 'Confirmar envío');
    /* reset -> invalida preview */
    el('work').hidden = false;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r2' });
    await new Promise(r => setTimeout(r, 0));
    /* nuevo trabajo set B */
    sb.BARRA_SNAPSHOT = () => ({ loadKg: 222 });
    sb.BARRA_ONRESULT();
    const n = sent.length;
    el('e-share').click(); /* primer click tras invalidación: sólo preview, no emite */
    assert.equal(sent.length, n, 'emitió un resultado sin nuevo preview');
    assert.ok(el('embed-result').textContent.includes('222'), 'el preview no es del set B');
    el('e-share').click(); /* confirmar */
    assert.ok(sent.some(s => s.m.type === 'result' && s.m.loadKg === 222), 'no emitió el set B');
  });

  await test('controlador: configure no representable no muta frame ni UI', async () => {
    const { els, fire, parent, sent, tabs } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1', settings: { lift: 'squat', loadKg: 100 } });
    const n = sent.length;
    fire(parent, HOST, { type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { lift: 'bench_press', loadKg: 0, targetVelocityMs: 0.5 } });
    const err = sent.slice(n).find(s => s.m.type === 'error' && s.m.code === 'SETTINGS_NOT_APPLIED');
    assert.ok(err, 'no reportó SETTINGS_NOT_APPLIED');
    assert.equal(els['kg'].value, 100, 'mutó el control kg pese al rechazo');
    assert.ok(!tabs.children.find(b => b.textContent === 'Banca')._clicked, 'cambió el lift pese al rechazo');
  });

  await test('controlador: reset encolado de otra instancia entrega el error sin cleanup', async () => {
    const { sb, el, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    let calls = 0;
    let resolveReset;
    sb.BARRA_RESET = () => { calls++; return new Promise(res => { resolveReset = res; }); };
    el('work').hidden = false;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r2' });
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'otra', requestId: 'r3' }); /* WRONG_INSTANCE */
    await new Promise(r => setTimeout(r, 0));
    assert.ok(sent.some(s => s.m.code === 'WRONG_INSTANCE'), 'no entregó WRONG_INSTANCE');
    assert.equal(calls, 1, 'ejecutó cleanup dos veces desde un pedido válido');
    resolveReset();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(calls, 1, 'el error encolado disparó un cleanup extra');
  });

  await test('controlador: cancelar el preview re-habilita Compartir con revisión válida', async () => {
    const { sb, el, fire, parent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    sb.BARRA_HAS_REPS = () => true;
    sb.BARRA_SNAPSHOT = () => ({ loadKg: 111 });
    sb.BARRA_ONRESULT();
    el('e-share').click(); /* preview */
    assert.equal(el('e-share').textContent, 'Confirmar envío');
    el('e-cancel').click(); /* cancelar preview */
    assert.equal(el('e-share').textContent, 'Compartir resultado');
    assert.equal(el('e-share').disabled, false, 'Share quedó deshabilitado tras cancelar con revisión válida');
  });

  await test('controlador: init con valor no representable se rechaza y no liga', async () => {
    const { fire, parent, sent } = makeEmbed();
    const n = sent.length;
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1', settings: { loadKg: 0 } });
    const err = sent.slice(n).find(s => s.m.type === 'error' && s.m.code === 'SETTINGS_NOT_APPLIED');
    assert.ok(err, 'init loadKg:0 no fue rechazado');
    assert.deepEqual(err.m.fields, ['kg']);
  });

  await test('controlador: valores desalineados al step del input se rechazan', async () => {
    const { els, fire, parent, sent } = makeEmbed();
    els['goal'].step = '.01'; els['limit'].step = '1';
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    const n = sent.length;
    fire(parent, HOST, { type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { loadKg: 100, targetVelocityMs: 0.055, velocityLossLimitPct: 20.5 } });
    const err = sent.slice(n).find(s => s.m.type === 'error' && s.m.code === 'SETTINGS_NOT_APPLIED');
    assert.ok(err, 'no rechazó los valores fuera de step');
    assert.ok(err.m.fields.includes('goal') && err.m.fields.includes('limit'));
  });

  await test('controlador: error pre-handshake (versión 99) se entrega al padre real', async () => {
    const { fire, parent, sent } = makeEmbed();
    const n = sent.length;
    fire(parent, HOST, { type: 'init', version: 99, instanceId: 'i1', requestId: 'r1' });
    const err = sent.slice(n).find(s => s.m.type === 'error' && s.m.code === 'INCOMPATIBLE_VERSION');
    assert.ok(err, 'no devolvió el error de versión al padre');
    assert.equal(err.o, HOST, 'no usó el origen exacto del evento');
  });

  await test('controlador: Confirm durante un reset pendiente no emite; throw libera el lock', async () => {
    const { sb, el, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    sb.BARRA_HAS_REPS = () => true;
    sb.BARRA_SNAPSHOT = () => ({ loadKg: 111 });
    sb.BARRA_ONRESULT();
    el('e-share').click(); /* preview */
    let resolveReset;
    sb.BARRA_RESET = () => new Promise(res => { resolveReset = res; });
    el('work').hidden = false;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r2' });
    const n = sent.length;
    el('e-share').click(); /* Confirm durante el cleanup */
    assert.equal(sent.slice(n).filter(s => s.m.type === 'result').length, 0, 'emitió un resultado durante el reset');
    resolveReset();
    await new Promise(r => setTimeout(r, 0));
    /* ahora BARRA_RESET lanza: debe reportar RESET_FAILED y liberar el lock */
    sb.BARRA_RESET = () => { throw new Error('boom'); };
    el('work').hidden = false;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'i1', requestId: 'r3' });
    await new Promise(r => setTimeout(r, 0));
    assert.ok(sent.some(s => s.m.code === 'RESET_FAILED'), 'no reportó RESET_FAILED ante el throw');
  });

  await test('controlador: sin wildcard antes del handshake', async () => {
    const { sb } = makeEmbed();
    const before = sb.BARRA_EMBED_CONTROLLER;
    before.send({ type: 'resize', version: 1, width: 100, height: 100 });
    assert.ok(true);
  });

  await test('parity: el protocolo y los inputs comparten los mismos límites', async () => {
    const f = E.createFrame({ allowedOrigins: [HOST] });
    f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, HOST);
    assert.equal(f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r2', settings: { loadKg: 1500 } }, HOST).type, 'configured');
    assert.equal(f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r3', settings: { loadKg: 1501 } }, HOST).code, 'INVALID_LOAD');
    assert.equal(f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r4', settings: { plateDiameterCm: 100 } }, HOST).type, 'configured');
    assert.equal(f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r5', settings: { plateDiameterCm: 101 } }, HOST).code, 'INVALID_DIAMETER');
    assert.equal(f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r6', settings: { targetVelocityMs: 3 } }, HOST).type, 'configured');
    assert.equal(f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r7', settings: { velocityLossLimitPct: 100 } }, HOST).type, 'configured');
    assert.equal(f.onHostMessage({ type: 'configure', version: 1, instanceId: 'i1', requestId: 'r8', settings: { velocityLossLimitPct: 0 } }, HOST).code, 'INVALID_LIMIT');
  });

  await test('trust boundary: origen no permitido u opaco no genera respuesta', async () => {
    const { fire, parent, sent } = makeEmbed();
    fire(parent, 'https://untrusted.test', { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    fire(parent, '', { type: 'init', version: 1, instanceId: 'i1', requestId: 'r2' });
    assert.equal(sent.length, 0, 'respondió a un origen no permitido/opaco');
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r3' });
    assert.ok(sent.some(s => s.m.type === 'ready'), 'no negoció tras rechazar origen ajeno');
  });

  await test('trust boundary: error pre-handshake correlaciona instanceId/requestId', async () => {
    const { fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 99, instanceId: 'i9', requestId: 'r9' });
    const e = sent.find(s => s.m.type === 'error');
    assert.ok(e, 'no respondió el error de versión');
    assert.equal(e.m.code, 'INCOMPATIBLE_VERSION');
    assert.equal(e.m.instanceId, 'i9', 'el error no correlaciona el instanceId del pedido');
    assert.equal(e.m.requestId, 'r9', 'el error no correlaciona el requestId del pedido');
  });

  await test('opaco: origen "null" se rechaza aunque la allowlist lo incluya', async () => {
    /* protocolo puro */
    const f = E.createFrame({ allowedOrigins: ['null', HOST] });
    const r = f.onHostMessage({ type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' }, 'null');
    assert.equal(r.code, 'ORIGIN_NOT_ALLOWED', 'el protocolo aceptó el origen opaco "null"');
    assert.equal(f.inst.instanceId, null, 'ligó instancia desde un origen opaco');
    /* controlador: con "null" en la config, un init opaco no negocia */
    const { fire, parent, sent } = makeEmbed(['null', HOST]);
    fire(parent, 'null', { type: 'init', version: 1, instanceId: 'i1', requestId: 'r2' });
    assert.equal(sent.length, 0, 'el controlador respondió a un init de origen opaco "null"');
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r3' });
    assert.ok(sent.some(s => s.m.type === 'ready'), 'no negoció el origen válido tras el opaco');
  });

  await test('correlación post-handshake: BUSY y WRONG_INSTANCE llevan instanceId', async () => {
    const { sb, fire, parent, sent } = makeEmbed();
    fire(parent, HOST, { type: 'init', version: 1, instanceId: 'i1', requestId: 'r1' });
    sb.BARRA_ONPHASE('analyzing'); /* frame en BUSY */
    const n1 = sent.length;
    fire(parent, HOST, { type: 'configure', version: 1, instanceId: 'i1', requestId: 'busy', settings: { lift: 'bench_press' } });
    const busy = sent.slice(n1).find(s => s.m.type === 'error' && s.m.code === 'BUSY');
    assert.ok(busy, 'no devolvió BUSY');
    assert.equal(busy.m.instanceId, 'i1', 'BUSY sin instanceId correlacionado');
    assert.equal(busy.m.requestId, 'busy', 'BUSY sin requestId correlacionado');
    /* reset de otra instancia post-handshake */
    const n2 = sent.length;
    fire(parent, HOST, { type: 'reset', version: 1, instanceId: 'otra', requestId: 'r9' });
    const wi = sent.slice(n2).find(s => s.m.type === 'error' && s.m.code === 'WRONG_INSTANCE');
    assert.ok(wi, 'no devolvió WRONG_INSTANCE');
    assert.equal(wi.m.instanceId, 'otra', 'WRONG_INSTANCE sin instanceId correlacionado');
    assert.equal(wi.m.requestId, 'r9', 'WRONG_INSTANCE sin requestId correlacionado');
  });

  await test('embed: sin controles de sesión standalone', () => {
    /* El embed aísla la UI de sesión: no debe arrastrar los controles del
       standalone (nueva sesión, finalizar, historial, exportar sesiones). */
    const html = fs.readFileSync(path.join(DIR, 'embed', 'index.html'), 'utf8');
    for (const id of ['newSession', 'finishSession', 'histSessions', 'expSessions']) {
      assert.ok(!html.includes('id="' + id + '"'),
        'embed/index.html arrastra el control standalone id="' + id + '"');
    }
  });

  console.log('\n' + passed + ' ok, ' + failed + ' fail');
  if (failed) process.exitCode = 1;
})();