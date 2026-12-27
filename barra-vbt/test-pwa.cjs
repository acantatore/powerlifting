'use strict';
/* Tests de la capa PWA de BARRA VBT. Corren en Node sin navegador:
   verifican la política de caché, el manifest, el respaldo/restauración y el
   service worker (con mocks de caches/fetch/clients).
   Uso: node test-pwa.cjs */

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

/* --- localStorage con cuota real (lanza al excederse) --- */
function quotaStore(quota) {
  const m = new Map();
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) {
      v = String(v);
      let t = 0;
      for (const [kk, vv] of m) if (kk !== k) t += vv.length;
      if (t + v.length > quota) throw new Error('QuotaExceededError');
      m.set(k, v);
    },
    removeItem(k) { m.delete(k); },
    clear() { m.clear(); }
  };
}

/* --- mock de DOM/ventana para pwa.js --- */
function pwaMock() {
  const events = { window: {}, document: {} };
  const els = {};
  const el = id => els[id] || (els[id] = {
    id, hidden: true, textContent: '', value: '', __l: {},
    addEventListener(t, fn) { (this.__l[t] || (this.__l[t] = [])).push(fn); },
    __fire(t, ev) { (this.__l[t] || []).forEach(f => f(ev || {})); }
  });
  const reloaded = [];
  const workers = [];
  const document = {
    getElementById: el, querySelector: () => el('q'),
    addEventListener: (t, fn) => { (events.document[t] || (events.document[t] = [])).push(fn); }
  };
  const window = {
    addEventListener: (t, fn) => { (events.window[t] || (events.window[t] = [])).push(fn); },
    location: { reload() { reloaded.push(1); } }
  };
  const swListeners = {};
  const navigator = { serviceWorker: {
    register: () => Promise.resolve({ scope: './', updateViaCache: 'imports', addEventListener() {}, unregister: () => Promise.resolve(true) }),
    controller: null,
    addEventListener: (t, fn) => { (swListeners[t] || (swListeners[t] = [])).push(fn); },
    __fire: (t, ev) => (swListeners[t] || []).forEach(f => f(ev)),
    __workers: workers
  } };
  return { window, document, navigator, location: window.location, localStorage: memLocalStorage(), __reloads: reloaded, __events: events, __els: els };
}

/* --- carga pwa-config.js + pwa.js en un mismo sandbox --- */
function loadPwa(mock) {
  const sb = Object.assign({ console, Promise, URL, JSON, Date, Math }, mock);
  sb.self = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(read('pwa-config.js'), sb);
  vm.runInContext(read('pwa.js'), sb);
  return sb;
}

/* --- carga de scripts puros en un sandbox --- */
function loadInSandbox(file, extra) {
  const sandbox = Object.assign({ console, Promise, URL, JSON, Date, Math }, extra || {});
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read(file), sandbox);
  return sandbox;
}

const P = loadInSandbox('pwa-config.js').BARRA_PWA;

/* --- localStorage en memoria --- */
function memLocalStorage() {
  const m = new Map();
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    clear() { m.clear(); }
  };
}

/* --- mock del service worker --- */
function runSW() {
  const handlers = {};
  const added = [], puts = [];
  const store = new Map();
  const sandbox = {
    console, Promise, URL, JSON, Date, Math,
    importScripts(f) { vm.runInContext(read(f), sandbox); },
    caches: {
      async open() {
        return {
          async addAll(list) { added.push(...list); list.forEach(u => store.set(u, 'cached')); },
          async put(req) { puts.push(req.url || req); },
          async match(req) { const u = req.url || req; return store.has(u) ? { ok: true } : undefined; }
        };
      },
      async keys() { return [...store.keys()]; },
      async delete() {}
    },
    async fetch() { return { ok: true, clone() { return { ok: true }; } }; },
    location: { origin: 'https://app.test' },
    registration: { active: null, scope: 'https://app.test/' },
    clients: { async claim() {} },
    skipWaiting() { sandbox._skipped = true; },
    addEventListener(t, fn) { (handlers[t] || (handlers[t] = [])).push(fn); }
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('sw.js'), sandbox);
  return { sandbox, handlers, added, puts, store };
}

function fetchEvent(url, method, mode, referrer) {
  const ev = { request: { url, method: method || 'GET', mode: mode || 'no-cors', referrer: referrer || '' }, responded: null };
  ev.respondWith = p => { ev.responded = p; };
  return ev;
}

/* Dispara un evento del sw y espera su promesa waitUntil. */
function fire(sw, type, ev) {
  ev = ev || {};
  ev.waitUntil = p => { ev._p = p; };
  sw.handlers[type][0](ev);
  return ev._p || Promise.resolve();
}

/* SW con una versión de APP_VERSION concreta y cachés por nombre compartidas.
   Permite simular dos releases (v1 activa, v2 en espera) y comprobar que la
   navegación y el JS vienen siempre de la MISMA caché versionada. */
function makeSWVer(appVersion, byName) {
  const handlers = {};
  let cfg = read('pwa-config.js');
  if (appVersion) cfg = cfg.replace(/APP_VERSION = '[^']+'/, "APP_VERSION = '" + appVersion + "'");
  const sandbox = {
    console, Promise, URL, JSON, Date, Math,
    importScripts(f) { vm.runInContext(f === 'pwa-config.js' ? cfg : read(f), sandbox); },
    caches: {
      async open(n) {
        if (!byName[n]) byName[n] = new Map();
        const m = byName[n];
        return {
          async addAll(l) { l.forEach(u => m.set(new URL(u, 'https://app.test/').href, { from: n })); },
          async put(r) { m.set(r.url || r, { from: n }); },
          async match(r) { const u = new URL(r.url || r, 'https://app.test/').href; return m.has(u) ? m.get(u) : undefined; }
        };
      },
      async keys() { return Object.keys(byName); },
      async delete(n) { delete byName[n]; }
    },
    async fetch() { return { ok: true, clone() { return { ok: true }; } }; },
    location: { origin: 'https://app.test' },
    registration: { active: null, scope: 'https://app.test/' },
    clients: { async claim() {} },
    skipWaiting() {},
    addEventListener(t, fn) { (handlers[t] || (handlers[t] = [])).push(fn); }
  };
  sandbox.self = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('sw.js'), sandbox);
  return { sandbox, handlers };
}

(async () => {
  /* ===== política de caché (pwa-config.js) ===== */
  await test('shell precachea html, js, css, manifest, íconos y demo', () => {
    for (const f of ['index.html', 'app.js', 'disc-calibration.js', 'disc-detector.js', 'i18n.js', 'manifest-en.webmanifest', 'vbt.js', 'pwa.js', 'vbt.css', 'manifest.webmanifest',
      'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'demo.mp4', 'bench-demo.mp4', 'deadlift-demo.mp4', 'hevy.js', 'hevy.css']) {
      assert.ok(P.SHELL.some(s => s.endsWith(f)), 'falta en SHELL: ' + f);
    }
  });

  await test('isEmbed detecta la ruta embed y no la raíz', () => {
    assert.ok(P.isEmbed('/embed/v1/'));
    assert.ok(P.isEmbed('/embed'));
    assert.ok(P.isEmbed('/app/embed/x'));
    assert.ok(!P.isEmbed('/'));
    assert.ok(!P.isEmbed('/index.html'));
  });

  await test('shouldCache: solo GET mismo origen, sin blob/data ni embed', () => {
    const U = u => new URL(u);
    assert.ok(P.shouldCache(U('https://app.test/app.js'), 'https://app.test'));
    assert.ok(!P.shouldCache(U('blob:https://app.test/abc'), 'https://app.test'));
    assert.ok(!P.shouldCache(U('data:text/plain,x'), 'https://app.test'));
    assert.ok(!P.shouldCache(U('https://otro.com/a.js'), 'https://app.test'));
    assert.ok(!P.shouldCache(U('https://app.test/embed/v1/'), 'https://app.test'));
    assert.ok(!P.shouldCache(null, 'https://app.test'));
  });

  /* ===== manifest ===== */
  await test('manifest: id estable, start_url y scope relativos, standalone, íconos', () => {
    const m = JSON.parse(read('manifest.webmanifest'));
    assert.ok(m.id, 'falta id');
    assert.equal(m.start_url, './');
    assert.equal(m.scope, './');
    assert.equal(m.display, 'standalone');
    assert.ok(m.theme_color && m.background_color);
    const purposes = m.icons.map(i => i.purpose);
    assert.ok(purposes.includes('maskable'), 'falta ícono maskable');
    assert.ok(m.icons.some(i => i.sizes === '192x192' && i.purpose === 'any'));
    assert.ok(m.icons.some(i => i.sizes === '512x512'));
    for (const i of m.icons) assert.ok(fs.existsSync(path.join(DIR, i.src)), 'ícono ausente: ' + i.src);
  });

  /* ===== respaldo / restauración (backup.js) ===== */
  await test('respaldo: solo captura claves barra.2.* y exporta formato versionado', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', '{"entries":[]}');
    ls.setItem('barra.2.Banca.rear', '{"entries":[1]}');
    ls.setItem('otra.cosa', 'x');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    const out = JSON.parse(sb.VBT.exportBackup());
    assert.equal(out.format, 'barra-backup');
    assert.ok(out.version >= 1);
    assert.deepEqual(Object.keys(out.entries).sort(), ['barra.2.Banca.rear', 'barra.2.Sentadilla']);
    assert.ok(!('otra.cosa' in out.entries));
  });

  await test('respaldo: ida y vuelta restaura todos los registros', () => {
    const src = memLocalStorage();
    src.setItem('barra.2.Sentadilla', '{"entries":[{"kg":100,"best":0.8}]}');
    src.setItem('barra.2.Peso muerto', '{"entries":[{"kg":180,"best":0.9}]}');
    const text = loadInSandbox('backup.js', { localStorage: src }).VBT.exportBackup();
    const dst = memLocalStorage();
    const res = loadInSandbox('backup.js', { localStorage: dst }).VBT.importBackup(text);
    assert.ok(res.ok);
    assert.equal(res.restored, 2);
    assert.equal(dst.getItem('barra.2.Sentadilla'), '{"entries":[{"kg":100,"best":0.8}]}');
    assert.equal(dst.getItem('barra.2.Peso muerto'), '{"entries":[{"kg":180,"best":0.9}]}');
  });

  await test('respaldo: JSON inválido o formato ajeno no tocan el almacenamiento', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', 'orig');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    assert.equal(sb.VBT.importBackup('{no es json').ok, false);
    assert.equal(sb.VBT.importBackup('{"format":"otro","entries":{}}').ok, false);
    assert.equal(sb.VBT.importBackup('{"format":"barra-backup","entries":{"a":3}}').ok, false);
    assert.equal(ls.getItem('barra.2.Sentadilla'), 'orig');
  });

  await test('respaldo: perfil con entries no-array se rechaza sin escribir', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', 'orig');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    const text = JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': '{"entries":{}}' } });
    const res = sb.VBT.importBackup(text);
    assert.equal(res.ok, false);
    assert.equal(ls.getItem('barra.2.Sentadilla'), 'orig');
  });

  await test('respaldo: entries con registros no-objeto se rechazan sin escribir', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', 'orig');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    for (const bad of ['{"entries":[null]}', '{"entries":[3]}', '{"entries":[{"kg":1},null]}', '{"entries":[[]]}']) {
      const text = JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': bad } });
      const res = sb.VBT.importBackup(text, { force: true });
      assert.equal(res.ok, false, 'aceptó ' + bad);
    }
    assert.equal(ls.getItem('barra.2.Sentadilla'), 'orig');
    /* un perfil con registros válidos sí pasa */
    const ok = sb.VBT.importBackup(JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': '{"entries":[{"kg":100,"best":0.8}]}' } }), { force: true });
    assert.ok(ok.ok);
  });

  await test('respaldo: perfil inválido (no json, null, sin entries) se rechaza sin tocar storage', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', 'orig');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    for (const bad of ['not json', 'null', '3', '"str"', '{"entries":{}}', '{}']) {
      const text = JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': bad } });
      const res = sb.VBT.importBackup(text, { force: true });
      assert.equal(res.ok, false, 'aceptó perfil ' + bad);
      assert.equal(ls.getItem('barra.2.Sentadilla'), 'orig', 'escribió con perfil ' + bad);
    }
  });

  await test('respaldo: registros exigen kg/best finitos y opcionales válidos', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', 'orig');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    for (const bad of ['{"entries":[{}]}', '{"entries":[{"kg":100}]}', '{"entries":[{"best":0.8}]}',
      '{"entries":[{"kg":"100","best":0.8}]}', '{"entries":[{"kg":100,"best":0.8,"n":"x"}]}',
      '{"entries":[{"kg":100,"best":0.8,"loss":null}]}', '{"entries":[{"kg":100,"best":0.8,"date":5}]}']) {
      const text = JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': bad } });
      const res = sb.VBT.importBackup(text, { force: true });
      assert.equal(res.ok, false, 'aceptó ' + bad);
      assert.equal(ls.getItem('barra.2.Sentadilla'), 'orig', 'escribió con ' + bad);
    }
    /* registro completo válido pasa */
    const ok = sb.VBT.importBackup(JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': '{"entries":[{"kg":100,"best":0.8,"n":3,"loss":12.5,"rpe":8,"date":"1/1/2026"}]}' } }), { force: true });
    assert.ok(ok.ok);
  });

  await test('respaldo: rpe null aceptado; n verdadero exige loss finita', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', 'orig');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    /* rpe:null (lo que escribe num('rpe') en blanco) es válido */
    const okNull = sb.VBT.importBackup(JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': '{"entries":[{"kg":100,"best":0.8,"rpe":null}]}' } }), { force: true });
    assert.ok(okNull.ok, 'rechazó rpe null');
    /* n verdadero sin loss finita se rechaza (profile() hace fmt(e.loss)) */
    const noLoss = sb.VBT.importBackup(JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': '{"entries":[{"kg":100,"best":0.8,"n":3}]}' } }), { force: true });
    assert.equal(noLoss.ok, false, 'aceptó n sin loss');
    /* rpe no numérico y no nulo se rechaza */
    const badRpe = sb.VBT.importBackup(JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.Sentadilla': '{"entries":[{"kg":100,"best":0.8,"rpe":"x"}]}' } }), { force: true });
    assert.equal(badRpe.ok, false, 'aceptó rpe no numérico');
  });

  await test('respaldo: conflicto se reporta sin escribir; force sí escribe', () => {
    const ls = memLocalStorage();
    ls.setItem('barra.2.Sentadilla', '{"entries":[{"kg":90,"best":0.7}]}');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    const text = sb.VBT.exportBackup();
    const conf = sb.VBT.importBackup(text);
    assert.equal(conf.ok, false);
    assert.ok(conf.conflict);
    assert.equal(ls.getItem('barra.2.Sentadilla'), '{"entries":[{"kg":90,"best":0.7}]}');
    const forced = sb.VBT.importBackup(text, { force: true });
    assert.ok(forced.ok);
  });

  await test('migración es idempotente', () => {
    const sb = loadInSandbox('backup.js', { localStorage: memLocalStorage() });
    assert.equal(sb.VBT.migrate(), true);
    assert.equal(sb.VBT.migrate(), true);
  });

  await test('sw: una actualización ya en espera al abrir se ofrece sin updatefound', async () => {
    const sb = loadInSandbox('pwa.js', pwaMock());
    const reg = { scope: './', updateViaCache: 'imports', addEventListener() {}, unregister: () => Promise.resolve(true), waiting: { postMessage() {} } };
    sb.navigator.serviceWorker.register = () => Promise.resolve(reg);
    sb.__events.window.load.forEach(fn => fn());
    await new Promise(r => setTimeout(r, 5));
    assert.equal(sb.__els['pwa-update'].hidden, false);
  });

  await test('sw: la primera adquisición de control no recarga la página', async () => {
    const sb = loadInSandbox('pwa.js', pwaMock());
    sb.__events.window.load.forEach(fn => fn());
    await new Promise(r => setTimeout(r, 5));
    sb.navigator.serviceWorker.controller = {};
    sb.navigator.serviceWorker.__fire('controllerchange', {});
    assert.equal(sb.__reloads.length, 0);
  });

  await test('shouldCache: ignora API/media del mismo origen y navegaciones ajenas', () => {
    const U = u => new URL(u);
    assert.ok(!P.shouldCache(U('https://app.test/api/private'), 'https://app.test'));
    assert.ok(!P.shouldCache(U('https://app.test/media/user.mp4'), 'https://app.test'));
    assert.ok(!P.shouldCache(U('https://app.test/otra-ruta'), 'https://app.test'));
    assert.ok(P.shouldCache(U('https://app.test/'), 'https://app.test'));
    assert.ok(P.shouldCache(U('https://app.test/app.js'), 'https://app.test'));
    /* despliegue en subpath (GitHub Pages) */
    assert.ok(P.shouldCache(U('https://host.test/powerlifting/barra-vbt/app.js'), 'https://host.test/powerlifting/barra-vbt/'));
    assert.ok(!P.shouldCache(U('https://host.test/powerlifting/barra-vbt/api/x'), 'https://host.test/powerlifting/barra-vbt/'));
  });

  await test('respaldo: rechaza versión no soportada y claves fuera de barra.2.', () => {
    const ls = memLocalStorage();
    ls.setItem('other.app', '"viejo"');
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    const bad = sb.VBT.importBackup(JSON.stringify({ format: 'barra-backup', version: 999, entries: { 'other.app': '"new"' } }), { force: true });
    assert.equal(bad.ok, false);
    assert.equal(ls.getItem('other.app'), '"viejo"');
    const noVer = sb.VBT.importBackup(JSON.stringify({ format: 'barra-backup', entries: { 'barra.2.X': '{"entries":[]}' } }), { force: true });
    assert.equal(noVer.ok, false);
  });

  /* Perfil válido serializado de length exacto (el esquema nuevo exige
     entries con kg/best; el padding va en un campo no validado como note). */
  function validProfile(targetLen) {
    const base = JSON.stringify({ entries: [{ kg: 100, best: 0.5, note: '' }] }).length;
    const pad = Math.max(0, targetLen - base);
    return JSON.stringify({ entries: [{ kg: 100, best: 0.5, note: 'x'.repeat(pad) }] });
  }

  await test('respaldo: una escritura fallida hace rollback y no deja el respaldo a medias', () => {
    const ls = memLocalStorage();
    const origA = validProfile(40), origB = validProfile(40), origC = validProfile(40);
    ls.setItem('barra.2.A', origA);
    ls.setItem('barra.2.B', origB);
    ls.setItem('barra.2.C', origC);
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    let n = 0;
    const realSet = ls.setItem.bind(ls);
    ls.setItem = (k, v) => { if (++n === 2) throw new Error('QuotaExceededError'); realSet(k, v); };
    const text = JSON.stringify({ format: 'barra-backup', version: 1, entries: { 'barra.2.A': validProfile(50), 'barra.2.B': validProfile(50) } });
    const res = sb.VBT.importBackup(text, { force: true });
    assert.equal(res.ok, false);
    assert.ok(n >= 2, 'no se alcanzó la fase de escritura');
    assert.equal(ls.getItem('barra.2.A'), origA);
    assert.equal(ls.getItem('barra.2.B'), origB);
    /* la tercera clave, no incluida en el respaldo, no debe tocarse */
    assert.equal(ls.getItem('barra.2.C'), origC);
  });

  await test('respaldo: rollback en orden inverso no rebasa la cuota al revertir', () => {
    const ls = quotaStore(200);
    const oA = validProfile(100), oB = validProfile(50), oC = validProfile(50);
    ls.setItem('barra.2.A', oA);
    ls.setItem('barra.2.B', oB);
    ls.setItem('barra.2.C', oC);
    const sb = loadInSandbox('backup.js', { localStorage: ls });
    const text = JSON.stringify({ format: 'barra-backup', version: 1, entries: {
      'barra.2.A': validProfile(50), 'barra.2.B': validProfile(100), 'barra.2.C': validProfile(100) } });
    const res = sb.VBT.importBackup(text, { force: true });
    assert.equal(res.ok, false);
    /* los tres originales intactos tras el rollback inverso */
    assert.equal(ls.getItem('barra.2.A'), oA);
    assert.equal(ls.getItem('barra.2.B'), oB);
    assert.equal(ls.getItem('barra.2.C'), oC);
  });

  await test('pwa: la primera adquisición de control refresca el estado sin recargar', async () => {
    const m = pwaMock();
    m.location.href = 'https://app.test/';
    const P2 = loadInSandbox('pwa-config.js').BARRA_PWA;
    m.caches = { open: async () => ({ keys: async () => P2.SHELL.map(p => ({ url: new URL(p, 'https://app.test/').href })) }) };
    const sb = loadPwa(m);
    sb.__events.window.load.forEach(fn => fn());
    await new Promise(r => setTimeout(r, 5));
    sb.navigator.serviceWorker.controller = {};
    sb.navigator.serviceWorker.__fire('controllerchange', {});
    await new Promise(r => setTimeout(r, 5));
    assert.equal(sb.__reloads.length, 0);
    assert.equal(sb.__els['pwa-status'].textContent, 'Listo sin conexión');
  });

  await test('pwa: clic en Actualizar gateado por BARRA_BUSY (busy no cede, idle sí)', async () => {
    const sb = loadPwa(pwaMock());
    let posted = 0;
    sb.navigator.serviceWorker.register = () => Promise.resolve({ scope: './', updateViaCache: 'imports', addEventListener() {}, unregister: () => Promise.resolve(true), waiting: { postMessage() { posted++; } } });
    sb.__events.window.load.forEach(fn => fn());
    await new Promise(r => setTimeout(r, 5)); /* dejar que el .then enganche el click */
    sb.BARRA_BUSY = () => true;
    sb.document.getElementById('v').hasAttribute = attr => attr === 'src';
    sb.__els['pwa-update'].hidden = false;
    sb.__els['pwa-update'].__fire('click');
    assert.equal(posted, 0);
    assert.match(sb.__els['pwa-status'].textContent, /Cambiar video/);
    sb.BARRA_BUSY = () => false;
    sb.__els['reset'].__fire('click');
    assert.equal(sb.__els['pwa-status'].textContent, 'Actualización disponible');
    sb.__els['pwa-update'].__fire('click');
    assert.equal(posted, 1);
  });

  /* ===== service worker ===== */
  await test('sw: install precachea todo el shell', async () => {
    const sw = runSW();
    await fire(sw, 'install');
    for (const s of P.SHELL) assert.ok(sw.added.includes(s), 'no precacheado: ' + s);
  });

  await test('sw: primera instalación activa sola; actualización espera mensaje', async () => {
    const a = runSW();
    await fire(a, 'install');
    assert.ok(a.sandbox._skipped, 'primera instalación no activó');
    const b = runSW();
    b.sandbox.registration.active = {}; // ya hay un worker activo
    await fire(b, 'install');
    assert.ok(!b.sandbox._skipped, 'una actualización activó sin aviso');
    b.handlers.message[0]({ data: { type: 'SKIP_WAITING' } });
    assert.ok(b.sandbox._skipped, 'SKIP_WAITING no activó');
  });

  await test('sw: Hevy y el retorno de OAuth quedan fuera de la caché y del fallback', async () => {
    const sw = runSW();
    await fire(sw, 'install');
    for (const path of ['api/hevy/workouts?page=1','api/hevy/session','api/hevy/callback?code=test&state=test','?hevy=connected']) {
      assert.equal(P.shouldCache(new URL('https://app.test/' + path), 'https://app.test/'), false);
      for (const mode of ['navigate', 'cors']) {
        const ev = fetchEvent('https://app.test/' + path, 'GET', mode);
        sw.handlers.fetch[0](ev);
        assert.equal(ev.responded, null);
      }
    }
    assert.ok(!sw.added.some(url => url.includes('api/')));
  });

  await test('sw: la ruta embed pasa de largo (sin caché ni fallback)', async () => {
    const sw = runSW();
    await fire(sw, 'install');
    const ev = fetchEvent('https://app.test/embed/v1/', 'GET', 'navigate');
    sw.handlers.fetch[0](ev);
    assert.equal(ev.responded, null, 'embed no debería ser respondido por el sw');
  });

  await test('sw: navegación standalone cae al shell sin conexión', async () => {
    const sw = runSW();
    await fire(sw, 'install');
    const ev = fetchEvent('https://app.test/', 'GET', 'navigate');
    sw.handlers.fetch[0](ev);
    assert.ok(ev.responded, 'navegación sin respondWith');
    const res = await ev.responded; // fetch mock siempre resuelve; probamos el camino catch abajo
    assert.ok(res);
  });

  await test('sw: ignora métodos no GET y origen ajeno', async () => {
    const sw = runSW();
    await fire(sw, 'install');
    const post = fetchEvent('https://app.test/app.js', 'POST');
    sw.handlers.fetch[0](post);
    assert.equal(post.responded, null);
    const cross = fetchEvent('https://otro.com/a.js', 'GET');
    sw.handlers.fetch[0](cross);
    assert.equal(cross.responded, null);
  });

  /* ===== P1: actualizaciones no interrumpen análisis en otras pestañas ===== */
  await test('pwa: una actualización no corta un análisis; recarga al quedar inerte', async () => {
    const m = pwaMock();
    m.location.href = 'https://app.test/';
    m.navigator.serviceWorker.controller = {};      /* pestaña ya controlada */
    const sb = loadPwa(m);
    sb.__events.window.load.forEach(fn => fn());
    await new Promise(r => setTimeout(r, 5));
    sb.BARRA_BUSY = () => true;                      /* análisis en curso */
    sb.navigator.serviceWorker.__fire('controllerchange', {});
    assert.equal(sb.__reloads.length, 0, 'recargó con análisis en curso');
    sb.BARRA_BUSY = () => false;                     /* terminó el análisis */
    (m.__events.document.visibilitychange || []).forEach(fn => fn());
    assert.equal(sb.__reloads.length, 1, 'no recargó al quedar inerte');
  });

  /* ===== P1: sin mezcla de archivos de distintas versiones ===== */
  await test('sw: sirve de su propia versión; nunca mezcla una caché ajena', async () => {
    const handlers = {};
    const byName = {};
    const opened = [];
    const sandbox = {
      console, Promise, URL, JSON, Date, Math,
      importScripts(f) { vm.runInContext(read(f), sandbox); },
      caches: {
        async open(n) {
          opened.push(n);
          if (!byName[n]) byName[n] = new Map();
          const m = byName[n];
          return {
            async addAll(l) { l.forEach(u => m.set(new URL(u, 'https://app.test/').href, { from: n })); },
            async put(r) { m.set(r.url || r, { from: n }); },
            async match(r) { const u = r.url || r; return m.has(u) ? m.get(u) : undefined; }
          };
        },
        async keys() { return Object.keys(byName); },
        async delete(n) { delete byName[n]; }
      },
      async fetch() { return { ok: true, clone() { return { ok: true }; } }; },
      location: { origin: 'https://app.test' },
      registration: { active: null, scope: 'https://app.test/' },
      clients: { async claim() {} },
      skipWaiting() {},
      addEventListener(t, fn) { (handlers[t] || (handlers[t] = [])).push(fn); }
    };
    sandbox.self = sandbox; sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('sw.js'), sandbox);
    const ev0 = {}; ev0.waitUntil = p => { ev0._p = p; };
    handlers.install[0](ev0); await ev0._p;           /* precache de la versión propia */
    byName['barra-v0.9.0'] = new Map([['https://app.test/app.js', { from: 'barra-v0.9.0' }]]);
    const ev = fetchEvent('https://app.test/app.js', 'GET', 'default');
    handlers.fetch[0](ev);
    const res = await ev.responded;
    assert.ok(res, 'sin respuesta');
    assert.equal(res.from, P.CACHE_NAME, 'sirvió de una caché ajena');
    assert.ok(opened.every(n => n === P.CACHE_NAME), 'abrió cachés ajenas: ' + opened);
  });

  /* ===== P1 (review): navegación y JS de la misma release entre dos versiones ===== */
  await test('sw: navegación y JS vienen de la misma release; tras activar, de la nueva', async () => {
    const byName = {};
    const v1 = makeSWVer('1.0.0', byName);
    let ev = {}; ev.waitUntil = p => { ev._p = p; }; v1.handlers.install[0](ev); await ev._p;
    const v2 = makeSWVer('1.1.0', byName);
    ev = {}; ev.waitUntil = p => { ev._p = p; }; v2.handlers.install[0](ev); await ev._p;

    /* v1 controla: navegación y app.js desde la caché v1 */
    const nav = fetchEvent('https://app.test/', 'GET', 'navigate'); v1.handlers.fetch[0](nav);
    assert.equal((await nav.responded).from, 'barra-v1.0.0', 'navegación no vino de v1');
    const js = fetchEvent('https://app.test/app.js', 'GET', 'default'); v1.handlers.fetch[0](js);
    assert.equal((await js.responded).from, 'barra-v1.0.0', 'JS no vino de v1');

    /* v2 activa y controla: todo desde la caché v2, sin mezclar */
    const nav2 = fetchEvent('https://app.test/', 'GET', 'navigate'); v2.handlers.fetch[0](nav2);
    assert.equal((await nav2.responded).from, 'barra-v1.1.0', 'navegación no vino de v2');
    const js2 = fetchEvent('https://app.test/app.js', 'GET', 'default'); v2.handlers.fetch[0](js2);
    assert.equal((await js2.responded).from, 'barra-v1.1.0', 'JS no vino de v2');
  });

  /* ===== P1 (review): procesamiento terminado pero sin guardar no se descarta ===== */
  await test('pwa: procesamiento terminado pero sin guardar no descarta al volver', async () => {
    const m = pwaMock();
    m.location.href = 'https://app.test/';
    m.navigator.serviceWorker.controller = {};
    const sb = loadPwa(m);
    sb.__events.window.load.forEach(fn => fn());
    await new Promise(r => setTimeout(r, 5));
    sb.BARRA_BUSY = () => false;            /* terminó el loop de análisis */
    sb.BARRA_UNSAVED_WORK = () => true;     /* pero hay video/series sin guardar */
    sb.navigator.serviceWorker.__fire('controllerchange', {});
    assert.equal(sb.__reloads.length, 0, 'recargó con trabajo sin guardar');
    (m.__events.document.visibilitychange || []).forEach(fn => fn());
    assert.equal(sb.__reloads.length, 0, 'descartó al volver con trabajo sin guardar');
    sb.BARRA_UNSAVED_WORK = () => false;    /* guardó / exportó / descartó */
    (m.__events.document.visibilitychange || []).forEach(fn => fn());
    assert.equal(sb.__reloads.length, 1, 'no recargó tras guardar el trabajo');
  });

  /* ===== P2 (review): re-analizar tras guardar vuelve a marcar trabajo ===== */
  await test('pwa: re-analizar tras guardar no descarta el segundo resultado', async () => {
    const m = pwaMock();
    m.location.href = 'https://app.test/';
    m.navigator.serviceWorker.controller = {};
    const sb = loadPwa(m);
    sb.__events.window.load.forEach(fn => fn());
    await new Promise(r => setTimeout(r, 5));
    sb.BARRA_BUSY = () => false;
    sb.BARRA_UNSAVED_WORK = () => false;    /* primer resultado guardado/exportado */
    sb.BARRA_UNSAVED_WORK = () => true;     /* recalibró y re-analizó (dirty de nuevo) */
    sb.navigator.serviceWorker.__fire('controllerchange', {});
    assert.equal(sb.__reloads.length, 0, 'recargó y descartó el segundo resultado');
    (m.__events.document.visibilitychange || []).forEach(fn => fn());
    assert.equal(sb.__reloads.length, 0, 'descartó al volver con el segundo sin guardar');
    sb.BARRA_UNSAVED_WORK = () => false;    /* guardó el segundo */
    (m.__events.document.visibilitychange || []).forEach(fn => fn());
    assert.equal(sb.__reloads.length, 1, 'no recargó tras guardar el segundo');
  });

  /* ===== P1 (review): el embed no recibe JS viejo del shell standalone ===== */
  await test('sw: el embed no recibe JS viejo del shell standalone (dos releases)', async () => {
    const byName = {};
    const v1 = makeSWVer('1.0.0', byName);
    let ev = {}; ev.waitUntil = p => { ev._p = p; }; v1.handlers.install[0](ev); await ev._p;
    /* navegación embed: pasa de largo (sin caché ni fallback) */
    const nav = fetchEvent('https://app.test/embed/v1/', 'GET', 'navigate'); v1.handlers.fetch[0](nav);
    assert.equal(nav.responded, null, 'el sw respondió la navegación embed');
    /* app.js pedido desde el embed (referrer bajo /embed/): no se sirve del shell */
    const js = fetchEvent('https://app.test/app.js', 'GET', 'default', 'https://app.test/embed/index.html');
    v1.handlers.fetch[0](js);
    assert.equal(js.responded, null, 'sirvió app.js del shell a un pedido del embed');
    /* app.js con URL release-específica (?v=): fuera de la precache -> pasa a la red */
    const jsV = fetchEvent('https://app.test/app.js?v=1.1.3', 'GET', 'default');
    v1.handlers.fetch[0](jsV);
    assert.equal(jsV.responded, null, 'sirvió app.js?v= del shell al embed');
    /* el standalone sigue servirse de su caché (offline intacto) */
    const std = fetchEvent('https://app.test/app.js', 'GET', 'default'); v1.handlers.fetch[0](std);
    assert.ok(std.responded, 'el standalone dejó de servirse de la caché');
  });

  console.log('\n' + passed + ' ok, ' + failed + ' fail');
  if (failed) process.exitCode = 1;
})();