/* BARRA VBT — controlador del embed (issue #1).
   Une el protocolo puro con el analizador real: settings del host a controles
   reales, lifecycle completo, storage de memoria, reset cancelable y resultado
   revisado inmutable con destino explícito. */
(function () {
  'use strict';
  const cfg = self.BARRA_EMBED_CONFIG || {};
  const allowed = Array.isArray(cfg.allowedOrigins) ? cfg.allowedOrigins : [];
  const frame = self.BARRA_EMBED.createFrame({ allowedOrigins: allowed, send: msg => send(msg) });
  const $ = id => document.getElementById(id);
  const liftSel = $('e-lift'), viewSel = $('e-view');
  const statusEl = $('e-status'), resultEl = $('e-result');
  const shareBtn = $('e-share'), resetBtn = $('e-reset');
  const resizeBtn = $('e-resize');

  let parentWindow = null, parentOrigin = null, handshake = false;
  let resetPending = false, pendingShare = null;

  const LIFT_TO_TAB = { squat: 'Sentadilla', bench_press: 'Banca', deadlift: 'Peso muerto' };

  /* Sin wildcard antes del handshake: sólo se envía a la ventana/origen ligados. */
  function send(msg) {
    if (!parentWindow) return;
    parentWindow.postMessage(msg, parentOrigin);
  }
  function setStatus(t) { if (statusEl) statusEl.textContent = t; }

  /* Settings del host -> controles reales del analizador. */
  function applySettings(s) {
    if (!s) return;
    if (s.lift && LIFT_TO_TAB[s.lift]) {
      const btn = Array.from($('tabs').children).find(b => b.textContent.trim() === LIFT_TO_TAB[s.lift]);
      if (btn) btn.click();
    }
    if (s.view) { if (s.view === 'rear_three_quarter') $('rear').click(); else $('side').click(); }
    const setNum = (id, v) => { const el = $(id); if (el && typeof v === 'number' && isFinite(v)) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    setNum('kg', s.loadKg);
    setNum('goal', s.targetVelocityMs);
    setNum('limit', s.velocityLossLimitPct);
    if (s.plateDiameterCm !== undefined && $('diam')) { $('diam').value = s.plateDiameterCm; $('diam').dispatchEvent(new Event('change', { bubbles: true })); }
  }
  function syncSelectors() {
    const st = frame.getSettings() || {};
    if (liftSel) liftSel.value = st.lift || 'squat';
    if (viewSel) viewSel.value = st.view || 'side';
  }

  /* Lifecycle del analizador -> protocolo. */
  window.BARRA_ONPHASE = p => {
    if (p === 'analyzing' || p === 'calibrating') { if (!resetPending) frame.setState(p); }
    else if (p === 'phase-done') { if (!resetPending && !(window.BARRA_HAS_REPS && window.BARRA_HAS_REPS())) frame.setState('idle'); }
    else if (p === 'idle') { if (!resetPending) frame.setState('idle'); }
  };
  window.BARRA_ONRESULT = () => {
    if (resetPending) return; /* un reset en curso no se re-habilita */
    frame.setState('review');
    if (shareBtn) shareBtn.disabled = false;
    resultEl.hidden = false;
    setStatus('revisión: confirmado el análisis');
  };

  /* Mensaje del host: ventana real + origen exacto + instancia negociada. */
  window.addEventListener('message', ev => {
    if (!handshake) {
      if (ev.source !== window.parent) return; /* init sólo desde el padre real */
    } else {
      if (ev.source !== parentWindow || ev.origin !== parentOrigin) return;
    }
    const msg = ev.data;
    const reply = frame.onHostMessage(msg, ev.origin);
    if (!reply) return;
    if (reply.type === 'ready') {
      parentWindow = ev.source; parentOrigin = ev.origin; handshake = true;
      applySettings(frame.getSettings());
      syncSelectors();
      setStatus('listo: handshake ' + ev.origin);
    }
    if (reply.type === 'configured' && reply.settings) {
      applySettings(reply.settings);
      syncSelectors();
      setStatus('config aplicado');
    }
    if (reply.type === 'reset') { handleReset(reply); return; } /* ack diferido */
    send(reply);
  });

  /* Reset: confirma pérdida, cancela el trabajo real y recién entonces ack. */
  function handleReset(reply) {
    resetPending = true;
    const hasWork = !$('work').hidden || !$('out').hidden;
    const proceed = !hasWork || window.confirm('El análisis en curso se descarta. ¿Continuar?');
    if (!proceed) {
      resetPending = false;
      send({ type: 'error', version: self.BARRA_EMBED.PROTOCOL, instanceId: reply.instanceId, requestId: reply.requestId, code: 'RESET_CANCELED', recoverable: true });
      return;
    }
    const done = window.BARRA_RESET ? window.BARRA_RESET() : Promise.resolve();
    Promise.resolve(done).then(() => {
      resetPending = false;
      frame.setState('idle');
      resultEl.hidden = true;
      if (shareBtn) shareBtn.disabled = true;
      setStatus('reset ok');
      send(reply); /* ack sólo tras cancelar y limpiar */
    });
  }

  /* Compartir: preview con destino + aprobación explícita en dos pasos. */
  if (shareBtn) shareBtn.addEventListener('click', () => {
    if (!pendingShare) {
      const snap = window.BARRA_SNAPSHOT ? window.BARRA_SNAPSHOT() : null;
      if (!snap) { setStatus('error: sin resultado'); return; }
      pendingShare = snap;
      resultEl.hidden = false;
      resultEl.textContent = 'Destino: ' + (parentOrigin || '?') + '\n\n' + JSON.stringify(snap, null, 2);
      shareBtn.textContent = 'Confirmar envío';
      setStatus('revisá el preview y confirmá');
      return;
    }
    const res = frame.emitResult(pendingShare, 'share-' + Date.now());
    pendingShare = null;
    shareBtn.textContent = 'Compartir resultado';
    if (res.type === 'result') {
      resultEl.hidden = false;
      resultEl.textContent = JSON.stringify(res, null, 2);
      send(res);
      setStatus('resultado compartido');
    } else {
      setStatus('error: ' + res.code);
    }
  });

  if (resetBtn) resetBtn.addEventListener('click', () => {
    frame.sendHost({ type: 'reset', version: self.BARRA_EMBED.PROTOCOL, instanceId: frame.getInstanceId() });
  });

  /* Acciones persistentes deshabilitadas en embed (storage de memoria). */
  if ($('saveSet')) $('saveSet').disabled = true;
  if ($('add')) $('add').disabled = true;

  if (liftSel) liftSel.addEventListener('change', () => frame.sendHost({ type: 'configure', version: self.BARRA_EMBED.PROTOCOL, instanceId: frame.getInstanceId(), settings: { lift: liftSel.value } }));
  if (viewSel) viewSel.addEventListener('change', () => frame.sendHost({ type: 'configure', version: self.BARRA_EMBED.PROTOCOL, instanceId: frame.getInstanceId(), settings: { view: viewSel.value } }));

  if (resizeBtn) resizeBtn.addEventListener('click', () => {
    const w = (cfg.defaultWidth || 480), h = (cfg.defaultHeight || 360);
    frame.sendHost({ type: 'resize', version: self.BARRA_EMBED.PROTOCOL, instanceId: frame.getInstanceId(), width: w, height: h });
    setStatus('resize ' + w + 'x' + h);
  });

  frame.sendHost({ type: 'init', version: self.BARRA_EMBED.PROTOCOL, allowedOrigins: allowed, settings: frame.getSettings() });
  self.BARRA_EMBED_CONTROLLER = { frame, send, applySettings };
})();