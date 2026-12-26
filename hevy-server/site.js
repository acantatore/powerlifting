import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import '../barra-vbt/pwa-config.js';
import { createHevyServer } from './api.js';

const root = new URL('../barra-vbt/', import.meta.url);
const { SHELL } = globalThis.BARRA_PWA;
const types = {
  css:'text/css; charset=utf-8', js:'text/javascript; charset=utf-8', html:'text/html; charset=utf-8',
  png:'image/png', webmanifest:'application/manifest+json', mp4:'video/mp4', wasm:'application/wasm'
};
const escapeHTML = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function publicFiles(owner, contact) {
  const assets = new Map();
  // Only package the public app. Request paths never reach the filesystem.
  for (const path of [...SHELL, './embed/index.html', './embed/embed.js', './embed/memory-storage.js',
                      './snapshot.js', './embed-protocol.js', './privacy.html']) {
    if (path === './') continue;
    const url = new URL(path, root);
    const type = types[path.split('.').at(-1)];
    if (!type || !url.href.startsWith(root.href)) throw Error('Invalid asset ' + path);
    let data = readFileSync(url);
    if (path === './privacy.html' && owner && contact) {
      const info = escapeHTML(owner) + ' · ' + escapeHTML(contact);
      data = Buffer.from(data.toString().replace(/<!--contact-->.*?<!--end-->/g, () => info));
    }
    assets.set(path.slice(1), { data, type });
  }
  assets.set('/', assets.get('/index.html'));
  assets.set('/embed/', assets.get('/embed/index.html'));
  return assets;
}

function sendFile(req, res, asset) {
  let { data, type } = asset;
  res.setHeader('Content-Type', type);
  if (type === 'video/mp4') {
    res.setHeader('Accept-Ranges','bytes');
    const range = req.headers.range;
    const size = data.length;
    if (range && req.method === 'GET') {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      const start = m && m[1] ? Number(m[1]) : Math.max(0,size-Number(m?.[2]));
      const end = m && m[1] && m[2] ? Math.min(size-1, Number(m[2])) : size-1;
      if (!m || start > end) {
        res.writeHead(416,{'Content-Range':'bytes */'+size}).end();
        return;
      }
      res.statusCode = 206;
      res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
      data = data.subarray(start,end+1);
    }
  }
  res.setHeader('Content-Length',data.length);
  res.end(req.method === 'HEAD' ? undefined : data);
}

export function createBarraServer(config = {}) {
  const owner = config.owner?.trim(), contact = config.contact?.trim();
  const enabled = Boolean(config.clientId || config.clientSecret);
  if ((enabled || owner || contact) && (!owner || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(contact || ''))) {
    throw Error('Set PRIVACY_OWNER and PRIVACY_EMAIL before enabling Hevy.');
  }
  const files = publicFiles(owner, contact);
  const api = enabled ? createHevyServer(config) : null;
  const server = createServer((req,res) => {
    const path = req.url.split('?',1)[0];
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    if (path === '/api' || path.startsWith('/api/')) {
      if (api) return api.emit('request',req,res);
      res.setHeader('Content-Type','application/json');
      if (path === '/api/hevy/session' && req.method === 'GET') {
        return res.end(JSON.stringify({connected:false,available:false}));
      }
      res.writeHead(path.startsWith('/api/hevy/') ? 503 : 404).end('{}');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    if (path === '/healthz') return res.writeHead(200,{'Content-Type':'text/plain'}).end('ok');
    const file = files.get(path);
    if (!file) return res.writeHead(404).end();
    if (!path.startsWith('/embed/')) res.setHeader('X-Frame-Options','DENY');
    if (path !== '/privacy.html' && !req.url.includes('?')) res.setHeader('Cache-Control','no-cache');
    sendFile(req,res,file);
  });
  if (api) server.once('close', () => api.emit('close'));
  return server;
}
