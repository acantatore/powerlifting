import { createServer } from 'node:http';
import { AuthorizationResponseError, generateRandomState } from 'oauth4webapi';
import { hevyClient } from './hevy.js';

const cookieName = '__Host-barra-hevy';
const cookieFlags = '; Path=/; Secure; HttpOnly; SameSite=Lax';
const routes = new Map([
  ['/api/hevy/session', 'GET'],
  ['/api/hevy/connect', 'POST'],
  ['/api/hevy/callback', 'GET'],
  ['/api/hevy/workouts', 'GET'],
  ['/api/hevy/disconnect', 'POST']
]);

function readCookie(header = '') {
  const prefix = cookieName + '=';
  const matches = header.split(/;\s*/).filter(item => item.startsWith(prefix));
  if (matches.length === 1) return matches[0].slice(prefix.length);
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function redirect(res, result) {
  res.writeHead(303, { Location: '/?hevy=' + result });
  res.end();
}

export function createHevyServer({ origin, clientId, clientSecret, fetchImpl, now = Date.now }) {
  const base = URL.canParse(origin) && new URL(origin);
  if (base?.protocol !== 'https:' || base.origin !== origin || !clientId?.trim() || !clientSecret?.trim()) {
    throw new Error('Definí BARRA_ORIGIN (origen HTTPS sin barra final), HEVY_CLIENT_ID y HEVY_CLIENT_SECRET.');
  }
  const hevy = hevyClient({ origin, clientId, clientSecret, fetchImpl, now });

  // Una instancia, sin persistencia. El cierre invalida también las consultas en curso.
  const sessions = new Map();
  function forget(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    clearTimeout(session.timer);
    session.stop.abort();
  }
  function current(id) {
    const session = sessions.get(id);
    if (session && session.expires <= now()) forget(id);
    else return session;
  }
  function remember(res, data, ttl) {
    const id = generateRandomState();
    sessions.set(id, {
      ...data, expires: now() + ttl, stop: new AbortController(),
      timer: setTimeout(() => forget(id), ttl).unref()
    });
    res.setHeader('Set-Cookie', cookieName + '=' + id + cookieFlags);
  }

  async function callback(res, id, params) {
    const session = current(id);
    // Un retorno ajeno no puede consumir el intento legítimo de este navegador.
    if (!session?.pending || params.getAll('state').length !== 1 ||
        params.get('state') !== session.pending.state) return redirect(res, 'error');
    const pending = session.pending;
    session.pending = null; // Consumir una sola vez, incluso ante dos retornos simultáneos.
    try {
      const tokens = await hevy.exchange(params, pending, session.stop.signal);
      if (!current(id)) return redirect(res, 'error');
      forget(id);
      remember(res, { tokens }, 2 * 60 * 60 * 1000);
      redirect(res, 'connected');
    } catch (error) {
      forget(id);
      const denied = error instanceof AuthorizationResponseError && error.error === 'access_denied';
      redirect(res, denied ? 'denied' : 'error');
    }
  }

  async function workouts(res, id, page) {
    const expired = () => json(res, 401, { connected: false });
    const session = current(id);
    if (!session?.tokens) return expired();
    if (session.tokens.expires <= now() + 15_000) {
      // Hevy consume el refresh token en el primer uso. Compartir una única renovación.
      session.refreshing ??= hevy.refresh(session.tokens.refresh, session.stop.signal)
        .then(tokens => { session.tokens = tokens; })
        .catch(() => forget(id))
        .finally(() => { session.refreshing = null; });
      await session.refreshing;
      if (!current(id)) return expired();
    }
    let result;
    try {
      result = await hevy.workouts(session.tokens.access, page, session.stop.signal);
    } catch {
      if (!current(id)) return expired();
      return json(res, 502, { error: 'unavailable' });
    }
    if (!current(id)) return expired();
    if (result.status === 401 || result.status === 403) {
      forget(id);
      return expired();
    }
    if (result.status === 429) return json(res, 429, { error: 'rate_limit' });
    if (result.status !== 200) return json(res, 502, { error: 'unavailable' });
    json(res, 200, result.data);
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    const url = URL.canParse(req.url, origin) && new URL(req.url, origin);
    if (req.headers.host !== base.host || url?.origin !== origin || !routes.has(url.pathname)) {
      return json(res, 404, { error: 'not_found' });
    }
    if (req.method !== routes.get(url.pathname)) return json(res, 405, { error: 'method' });
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) {
      return json(res, 400, { error: 'body' });
    }
    const id = readCookie(req.headers.cookie);
    if (url.pathname === '/api/hevy/callback') return callback(res, id, url.searchParams);

    // Ninguna ruta de la app admite CORS. Los POST requieren además Origin exacto.
    const site = req.headers['sec-fetch-site'];
    if (req.headers['x-barra'] !== '1' || (site && site !== 'same-origin') ||
        ((req.method === 'POST' || req.headers.origin) && req.headers.origin !== origin)) {
      return json(res, 403, { error: 'origin' });
    }
    if (url.pathname === '/api/hevy/workouts') {
      const page = url.searchParams.get('page') ?? '1';
      if (url.searchParams.size > 1 || (url.search && !url.searchParams.has('page')) ||
          !/^[1-9]\d*$/.test(page) || !Number.isSafeInteger(Number(page))) {
        return json(res, 400, { error: 'page' });
      }
      return workouts(res, id, Number(page));
    }
    if (url.search) return json(res, 400, { error: 'query' });
    if (url.pathname === '/api/hevy/session') {
      const session = current(id);
      if (!session?.tokens) return json(res, 200, { connected: false });
      const seconds = Math.max(0, Math.floor((session.expires - now()) / 1000));
      return json(res, 200, { connected: true, expires_in: seconds });
    }
    if (url.pathname === '/api/hevy/disconnect') {
      forget(id);
      res.setHeader('Set-Cookie', cookieName + '=' + cookieFlags + '; Max-Age=0');
      return json(res, 200, { connected: false });
    }
    const { url: authorization, ...pending } = await hevy.authorize();
    forget(id);
    if (sessions.size >= 1024) return json(res, 503, { error: 'unavailable' });
    remember(res, { pending }, 10 * 60 * 1000);
    json(res, 200, { url: authorization });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      // Las excepciones de OAuth pueden contener códigos, tokens y datos de cuenta.
      if (!res.headersSent) json(res, 500, { error: 'unavailable' });
      else res.destroy();
    });
  });
  server.on('close', () => { for (const id of sessions.keys()) forget(id); });
  return server;
}
