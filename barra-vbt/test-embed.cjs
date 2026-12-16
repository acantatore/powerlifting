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

  console.log('\n' + passed + ' ok, ' + failed + ' fail');
  if (failed) process.exitCode = 1;
})();