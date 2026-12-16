/* BARRA VBT — controlador del embed. Une el protocolo (embed-protocol.js) con
   postMessage y valida origen y ventana en cada mensaje, en ambas direcciones.
   La allowlist de orígenes padre se define en el despliegue vía
   window.BARRA_EMBED_CONFIG = { allowedOrigins: [...] } y, en el servidor, con
   el header CSP frame-ancestors. Nunca se confía de un query param. */
(function () {
  'use strict';

  const cfg = self.BARRA_EMBED_CONFIG || {};
  const allowed = Array.isArray(cfg.allowedOrigins) ? cfg.allowedOrigins : [];
  const frame = self.BARRA_EMBED.createFrame({ allowedOrigins: allowed });

  const $ = id => document.getElementById(id);
  const statusEl = $('embed-status');
  const shareBtn = $('e-share');
  const resultEl = $('embed-result');
  const liftSel = $('e-lift');
  const viewSel = $('e-view');

  let parentWindow = null;      /* ventana del host, fijada en el init */
  let parentOrigin = null;

  const setStatus = t => { if (statusEl) statusEl.textContent = t; };

  function send(msg) {
    const target = parentWindow || self.parent;
    if (!target) return;
    /* origen exacto del host; '*' sólo antes de conocerlo, y sólo para ready. */
    target.postMessage(msg, parentOrigin || '*');
  }

  function syncViews() {
    if (!viewSel || !liftSel) return;
    const lift = liftSel.value;
    for (const opt of viewSel.options) {
      opt.disabled = !frame.isValidView(lift, opt.value);
    }
    if (viewSel.selectedOptions[0] && viewSel.selectedOptions[0].disabled) viewSel.value = 'side';
  }

  window.addEventListener('message', ev => {
    /* Ventana: tras el init sólo aceptamos mensajes de la misma ventana host. */
    if (parentWindow && ev.source !== parentWindow) return;
    const reply = frame.onHostMessage(ev.data, ev.origin);
    if (!reply) return;
    if (reply.type === 'ready') {
      parentWindow = ev.source;
      parentOrigin = ev.origin;
      setStatus('listo · protocolo v' + reply.version);
      if (liftSel) liftSel.value = (frame.getSettings() || {}).lift || 'squat';
      syncViews();
    }
    if (reply.type === 'configured' && reply.settings && liftSel) {
      liftSel.value = reply.settings.lift || liftSel.value;
      syncViews();
    }
    send(reply);
    if (reply.type === 'reset') { frame.setState('idle'); resultEl.hidden = true; shareBtn.disabled = true; setStatus('reset ok'); }
  });

  if (liftSel) liftSel.addEventListener('change', syncViews);

  /* Cargar video reutiliza el input del analizador standalone. */
  const videoBtn = $('e-video');
  if (videoBtn) videoBtn.addEventListener('click', () => { const f = $('file'); if (f) f.click(); });

  /* Lifecycle: cuando el analizador produce un resultado, pasar a revisión y
     habilitar compartir (el host puede mandar configure/reset en cualquier fase). */
  window.BARRA_ONRESULT = () => {
    frame.setState('review');
    if (shareBtn) shareBtn.disabled = false;
    setStatus('resultado listo · revisá y compartí');
  };

  /* Compartir: un result por acción explícita, sólo en revisión. */
  if (shareBtn) shareBtn.addEventListener('click', () => {
    const settings = frame.getSettings() || {};
    const payload = { lift: settings.lift || null, view: settings.view || null, status: 'review' };
    const res = frame.emitResult(payload, 'share-' + Date.now());
    if (res.type === 'result') {
      resultEl.hidden = false;
      resultEl.textContent = JSON.stringify(res, null, 2);
      send(res);
      setStatus('resultado compartido');
    } else {
      setStatus('error: ' + res.code);
    }
  });

  /* Reportar altura al host (resize). */
  function reportHeight() {
    send({ type: 'resize', version: self.BARRA_EMBED.PROTOCOL, instanceId: frame.inst.instanceId, height: document.documentElement.scrollHeight });
  }
  if ('ResizeObserver' in self) new ResizeObserver(reportHeight).observe(document.body);
  window.addEventListener('load', reportHeight);

  syncViews();
})();