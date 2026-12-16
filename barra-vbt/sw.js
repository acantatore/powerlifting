/* BARRA VBT — service worker.
   Precachea el shell versionado, sirve la app standalone sin conexión y deja
   pasar la ruta embed. Las actualizaciones se escalonan: el worker nuevo queda
   en espera hasta que la página (idle) pide activarlo. */
'use strict';

importScripts('pwa-config.js');

const P = self.BARRA_PWA;
const CACHE_NAME = P.CACHE_NAME;

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(P.SHELL);
}

async function cleanupOld() {
  const keys = await caches.keys();
  await Promise.all(
    keys.filter(k => k.startsWith(P.CACHE_PREFIX + '-') && k !== CACHE_NAME).map(k => caches.delete(k))
  );
}

self.addEventListener('install', event => {
  event.waitUntil(
    precache().then(() => {
      /* Primera instalación: activa ya. En una actualización, espera el
         mensaje SKIP_WAITING de pwa.js para no cortar un análisis en curso. */
      if (!self.registration.active) self.skipWaiting();
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await cleanupOld();
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (P.isEmbed(url.pathname)) return; /* embed: sin caché ni fallback */
  /* Assets pedidos desde una página embed (referrer bajo /embed/): nunca se
     sirven del shell standalone cacheado, sino de la red (JS fresco). */
  if (req.referrer) {
    try { if (P.isEmbed(new URL(req.referrer).pathname)) return; } catch (e) {}
  }
  if (!P.shouldCache(url, self.registration.scope)) return;

  if (req.mode === 'navigate') {
    /* Navegación cache-first: siempre el shell de ESTA versión, para que el
       HTML y el JS que pide vengan de la misma caché versionada (sin mezclar
       releases). La red sólo entra si aún no hay shell cacheado. */
    event.respondWith(
      caches.open(CACHE_NAME).then(c =>
        c.match('./index.html').then(m => m || c.match('./')).then(hit => hit || fetch(req))
      )
    );
    return;
  }

  /* Assets estáticos: caché primero (solo la caché de este worker), con
     refresco en segundo plano. */
  event.respondWith(
    caches.open(CACHE_NAME).then(c => c.match(req)).then(hit =>
      hit ||
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, copy));
        return res;
      })
    )
  );
});