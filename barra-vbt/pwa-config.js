/* BARRA VBT — política PWA compartida.
   La carga sw.js vía importScripts y también los tests en Node.
   Todo es puro: sin DOM ni red, para poder verificarlo fuera del navegador. */
(function (root) {
  'use strict';

  const APP_VERSION = '1.20.3';
  const CACHE_PREFIX = 'barra';
  const CACHE_NAME = CACHE_PREFIX + '-v' + APP_VERSION;

  /* Shell de la aplicación: todo lo necesario para arrancar sin conexión.
     Rutas relativas para funcionar bajo cualquier prefijo de despliegue.
     Los videos del usuario, frames, blob: y exportaciones quedan fuera. */
  const SHELL = [
    './',
    './index.html',
    './i18n.js',
    './manifest-en.webmanifest',
    './vendor/mp4box.min.js',
    './webcodecs.js',
    './sampling.js',
    './analytics.js',
    './detection.js',
    './barra-core.js',
    './tracking-worker.js',
    './tracking.js',
    './tracking.wasm',
    './analytics.wasm',
    './detection.wasm',
    './app.js',
    './hevy.js',
    './hevy.css',
    './ghost.js',
    './ghost.css',
    './sticking.js',
    './sticking.css',
    './coach.js',
    './insights.js',
    './bench-demo.mp4',
    './deadlift-demo.mp4',
    './vbt.js',
    './sessions.js',
    './idb.js',
    './backup.js',
    './pwa.js',
    './pwa-config.js',
    './sw.js',
    './vbt.css',
    './simple.css',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/maskable-512.png',
    './demo.mp4'
  ];

  /* La ruta de embed (#1) pertenece a otro flujo: nunca se cachea ni recibe
     el fallback de navegación de la app standalone. */
  function isEmbed(pathname) {
    return /(^|\/)embed(\/|$)/.test(pathname || '');
  }

  /* Qué se puede cachear. Solo GET, mismo origen, ni blob:/data:/filesystem:,
     ni la ruta embed, y únicamente las rutas del shell explícito (SHELL)
     resueltas contra el scope del registro (soporta subpath, p. ej. GitHub
     Pages). Cualquier otra ruta pasa de largo. */
  function shouldCache(url, scope) {
    if (!url || !url.protocol) return false;
    if (url.protocol === 'blob:' || url.protocol === 'data:' || url.protocol === 'filesystem:') return false;
    if (!scope) return false;
    let scopeUrl;
    try { scopeUrl = new URL(scope); } catch (e) { return false; }
    if (url.origin !== scopeUrl.origin) return false;
    if (isEmbed(url.pathname)) return false;
    const rootUrl = scope.endsWith('/') ? scope : scope + '/';
    return SHELL.some(p => {
      try { return new URL(p, rootUrl).href === url.href; } catch (e) { return false; }
    });
  }

  root.BARRA_PWA = { APP_VERSION, CACHE_NAME, CACHE_PREFIX, SHELL, isEmbed, shouldCache };
})(typeof self !== 'undefined' ? self : globalThis);
