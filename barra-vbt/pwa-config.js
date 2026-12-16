/* BARRA VBT — política PWA compartida.
   La carga sw.js vía importScripts y también los tests en Node.
   Todo es puro: sin DOM ni red, para poder verificarlo fuera del navegador. */
(function (root) {
  'use strict';

  const APP_VERSION = '1.0.0';
  const CACHE_PREFIX = 'barra';
  const CACHE_NAME = CACHE_PREFIX + '-v' + APP_VERSION;

  /* Shell de la aplicación: todo lo necesario para arrancar sin conexión.
     Rutas relativas para funcionar bajo cualquier prefijo de despliegue.
     Los videos del usuario, frames, blob: y exportaciones quedan fuera. */
  const SHELL = [
    './',
    './index.html',
    './app.js',
    './vbt.js',
    './backup.js',
    './pwa.js',
    './pwa-config.js',
    './vbt.css',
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
     ni la ruta embed, y únicamente las rutas del shell explícito (SHELL).
     Cualquier otra ruta del mismo origen (API, media del usuario, terceros)
     pasa de largo para no guardar datos ajenos ni servirlos viejos. */
  function shouldCache(url, origin) {
    if (!url || !url.protocol) return false;
    if (url.protocol === 'blob:' || url.protocol === 'data:' || url.protocol === 'filesystem:') return false;
    if (origin && url.origin && url.origin !== origin) return false;
    if (isEmbed(url.pathname)) return false;
    const base = origin || url.origin;
    if (!base) return false;
    const rootUrl = base.endsWith('/') ? base : base + '/';
    return SHELL.some(p => {
      try { return new URL(p, rootUrl).href === url.href; } catch (e) { return false; }
    });
  }

  root.BARRA_PWA = { APP_VERSION, CACHE_NAME, CACHE_PREFIX, SHELL, isEmbed, shouldCache };
})(typeof self !== 'undefined' ? self : globalThis);