import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { once } from 'node:events';
import { calculatePKCECodeChallenge } from 'oauth4webapi';
import { createHevyServer } from './api.js';

const origin = 'https://barra.example';
const config = { origin, clientId: 'test-app', clientSecret: 'test-app-secret' };
const api = '/api/hevy/';
const tokenUrl = 'https://hevy.com/api/token';
const workoutsUrl = 'https://api.hevyapp.com/v1/workouts';
const minute = 60_000;

function token(account, extra = {}) {
  return Response.json({
    access_token: 'access-' + account, refresh_token: 'refresh-' + account,
    token_type: 'Bearer', expires_in: 3600,
    user_id: 'private-id', username: 'private-name', profile_pic: 'private-img', ...extra
  });
}

function pageData(id, page = 1) {
  return { page, page_count: 3, workouts: [{
    start_time: id === 'b' ? '2026-04-02T19:05:02Z' : '2026-04-01T19:05:02Z',
    exercises: [{
      title: 'Bench Press (Barbell)', exercise_template_id: '79D0BB3A',
      sets: [{ index: 0, weight_kg: 105.5, reps: 3, type: 'warmup' }, { index: 1, weight_kg: null, reps: null }]
    }]
  }] };
}

function fakePage(account, page) {
  const data = pageData(account, page);
  const workout = data.workouts[0];
  Object.assign(workout, { id: account, title: 'private', description: 'private', media: ['private'] });
  Object.assign(workout.exercises[0], { notes: 'private', pinned_notes: ['private'] });
  workout.exercises[0].sets[0].rpe = 8;
  workout.exercises[0].sets[1].type = 'private';
  return Response.json(data);
}

async function fixture(t) {
  let clock = 0;
  const fake = {
    grants: [], reads: [],
    grant: form => token(form.get('code')),
    read: (url, init) => fakePage(init.headers.Authorization.slice('Bearer access-'.length),
      Number(new URL(url).searchParams.get('page'))),
    async fetch(url, init) {
      if (url === tokenUrl) {
        const form = new URLSearchParams(init.body);
        fake.grants.push({ ...init, form });
        return fake.grant(form, init);
      }
      fake.reads.push({ url, ...init });
      return fake.read(url, init);
    }
  };
  const server = createHevyServer({ ...config, fetchImpl: fake.fetch, now: () => clock });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  function send(route, cookie, { headers = {}, method = 'GET', body } = {}) {
    const callback = route.startsWith('callback?');
    return new Promise((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1', port: server.address().port, method,
        path: route.startsWith('/') ? route : api + route,
        headers: {
          Host: 'barra.example',
          ...(callback ? { 'Sec-Fetch-Site': 'cross-site' } : { 'X-Barra': '1' }),
          ...(method === 'POST' && { Origin: origin }),
          ...(cookie && { Cookie: cookie }), ...headers
        }
      }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({
          status: res.statusCode, headers: res.headers,
          cookie: res.headers['set-cookie']?.[0].split(';')[0], body: text && JSON.parse(text)
        }));
      });
      req.on('error', reject);
      req.end(body);
    });
  }

  const post = (route, cookie) => send(route, cookie, { method: 'POST' });
  async function begin() {
    const start = await post('connect');
    assert.equal(start.status, 200);
    const url = new URL(start.body.url);
    return { ...start, url, state: url.searchParams.get('state') };
  }
  function finish(flow, code) {
    return send('callback?state=' + flow.state + '&code=' + code, flow.cookie);
  }
  async function login(account) {
    const res = await finish(await begin(), account);
    assert.equal(res.headers.location, '/?hevy=connected');
    return res.cookie;
  }
  return { send, post, begin, finish, login, fake, advance: ms => { clock += ms; } };
}

test('exige origen HTTPS canónico y las credenciales de la aplicación', () => {
  for (const origin of ['http://barra.example', 'https://barra.example/', 'https://u:p@barra.example', 'bad']) {
    assert.throws(() => createHevyServer({ ...config, origin }), /BARRA_ORIGIN/);
  }
  assert.throws(() => createHevyServer({ ...config, clientSecret: ' ' }), /HEVY_CLIENT_SECRET/);
});

test('autorización, PKCE, sesión rotada y dos atletas aislados con paginación mínima', async t => {
  const { send, begin, finish, login, fake } = await fixture(t);
  const start = await begin();
  const q = start.url.searchParams;
  assert.equal(start.url.origin + start.url.pathname, 'https://hevy.com/oauth/authorize');
  assert.equal(q.get('scope'), 'read-workout');
  assert.equal(q.get('redirect_uri'), origin + api + 'callback');
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('client_id'), config.clientId);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.ok(start.state.length >= 32);
  assert.ok(!q.has('code_verifier') && !q.has('client_secret'));
  assert.deepEqual((await send('session', start.cookie)).body, { connected: false });

  const result = await finish(start, 'a');
  assert.equal(result.status, 303);
  assert.equal(result.headers.location, '/?hevy=connected');
  assert.equal(result.headers['referrer-policy'], 'no-referrer');
  assert.notEqual(result.cookie, start.cookie);
  for (const response of [start, result]) {
    assert.match(response.headers['set-cookie'][0], /^__Host-barra-hevy=[^;]+; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
    assert.match(response.headers['cache-control'], /no-store/);
    assert.doesNotMatch(JSON.stringify(response), /test-app-secret|access-a|refresh-a|private-/);
  }
  const grant = fake.grants[0];
  assert.equal(grant.method, 'POST');
  assert.equal(grant.redirect, 'manual');
  assert.equal(grant.form.get('client_id'), config.clientId);
  assert.equal(grant.form.get('client_secret'), config.clientSecret);
  assert.equal(grant.form.get('grant_type'), 'authorization_code');
  assert.equal(grant.form.get('redirect_uri'), q.get('redirect_uri'));
  assert.equal(await calculatePKCECodeChallenge(grant.form.get('code_verifier')), q.get('code_challenge'));

  const a = result.cookie;
  const b = await login('b');
  assert.notEqual(a, b);
  assert.deepEqual((await send('session', a)).body, { connected: true, expires_in: 7200 });
  assert.equal((await send('workouts', start.cookie)).status, 401);
  const first = await send('workouts?page=2', a);
  assert.match(first.headers['cache-control'], /no-store/);
  assert.deepEqual(first.body, pageData('a', 2));
  assert.deepEqual((await send('workouts', b)).body, pageData('b'));
  assert.equal(fake.reads.length, 2);
  assert.equal(fake.reads[0].url, workoutsUrl + '?page=2&pageSize=5');
  assert.equal(fake.reads[0].method, 'GET');
  assert.equal(fake.reads[0].redirect, 'error');
  assert.deepEqual(fake.reads[0].headers, { Authorization: 'Bearer access-a' });
  assert.deepEqual(fake.reads[1].headers, { Authorization: 'Bearer access-b' });
});

test('state vinculado al navegador, de un solo uso y con vencimiento', async t => {
  const { send, begin, finish, advance, fake } = await fixture(t);
  const first = await begin();
  const other = await begin();
  assert.notEqual(first.state, other.state);
  assert.notEqual(first.url.searchParams.get('code_challenge'), other.url.searchParams.get('code_challenge'));
  for (const flow of [{ ...first, cookie: other.cookie }, { ...first, cookie: undefined },
    { ...first, state: '' }, { ...first, state: first.state + '&state=' + first.state }]) {
    assert.equal((await finish(flow, 'a')).headers.location, '/?hevy=error');
  }
  assert.equal(fake.grants.length, 0);
  const results = await Promise.all([finish(first, 'a'), finish(first, 'a')]);
  assert.deepEqual(results.map(r => r.headers.location).sort(), ['/?hevy=connected', '/?hevy=error']);
  assert.equal((await send('session', first.cookie)).body.connected, false);
  advance(10 * minute);
  assert.equal((await finish(other, 'b')).headers.location, '/?hevy=error');
  assert.equal(fake.grants.length, 1);
});

test('denegación y error de proveedor nunca reflejan información sensible', async t => {
  const { send, begin, finish, fake } = await fixture(t);
  const flow = await begin();
  const denied = await send('callback?state=' + flow.state + '&error=access_denied&error_description=private-error', flow.cookie);
  assert.equal(denied.headers.location, '/?hevy=denied');
  assert.doesNotMatch(JSON.stringify(denied), /private-error/);
  assert.equal(fake.grants.length, 0);
  assert.equal((await finish(flow, 'a')).headers.location, '/?hevy=error');
  const wrongScope = await begin();
  const unrequested = await finish(wrongScope, 'a&scope=modify-workout');
  assert.equal(unrequested.headers.location, '/?hevy=error');
  assert.equal(fake.grants.length, 0);
  for (const grant of [
    () => token('a', { scope: 'read-workout modify-workout' }),
    () => token('a', { refresh_token: undefined }),
    () => Response.json({ error: 'invalid_grant', error_description: 'private-error' }, { status: 400 }),
    () => { throw new Error('private-error'); }
  ]) {
    fake.grant = grant;
    const error = await finish(await begin(), 'a');
    assert.equal(error.headers.location, '/?hevy=error');
    assert.doesNotMatch(JSON.stringify(error), /private-error/);
    assert.equal((await send('session', error.cookie)).body.connected, false);
  }
});

test('protección de origen, acciones y rutas cerradas, sin servir archivos ni actuar de proxy', async t => {
  const { send, login, fake } = await fixture(t);
  const cookie = await login('a');
  for (const headers of [{ 'X-Barra': '' }, { Origin: '' }, { Origin: 'https://otro.example' },
    { 'Sec-Fetch-Site': 'same-site' }]) {
    const res = await send('disconnect', cookie, { method: 'POST', headers });
    assert.equal(res.status, 403);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  }
  assert.equal((await send('disconnect', cookie)).status, 405);
  assert.equal((await send('workouts', cookie, { headers: { 'X-Barra': '' } })).status, 403);
  assert.equal((await send('workouts', cookie, { headers: { Host: 'otro.example' } })).status, 404);
  assert.equal((await send('workouts', cookie, { method: 'OPTIONS' })).status, 405);
  assert.equal((await send('connect', cookie, { method: 'POST', body: 'file' })).status, 400);
  for (const path of ['/.env', '/server.js', '/api/hevy/profile', '/api/hevy/../server.js']) {
    assert.equal((await send(path, cookie)).status, 404);
  }
  for (const query of ['page=0', 'page=1.5', 'page=1&page=2', 'page=-1', 'url=https://otro.example', 'page=1&token=a']) {
    assert.equal((await send('workouts?' + query, cookie)).status, 400);
  }
  assert.equal(fake.reads.length, 0);
  assert.equal((await send('session', cookie)).body.connected, true);
});

test('renueva una sola vez por sesión, rota el token y vence a las dos horas sin actividad de fondo', async t => {
  const { send, login, fake, advance } = await fixture(t);
  const cookie = await login('a');
  advance(60 * minute);
  assert.deepEqual((await send('session', cookie)).body, { connected: true, expires_in: 3600 });
  assert.equal(fake.grants.length, 1);
  assert.equal(fake.reads.length, 0);

  fake.grant = async () => {
    await new Promise(resolve => setTimeout(resolve, 25));
    return token('a2', { expires_in: 300, scope: 'read-workout' });
  };
  const responses = await Promise.all([send('workouts', cookie), send('workouts?page=2', cookie)]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  assert.equal(fake.grants.length, 2);
  const refresh = fake.grants[1].form;
  assert.equal(refresh.get('grant_type'), 'refresh_token');
  assert.equal(refresh.get('refresh_token'), 'refresh-a');
  assert.equal(refresh.get('client_secret'), config.clientSecret);
  assert.equal(refresh.get('client_id'), config.clientId);
  assert.ok(fake.reads.every(r => r.headers.Authorization === 'Bearer access-a2'));

  advance(5 * minute);
  fake.grant = () => token('a3');
  assert.equal((await send('workouts', cookie)).status, 200);
  assert.equal(fake.grants[2].form.get('refresh_token'), 'refresh-a2');
  advance(55 * minute);
  assert.equal((await send('session', cookie)).body.connected, false);
  assert.equal((await send('workouts', cookie)).status, 401);
  assert.equal(fake.reads.length, 3);
  assert.equal(fake.grants.length, 3);
});

test('la revocación y una renovación fallida eliminan las credenciales sin reintentar', async t => {
  const { send, login, fake, advance } = await fixture(t);
  for (const status of [401, 403]) {
    const cookie = await login('a');
    fake.read = () => new Response(new ReadableStream({
      cancel() { throw new Error('private-error'); }
    }), { status });
    const res = await send('workouts', cookie);
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { connected: false });
    assert.deepEqual((await send('session', cookie)).body, { connected: false });
    assert.equal((await send('workouts', cookie)).status, 401);
  }
  assert.equal(fake.reads.length, 2);
  const cookie = await login('b');
  fake.grant = () => Response.json({ error: 'invalid_grant' }, { status: 400 });
  advance(60 * minute);
  assert.equal((await send('workouts', cookie)).status, 401);
  assert.equal((await send('workouts', cookie)).status, 401);
  assert.equal((await send('session', cookie)).body.connected, false);
  assert.equal(fake.grants.length, 4);
  assert.equal(fake.reads.length, 2);
});

test('límites y fallos transitorios no se confunden con revocaciones ni filtran la respuesta', async t => {
  const { send, login, fake } = await fixture(t);
  const cookie = await login('a');
  for (const [status, read] of [
    [429, () => new Response(null, { status: 429 })],
    [502, () => new Response('private-error', { status: 503 })],
    [502, () => { throw new Error('private-error'); }],
    [502, () => Response.json({ ...pageData('a'), page: 2 })],
    [502, () => Response.json({ ...pageData('a'), workouts: [{start_time:{ notes:'private-error' }}] })]
  ]) {
    fake.read = read;
    const res = await send('workouts', cookie);
    assert.equal(res.status, status);
    assert.doesNotMatch(JSON.stringify(res), /private-error/);
    assert.equal((await send('session', cookie)).body.connected, true);
  }
});

test('desconexión idempotente, inmediata y aislada aun con lecturas en vuelo', async t => {
  const { send, post, login, fake } = await fixture(t);
  const a = await login('a');
  const b = await login('b');
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  fake.read = () => { started.resolve(); return pending.promise; };
  const read = send('workouts', a);
  await started.promise;
  const res = await post('disconnect', a);
  assert.deepEqual(res.body, { connected: false });
  assert.match(res.headers['set-cookie'][0], /Max-Age=0/);
  assert.equal(fake.reads[0].signal.aborted, true);
  pending.resolve(fakePage('a', 1));
  assert.equal((await read).status, 401);
  assert.equal((await send('workouts', a)).status, 401);
  assert.equal((await post('disconnect', a)).status, 200);
  assert.equal((await send('session', b)).body.connected, true);
  assert.equal(fake.reads.length, 1);
});

test('una desconexión durante el intercambio o la renovación impide reabrir la sesión', async t => {
  const { send, post, login, begin, finish, fake, advance } = await fixture(t);
  const active = await login('a');
  advance(60 * minute);
  const pending = await begin();
  for (const cookie of [active, pending.cookie]) {
    const started = Promise.withResolvers();
    const grant = Promise.withResolvers();
    fake.grant = () => { started.resolve(); return grant.promise; };
    const result = cookie === active ? send('workouts', cookie) : finish(pending, 'b');
    await started.promise;
    await post('disconnect', cookie);
    grant.resolve(token('late'));
    const res = await result;
    if (cookie === active) assert.equal(res.status, 401);
    else assert.equal(res.headers.location, '/?hevy=error');
    assert.equal(res.cookie, undefined);
    assert.deepEqual((await send('session', cookie)).body, { connected: false });
  }
  assert.equal(fake.reads.length, 0);
});
