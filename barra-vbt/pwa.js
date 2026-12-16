/* BARRA VBT — instalación PWA, estado sin conexión, actualizaciones y respaldo.
   Requiere pwa-config.js (carga BARRA_PWA) antes que este archivo. */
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

  function setStatus(text, cls) {
    if (statusEl) { statusEl.textContent = text; statusEl.className = 'pwa-status ' + (cls || ''); }
  }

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

  /* Respaldo / restauración versionada (todo queda en el dispositivo). */
  if (backupBtn) backupBtn.addEventListener('click', () => {
    if (!self.VBT || !VBT.exportBackup) return;
    const blob = new Blob([VBT.exportBackup()], { type: 'application/json' });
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
    setStatus(res.ok ? 'Respaldo restaurado' : 'Respaldo inválido: ' + (res.error || ''), res.ok ? 'ok' : 'bad');
    if (res.ok && typeof loadProfile === 'function') loadProfile();
    restoreInput.value = '';
  });

  /* Registro del service worker y ciclo de vida. */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).then(reg => {
        refreshStatus();
        /* Una actualización ya instalada (otra pestaña controlada por el worker viejo)
           no dispara updatefound; mostrar el botón si reg.waiting ya existe. */
        if (reg.waiting && updateBtn) updateBtn.hidden = false;

        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller && updateBtn) {
              updateBtn.hidden = false;
            }
          });
        });

        /* No recargar en la primera adquisición de control (visita inicial);
           solo cuando un update aceptado reemplaza al worker activo. */
        let hadController = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (hadController) location.reload();
          else refreshStatus(); /* primera adquisición: refrescar estado, sin recargar */
          hadController = true;
        });

        /* Ceder el control cuando la app está idle, para no cortar un análisis. */
        const release = () => {
          const w = reg.waiting || navigator.serviceWorker.controller;
          if (w) w.postMessage({ type: 'SKIP_WAITING' });
        };
        if (updateBtn) updateBtn.addEventListener('click', () => {
          if (!(self.BARRA_BUSY && BARRA_BUSY())) release();
        });
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden && updateBtn && !updateBtn.hidden && !(self.BARRA_BUSY && BARRA_BUSY())) release();
        });
      }).catch(() => setStatus('No se pudo registrar el service worker', 'bad'));
    });
  } else {
    setStatus('Este navegador no soporta instalación', 'bad');
  }

  window.addEventListener('online', refreshStatus);
})();