/* BARRA VBT — instalación PWA, estado sin conexión, actualizaciones y respaldo.
   Requiere pwa-config.js (carga BARRA_PWA) antes que este archivo.

   Dos reglas que evitan interrumpir trabajo y mezclar versiones:
   - SKIP_WAITING se manda al worker EN ESPERA (reg.waiting), no al controlador.
   - En controllerchange só se recarga si ya había un worker activo y la pestaña
     está inerte; la primera adquisición (visita inicial) nunca recarga. */
(function () {
  'use strict';

  const P = self.BARRA_PWA;
  const $ = id => document.getElementById(id);
  const statusEl = $('pwa-status');
  const installBtn = $('pwa-install');
  const updateBtn = $('pwa-update');
  const backupBtn = $('pwa-backup');
  const restoreInput = $('pwa-restore');

  let deferredPrompt = null;
  let hadController = false;   /* ¿ya había un worker controlando antes? */
  let pendingReload = false;   /* llegó una actualización con la app ocupada */

  /* Trabajo sin guardar: además del loop de análisis, un video cargado, una
     calificación o una serie no guardada. Un reload automático sólo cuando no
     quede nada por guardar/exportar/descartar. */
  const hasUnsavedWork = () => !!(self.BARRA_UNSAVED_WORK
    ? BARRA_UNSAVED_WORK()
    : (self.BARRA_BUSY && BARRA_BUSY()));

  function setStatus(text, cls) {
    if (statusEl) { statusEl.textContent = text; statusEl.className = 'pwa-status ' + (cls || ''); }
  }
  const showUpdate = () => { if (updateBtn) updateBtn.hidden = false; };

  /* ¿Están todos los assets del shell en caché? */
  async function shellReady() {
    if (!('caches' in self)) return false;
    try {
      const cache = await caches.open(P.CACHE_NAME);
      const keys = await cache.keys();
      const have = new Set(keys.map(r => r.url));
      return P.SHELL.every(p => {
        const u = new URL(p, location.href).href;
        return have.has(u) || have.has(u.replace(/\/$/, 'index.html'));
      });
    } catch { return false; }
  }

  async function refreshStatus() {
    const controlled = !!navigator.serviceWorker.controller;
    const ready = controlled && (await shellReady());
    if (ready) setStatus('Listo sin conexión', 'ok');
    else if (controlled) setStatus('Preparando recursos…', '');
    else setStatus('Conectá una vez para dejarla lista', '');
  }

  /* Botón de instalación (Chrome/Android). En iOS Safari se guía a mano. */
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    if (installBtn) installBtn.hidden = false;
  });
  if (installBtn) installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.hidden = true;
  });

  /* Respaldo / restauración versionada (todo queda en el dispositivo). Incluye
     la sección de sesiones (v2) cuando hay store disponible. */
  if (backupBtn) backupBtn.addEventListener('click', async () => {
    if (!self.VBT || !VBT.exportBackup) return;
    let sessionsDoc = null;
    try {
      if (self.BARRA_SESSIONS && self.BARRA_IDB) {
        const adapter = await BARRA_IDB.open();
        const st = BARRA_SESSIONS.createStore(adapter);
        sessionsDoc = await st.exportAll(); /* relaciones reales: sesión+bloques+sets+reps */
      }
    } catch (e) { /* sin store: respaldo sólo de perfiles */ }
    const blob = new Blob([VBT.exportBackup(sessionsDoc)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'barra-respaldo-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  if (restoreInput) restoreInput.addEventListener('change', async () => {
    const file = restoreInput.files && restoreInput.files[0];
    if (!file || !self.VBT || !VBT.importBackup) return;
    const text = await file.text();
    let res = VBT.importBackup(text);
    if (res.conflict && !confirm('Ya existen registros con esas claves. ¿Reemplazar?')) {
      restoreInput.value = ''; return;
    }
    if (res.conflict) res = VBT.importBackup(text, { force: true });
    /* Si el respaldo trae sesiones, se restauran sobre el store de sesiones.
     restoreSessions vive en VBT (backup.js), no en BARRA_SESSIONS. */
    let sres = null;
    let hasSessions = false;
    try { hasSessions = !!JSON.parse(text).sessions; } catch (e) { hasSessions = false; }
    if (res.ok && self.BARRA_IDB && hasSessions) {
      try {
        const adapter = await BARRA_IDB.open();
        sres = await VBT.restoreSessions(text, adapter, { force: !!res.conflict });
        if (sres.conflict) {
          if (!confirm('Ya existen sesiones con esas claves. ¿Reemplazar?')) {
            sres = { ok: false, error: 'sesiones en conflicto (no reemplazadas)' };
          } else {
            sres = await VBT.restoreSessions(text, adapter, { force: true });
          }
        }
      } catch (e) { sres = { ok: false, error: e.message }; }
    }
    const ok = res.ok && (!sres || sres.ok);
    setStatus(ok ? 'Respaldo restaurado' : 'Respaldo inválido: ' + ((res.error || (sres && sres.error)) || ''), ok ? 'ok' : 'bad');
    if (ok && typeof loadProfile === 'function') loadProfile();
    restoreInput.value = '';
  });

  /* Registro del service worker y ciclo de vida. */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).then(reg => {
        refreshStatus();
        hadController = !!navigator.serviceWorker.controller;

        /* Una actualización ya instalada (p. ej. por otra pestaña) no dispara
           updatefound: se muestra el botón enseguida. */
        if (reg.waiting) showUpdate();

        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
          });
        });

        navigator.serviceWorker.addEventListener('controllerchange', () => {
          /* Primera adquisición (visita inicial): no recargar, no pierde trabajo. */
          if (!hadController) { hadController = true; refreshStatus(); return; }
          /* Actualización con la app ocupada: posponer la recarga. */
          if (hasUnsavedWork()) { pendingReload = true; showUpdate(); return; }
          location.reload();
        });

        /* Liberar una actualización en espera sólo con la app inerte, y siempre
           hacia reg.waiting (el controlador todavía es el worker viejo). */
        const release = () => {
          if (hasUnsavedWork()) return;
          const waiting = reg.waiting;
          if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
        };
        if (updateBtn) updateBtn.addEventListener('click', release);

        /* Al volver a estar inerte: aplicar una recarga pendiente o liberar. */
        document.addEventListener('visibilitychange', () => {
          if (document.hidden || hasUnsavedWork()) return;
          if (pendingReload) { pendingReload = false; location.reload(); return; }
          if (updateBtn && !updateBtn.hidden) release();
        });
      }).catch(() => setStatus('No se pudo registrar el service worker', 'bad'));
    });
  } else {
    setStatus('Este navegador no soporta instalación', 'bad');
  }

  window.addEventListener('online', refreshStatus);
})();