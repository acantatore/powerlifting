/* BARRA VBT — instalación PWA, estado sin conexión, actualizaciones y respaldo.
   Requiere pwa-config.js (carga BARRA_PWA) antes que este archivo.

   Dos reglas que evitan interrumpir trabajo y mezclar versiones:
   - SKIP_WAITING se manda al worker EN ESPERA (reg.waiting), no al controlador.
   - En controllerchange só se recarga si ya había un worker activo y la pestaña
     está inerte; la primera adquisición (visita inicial) nunca recarga. */
(function () {
  'use strict';
  const translate = globalThis.BARRA_I18N?.t ?? (value => value);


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

  /* La recarga espera a que se cierre el video, incluso después de exportar
     los resultados. También espera al análisis y la autorización de Hevy. */
  const hasUnsavedWork = () => !!(self.BARRA_UNSAVED_WORK
    ? BARRA_UNSAVED_WORK()
    : (self.BARRA_BUSY && BARRA_BUSY()));

  let statusLabel = '', statusDetail = ''
  globalThis.BARRA_I18N?.onChange(() => {
    if (statusEl && statusLabel) statusEl.textContent = translate(statusLabel) + statusDetail
  })
  function setStatus(text, cls, detail = '') {
    statusLabel = text
    statusDetail = detail
    if (statusEl) { statusEl.textContent = translate(text) + detail; statusEl.className = 'pwa-status ' + (cls || ''); }
  }
  const showUpdate = () => { if (updateBtn) updateBtn.hidden = false; };

  /* Journal de recuperación del rollback de perfiles: se persiste ANTES de la
     primera mutación (antes de escribir ningún perfil), así que si la pestaña
     muere con la escritura de sesión todavía pendiente, la próxima carga lo
     retoma desde localStorage (store durable). Clave fuera de barra.2.* para
     no ensuciar respaldos ni cheques. */
  const JOURNAL_KEY = 'barra....rnal';
  /* El journal se liga a un marcador de commit IDB durable: el marcador viaja
     en LA MISMA tx que las entidades restauradas (ver backup.js: opts.marker),
     así que "tx commiteada" y "marcador presente" son la MISMA escritura atómica
     y ya no hay una tx separada que pueda perderse entre medio. El journal se
     RETIENE hasta verificar el marcador leyéndolo de nuevo; si la pestaña muere
     antes de limpiarlo, el arranque distingue "tx commiteada" (marcador
     presente: los perfiles ya están restaurados, no se reversan) de "tx no
     commiteada" (sin marcador: se reversan los perfiles). */
  const COMMIT_MARK_STORE = 'reps';

  function newMarkerId() {
    return '__barra-commit__' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  /* Rollback de perfiles bajo cuota limitada: primero libera las entradas
     NUEVAS (sin valor previo) — eso libera espacio — y después restaura las
     originales en orden inverso, VERIFICANDO cada escritura leyendo de nuevo.
     Devuelve las claves que NO quedaron restauradas: la recuperación
     incompleta se reporta honestamente, no se traga la excepción. */
  function rollbackProfiles(snapPrev) {
    const failed = [];
    const keys = Object.keys(snapPrev);
    for (const k of keys) {
      if (snapPrev[k] !== null) continue;
      try { localStorage.removeItem(k); if (localStorage.getItem(k) !== null) failed.push(k); }
      catch (e) { failed.push(k); }
    }
    for (let i = keys.length - 1; i >= 0; i--) {
      const k = keys[i];
      if (snapPrev[k] === null) continue;
      try {
        localStorage.setItem(k, snapPrev[k]);
        if (localStorage.getItem(k) !== snapPrev[k]) failed.push(k);
      } catch (e) { failed.push(k); }
    }
    return failed;
  }

  /* Escribe el journal y lo VERIFICA leyéndolo de nuevo: sólo se mutan
     perfiles si el journal quedó durable y legible. Devuelve true si quedó
     verificado; si no, el restaurador aborta ANTES de tocar ningún perfil. */
  function writeJournal(journal) {
    const txt = JSON.stringify(journal);
    try {
      localStorage.setItem(JOURNAL_KEY, txt);
      return localStorage.getItem(JOURNAL_KEY) === txt;
    } catch (e) { return false; /* sin cuota ni para el journal */ }
  }
  function clearJournal() { try { localStorage.removeItem(JOURNAL_KEY); } catch (e) {} }

  /* Verifica que el marcador de commit quedó durable leyéndolo de nuevo. El
     marcador viaja en LA MISMA tx IDB que las entidades restauradas, así que
     acá sólo se LEE: si la tx commiteó, el marcador está. Devuelve true sólo
     si quedó legible; si no, el journal se RETIENE y el arranque completa la
     recuperación por su cuenta (nunca reversa perfiles ya restaurados). */
  async function verifyCommit(adapter, marker) {
    try {
      const back = await adapter.get(COMMIT_MARK_STORE, marker);
      return !!(back && back.id === marker);
    } catch (e) { return false; /* ilegible: se retiene el journal */ }
  }

  /* Retoma una recuperación interrumpida (cierre de pestaña a mitad): corre en
     cada carga, antes que cualquier otra operación de respaldo. Si el marcador
     de commit está, la tx de sesiones commiteó y los perfiles ya quedaron en
     el estado restaurado: sólo se limpia el journal (recuperación verificada).
     Si no está, la tx no commiteó: se reversan los perfiles al snapshot previo.
     Ante errores de lectura o de reversión el journal se RETIENE (no se limpia
     a ciegas): el próximo arranque reintenta, así nunca se pierde el estado de
     recuperación ni se reversan perfiles sin haber comprobado el marcador. */
  async function resumeJournal() {
    let j = null;
    try { j = JSON.parse(localStorage.getItem(JOURNAL_KEY)); } catch (e) { j = null; }
    if (!j || !j.prev || typeof j.prev !== 'object') return;
    let committed = false;
    let readable = true;
    if (j.marker && self.BARRA_IDB) {
      try {
        const adapter = await BARRA_IDB.open();
        const m = await adapter.get(COMMIT_MARK_STORE, j.marker);
        committed = !!(m && m.id === j.marker);
        if (committed) {
          clearJournal(); /* recuperación verificada: no reversar perfiles ya restaurados */
          try { await adapter.remove(COMMIT_MARK_STORE, j.marker); } catch (e) {}
        }
      } catch (e) {
        /* IDB ilegible: NO se puede saber si la tx commiteó. Se RETIENE el
           journal sin reversar ni limpiar; el próximo arranque reintenta. */
        readable = false;
      }
    }
    if (committed) return;
    if (!readable) {
      setStatus('Recuperación de respaldo pendiente: el store de sesiones es ilegible', 'bad');
      return;
    }
    const failed = rollbackProfiles(j.prev);
    if (failed.length) {
      /* Reversión incompleta: se RETIENE el journal para reintentar al
         próximo arranque; no se limpia a ciegas. */
      setStatus('Recuperación de respaldo incompleta en: ', 'bad', failed.join(', '));
      return;
    }
    clearJournal();
  }
  resumeJournal();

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
    if (self.BARRA_SESSIONS && self.BARRA_IDB) {
      try {
        const adapter = await BARRA_IDB.open();
        const st = BARRA_SESSIONS.createStore(adapter);
        sessionsDoc = await st.exportAll(); /* relaciones reales: sesión+bloques+sets+reps */
      } catch (e) {
        /* Un fallo de IDB NO degrada a respaldo sólo-perfiles: se propaga y se
           muestra en el estado para no exportar un backup incompleto sin avisar. */
        setStatus('Error al exportar sesiones: ', 'bad', (e && e.message || e));
        return;
      }
    }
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
    let text = await file.text();
    /* Restauración atómica/coherente de AMBOS stores:
       1. validar el documento COMPLETO (perfiles + sesiones) y recolectar
          TODOS los conflictos antes de escribir nada;
       2. confirmar UNA sola vez; cancelar deja perfil y sesiones intactos;
       3. escribir perfiles y, si hay sesiones, restaurarlas con una única tx.
       Un fallo de open/tx de IDB no deja un import de perfil commiteado. */
    let pchk = VBT.checkBackup ? VBT.checkBackup(text) : null;
    if (pchk && !pchk.ok && !pchk.conflict) {
      setStatus('Respaldo inválido: ', 'bad', pchk.error);
      restoreInput.value = ''; return;
    }
    let schk = null;
    let adapter = null;
    const doc = JSON.parse(text);
    const legacy = doc.version === 1 && !doc.sessions && self.BARRA_SESSIONS?.upgradeLegacyBackup;
    const hasSessions = !!(doc.sessions || legacy);
    if (hasSessions && (!self.BARRA_IDB || !self.VBT.checkSessions || !self.VBT.restoreSessions)) {
      setStatus('No se puede restaurar sin el almacenamiento de sesiones', 'bad');
      restoreInput.value = ''; return;
    }
    if (hasSessions) {
      try {
        adapter = await BARRA_IDB.open();
        if (legacy) text = JSON.stringify(await BARRA_SESSIONS.upgradeLegacyBackup(adapter, doc));
        schk = await VBT.checkSessions(text, adapter);
        if (!schk.ok && !schk.conflict) {
          setStatus('Respaldo inválido: ', 'bad', schk.error);
          restoreInput.value = ''; return;
        }
      } catch (e) {
        /* Fallo de open: no se escribió nada todavía, se aborta limpio. */
        setStatus('Error al abrir el store de sesiones: ', 'bad', (e && e.message || e));
        restoreInput.value = ''; return;
      }
    }
    /* Un único confirm para todos los conflictos (perfiles y sesiones). */
    const keys = []
      .concat(pchk && pchk.conflict ? pchk.keys : [])
      .concat(schk && schk.conflict ? schk.keys : []);
    if (keys.length && !confirm(translate('Ya existen registros con esas claves. ¿Reemplazar?'))) {
      restoreInput.value = ''; return; /* cancelar: nada escrito */
    }
    const force = keys.length > 0;
    /* Snapshot de los perfiles que se van a sobrescribir, para revertirlos si
       la transacción de sesiones falla (atomicidad cross-store). Los perfiles
       se escriben primero porque la tx de sesiones es lo único que puede fallar
       después de validar; el rollback es fiable (verificado + journal durable),
       así que no queda ventana de perfiles huérfanos. */
    let docEntries = {};
    try { docEntries = JSON.parse(text).entries || {}; } catch (e) { docEntries = {}; }
    const snapPrev = {};
    for (const k of Object.keys(docEntries)) snapPrev[k] = localStorage.getItem(k);
    /* Persistir la información de recuperación ANTES de la primera mutación:
       el journal se liga a un marcador de commit IDB durable y se retiene
       hasta verificar la recuperación. Antes el journal sólo se escribía tras
       observar el fallo, así que una muerte con la escritura de sesión
       pendiente dejaba el perfil ya cambiado (p. ej. 100 -> 120 kg) SIN
       journal que lo retomara en el arranque. */
    const journal = { prev: snapPrev, at: new Date().toISOString(), marker: newMarkerId() };
    /* Journal VERIFICADO antes de la primera mutación: si no quedó durable y
       legible, se aborta SIN tocar ningún perfil (sin journal no hay
       recuperación fiable si la pestaña muere a mitad). */
    if (!writeJournal(journal)) {
      setStatus('No se pudo persistir el journal de recuperación; restauración abortada', 'bad');
      restoreInput.value = ''; return;
    }
    let res = VBT.importBackup(text, { force });
    if (!res.ok) {
      /* importBackup revirtió internamente: nada mutó, se libera el journal. */
      clearJournal();
      setStatus('Respaldo inválido: ', 'bad', (res.error || ''));
      restoreInput.value = ''; return;
    }
    /* Sin sesiones (o sin store) la restauración es sólo de perfiles y ya
       quedó completa: no hay riesgo cross-store que justifique retener el
       journal. */
    if (!hasSessions || !adapter) clearJournal();
    /* Si hay sesiones, se restauran sobre el store con restoreSessions (VBT,
     no BARRA_SESSIONS). Un fallo de tx no deja perfiles a medias: se avisa. */
    let sres = null;
    if (hasSessions && adapter) {
      try {
        /* El marcador de commit viaja en LA MISMA tx que las entidades: si la
           tx commitea, el marcador quedó durable junto con los datos. */
        sres = await VBT.restoreSessions(text, adapter, { force, marker: { id: journal.marker, at: journal.at } });
      } catch (e) { sres = { ok: false, error: e && e.message || e }; }
      if (!sres.ok) {
        /* Rechazo ordinario: la tx de sesiones NO commiteó (y con ella el
           marcador), se deshacen los perfiles escritos. El journal ya era
           durable y verificado (escrito antes de mutar), así que aunque la
           pestaña muera durante este rollback el arranque lo retoma; se libera
           cuota antes de reescribir y se verifica cada escritura. */
        const failed = rollbackProfiles(journal.prev);
        if (failed.length) {
          /* Recuperación incompleta: se RETIENE el journal para que el
             próximo arranque reintente la reversión. */
          setStatus('Restauración abortada: fallaron las sesiones y la recuperación de perfiles quedó incompleta en ', 'bad', failed.join(', ') + ': ' + (sres.error || ''));
        } else {
          clearJournal();
          setStatus('Restauración abortada: fallaron las sesiones, perfiles intactos: ', 'bad', (sres.error || ''));
        }
        restoreInput.value = ''; return;
      }
      /* La tx commiteó: el marcador viajó en ESA misma tx, así que acá sólo
       se VERIFICA leyéndolo. Si la verificación falla, se RETIENE el journal:
       el próximo arranque lo encuentra con marcador y completa la recuperación
       sin reversar unos perfiles que ya están restaurados. */
      const verified = await verifyCommit(adapter, journal.marker);
      if (verified) {
        clearJournal();
        try { await adapter.remove(COMMIT_MARK_STORE, journal.marker); } catch (e) {}
      }
    }
    setStatus('Respaldo restaurado', 'ok');
    if (typeof loadProfile === 'function') loadProfile();
    if (adapter && typeof refreshSessionUI === 'function') {
      try { await refreshSessionUI(adapter); }
      catch { setStatus('Respaldo restaurado. Recargá para ver el historial actualizado.', 'bad'); }
    }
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
          if (hasUnsavedWork()) {
            if (!document.hidden) setStatus($('v')?.hasAttribute?.('src')
              ? 'Para actualizar, guardá lo que necesites y tocá Cambiar video.'
              : 'Terminá la operación en curso antes de actualizar.', 'bad');
            return;
          }
          // A different tab may already have activated the new worker.
          if (pendingReload) { pendingReload = false; location.reload(); return; }
          const waiting = reg.waiting;
          if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
        };
        if (updateBtn) updateBtn.addEventListener('click', release);
        $('reset')?.addEventListener('click', () => {
          if (!hasUnsavedWork() && updateBtn && !updateBtn.hidden) setStatus('Actualización disponible', '');
        });

        /* Al volver a estar inerte: aplicar una recarga pendiente o liberar. */
        document.addEventListener('visibilitychange', () => {
          if (document.hidden || hasUnsavedWork()) return;
          if (pendingReload) { pendingReload = false; location.reload(); return; }
          if (updateBtn && !updateBtn.hidden) release();
        });
      }).catch(() => setStatus('No se pudo activar el modo sin conexión', 'bad'));
    });
  } else {
    setStatus('Este navegador no soporta instalación', 'bad');
  }

  window.addEventListener('online', refreshStatus);
})();
