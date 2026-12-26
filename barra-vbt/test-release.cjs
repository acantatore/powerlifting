/* BARRA VBT — guard de release: cada deploy con shell distinto debe bumps de
   APP_VERSION, así cada versión de caché es única y no se mezclan releases. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), assert = require('assert');
const dir = __dirname;
const src = fs.readFileSync(path.join(dir, 'pwa-config.js'), 'utf8');
const ver = src.match(/APP_VERSION = '([^']+)'/)[1];
const shell = src.match(/const SHELL = \[([\s\S]*?)\]/)[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
const h = crypto.createHash('sha256');
/* Normaliza CRLF->LF antes de hashear: la huella debe coincidir entre el
   árbol local (CRLF en Windows) y los blobs de GitHub (LF), si no el guard
   falla según desde dónde se corra. */
const norm = buf => buf.includes(13) ? buf.subarray().toString('latin1').replace(/\r\n/g, '\n') : buf;
for (const p of shell) { if (p === './') continue; try { const b = fs.readFileSync(path.join(dir, p)); h.update(Buffer.from(norm(b), 'latin1')); } catch (e) {} }
const hash = h.digest('hex');
if (process.argv.includes('--fingerprint')) {
  console.log(JSON.stringify({version:ver,shellHash:hash}));
  process.exit(0);
}

let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('ok - ' + name); } catch (e) { failed++; console.log('FAIL - ' + name + ': ' + e.message); } }

test('el shell actual tiene huella registrada', () => {
  const rel = JSON.parse(fs.readFileSync(path.join(dir, '.release.json'), 'utf8'));
  assert.equal(rel.version, ver, 'APP_VERSION desincronizado de .release.json');
});

test('shell distinto exige bump de APP_VERSION', () => {
  const rel = JSON.parse(fs.readFileSync(path.join(dir, '.release.json'), 'utf8'));
  if (rel.shellHash !== hash) {
    assert.notEqual(ver, rel.version,
      'el shell cambió pero APP_VERSION sigue en ' + rel.version + ': subilo para isolar la caché');
  }
});

test('APP_VERSION alimenta el nombre de caché', () => {
  assert.ok(src.includes("CACHE_NAME = CACHE_PREFIX + '-v' + APP_VERSION"),
    'CACHE_NAME debe derivar de APP_VERSION');
});

test('shell nuevo no reutiliza la versión de la release anterior', () => {
  const rel = JSON.parse(fs.readFileSync(path.join(dir, '.release.json'), 'utf8'));
  const prev = rel.previous;
  assert.ok(prev && prev.version && prev.shellHash,
    '.release.json debe registrar la release anterior (previous.version/previous.shellHash)');
  if (hash !== prev.shellHash) {
    assert.notEqual(ver, prev.version,
      'el shell cambió respecto de la release anterior pero APP_VERSION sigue en ' + prev.version + ': regenerar .release.json no debe reutilizar el id de caché');
  }
});

console.log('\n' + passed + ' ok, ' + failed + ' fail');
if (failed) process.exitCode = 1;