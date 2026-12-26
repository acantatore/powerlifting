import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createBarraServer } from './site.js';

async function serve(t, config={}) {
  const app = createBarraServer(config);
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  return (path, opts) => fetch('http://127.0.0.1:' + app.address().port + path, opts);
}

test('standalone serves only application assets and stays usable without OAuth', async t => {
  const get = await serve(t);
  for (const path of ['/', '/index.html', '/hevy.js','/manifest.webmanifest','/sw.js','/embed/','/snapshot.js?v=1','/healthz','/privacy.html']) {
    assert.equal((await get(path)).status, 200, path);
  }
  for (const path of ['/README.md','/server.js','/hevy-server/hevy.js','/api','/.release.json','/test-session-ui.cjs','/api/other']) {
    assert.equal((await get(path)).status,404,path);
  }
  assert.equal((await get('/',{method:'POST'})).status,405);
  const session = await get('/api/hevy/session');
  assert.match(session.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await session.json(), {connected:false,available:false});
  assert.equal((await get('/api/hevy/connect',{method:'POST'})).status,503);
  assert.equal((await get('/api/hevy/workouts')).status,503);
});

test('Blood modules are usable with WebAssembly.instantiateStreaming', async t => {
  const get = await serve(t);
  for (const name of ['tracking', 'analytics', 'detection']) {
    const response = await get('/' + name + '.wasm');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/wasm');
    await WebAssembly.compileStreaming(response);
  }
});

test('MP4 supports seeking, HEAD and unsatisfiable ranges',async t=>{
  const get=await serve(t);
  const head=await get('/bench-demo.mp4',{method:'HEAD'});
  assert.equal(head.headers.get('content-type'),'video/mp4');
  const size=Number(head.headers.get('content-length'));
  assert.ok(size>1024);
  const part=await get('/bench-demo.mp4',{headers:{range:'bytes=4-7'}});
  assert.equal(part.status,206);
  assert.equal(part.headers.get('content-range'),'bytes 4-7/'+size);
  assert.equal(await part.text(),'ftyp');
  assert.equal((await get('/bench-demo.mp4',{headers:{range:'bytes='+size+'-'}})).status,416);
});

test('OAuth requires complete settings and a public contact. The secret remains server-side',async t=>{
  const config={origin:'https://example.org',clientId:'fixture',clientSecret:'private-fixture'};
  assert.throws(()=>createBarraServer(config),/PRIVACY/);
  const get=await serve(t,{...config,owner:'Team <B>',contact:'dev@example.org'});
  const privacy=await (await get('/privacy.html')).text();
  assert.ok(privacy.includes('Team &lt;B&gt;') && privacy.includes('dev@example.org'));
  assert.ok(!privacy.includes(config.clientSecret));
  assert.equal((await get('/api/hevy/session')).status,404);
});
