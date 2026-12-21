/* BARRA VBT — controlador del embed (issue #1).
   Une el protocolo puro con el analizador real: settings del host a controles
   reales (re-aplicados tras cargar video), lifecycle completo, storage de
   memoria, reset transaccional cancelable, preview de resultado inmutable con
   destino explícito e invalidación, y resize automático ligado al handshake. */
(function () {
  'use strict';
  const translate = globalThis.BARRA_I18N?.t ?? (value => value);

  const cfg = self.BARRA_EMBED_CONFIG || {};
  /* Origen opaco ('null'/'') nunca es un origen permitido real: se filtra. */
  const allowed = (Array.isArray(cfg.allowedOrigins) ? cfg.allowedOrigins : []).filter(o => o && o !== 'null');
  const frame = self.BARRA_EMBED.createFrame({ allowedOrigins: allowed, send: msg => send(msg) });
  const $ = id => document.getElementById(id);
  const liftSel = $('e-lift'), viewSel = $('e-view');
  const statusEl = $('embed-status'), resultEl = $('embed-result');
  const shareBtn = $('e-share'), cancelBtn = $('e-cancel'), videoBtn = $('e-video');

  let parentWindow = null, parentOrigin = null, handshake = false, firstHandshake = true;
  let resetPending = false, pendingShare = null, reqSeq = 0;
  const resetQ = []; /* resets encolados hasta que el cleanup actual termine */
  const nextReq = () => 'req-' + Date.now().toString(36) + '-' + (++reqSeq);

  const LIFT_TO_TAB = { squat: 'Sentadilla', bench_press: 'Banca', deadlift: 'Peso muerto' };

  /* Sin wildcard antes del handshake: sólo se envía a la ventana/origen ligados. */
  function send(msg) {
    if (!parentWindow) return;
    parentWindow.postMessage(msg, parentOrigin);
  }
  /* Envío a un destino explícito (para errores pre-handshake). */
  function sendTo(src, org, msg) { if (src && typeof src.postMessage === 'function') src.postMessage(msg, org); }
  /* Un error correlaciona el instanceId/requestId del pedido (sin ligarlos). */
  function correlate(reply, msg) {
    if (msg) {
      if (reply.instanceId == null && msg.instanceId != null) reply.instanceId = msg.instanceId;
      if (reply.requestId == null && msg.requestId != null) reply.requestId = msg.requestId;
    }
    return reply;
  }
  let status = '', detail = '';
  function setStatus(label, suffix = '') {
    status = label;
    detail = suffix;
    if (statusEl) statusEl.textContent = translate(label) + suffix;
  }
  function renderPreview(snap) {
    if (!resultEl) return;
    resultEl.hidden = false;
    resultEl.textContent = translate('Destino: ') + (parentOrigin || '?') + '\n\n' + JSON.stringify(snap, null, 2);
  }
  globalThis.BARRA_I18N?.onChange(() => {
    if (status) setStatus(status, detail);
    if (shareBtn) shareBtn.textContent = translate(pendingShare ? 'Confirmar envío' : 'Compartir resultado');
    if (pendingShare) renderPreview(pendingShare);
  });
  function hostMsg(type, extra) {
    return Object.assign({ type, version: self.BARRA_EMBED.PROTOCOL, instanceId: frame.getInstanceId(), requestId: nextReq() }, extra || {});
  }

  /* Settings del host -> controles reales del analizador, acotados a los
     rangos reales de cada input (para que un borde no quede en null). */
  function clampTo(el, v) {
    const lo = el.min !== '' && el.min != null ? Number(el.min) : -Infinity;
    const hi = el.max !== '' && el.max != null ? Number(el.max) : Infinity;
    return Math.min(hi, Math.max(lo, v));
  }
  function applySettings(s) {
    const rejected = [];
    if (!s) return { ok: true, rejected };
    if (s.lift && LIFT_TO_TAB[s.lift]) {
      const btn = Array.from($('tabs').children).find(b => (b.dataset?.lift || b.textContent.trim()) === LIFT_TO_TAB[s.lift]);
      if (btn) btn.click();
    }
    if (s.view) { if (s.view === 'rear_three_quarter') $('rear').click(); else $('side').click(); }
    const setNum = (id, v) => {
      const el = $(id);
      if (el && typeof v === 'number' && isFinite(v)) {
        const lo = el.min !== '' && el.min != null ? Number(el.min) : -Infinity;
        const hi = el.max !== '' && el.max != null ? Number(el.max) : Infinity;
        if (v < lo || v > hi) { rejected.push(id); return; } /* no representable por el control */
        el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
    setNum('kg', s.loadKg);
    setNum('goal', s.targetVelocityMs);
    setNum('limit', s.velocityLossLimitPct);
    if (s.plateDiameterCm !== undefined && $('diam')) {
      const el = $('diam');
      const lo = el.min !== '' && el.min != null ? Number(el.min) : -Infinity;
      const hi = el.max !== '' && el.max != null ? Number(el.max) : Infinity;
      if (s.plateDiameterCm < lo || s.plateDiameterCm > hi) rejected.push('diam');
      else { el.value = s.plateDiameterCm; el.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    return { ok: rejected.length === 0, rejected };
  }
  /* ¿Todos los valores numéricos son representables por los controles reales?
     Se evalúa ANTES de mutar protocolo o UI. */
  function unrepresentable(s) {
    const bad = [];
    const chk = (id, v) => {
      const el = $(id);
      if (el && typeof v === 'number' && isFinite(v)) {
        const lo = el.min !== '' && el.min != null ? Number(el.min) : -Infinity;
        const hi = el.max !== '' && el.max != null ? Number(el.max) : Infinity;
        if (v < lo || v > hi) { bad.push(id); return; }
        const step = el.step !== '' && el.step != null ? Number(el.step) : 0;
        if (step > 0) { const q = v / step; if (Math.abs(q - Math.round(q)) > 1e-9) bad.push(id); }
      }
    };
    chk('kg', s.loadKg); chk('goal', s.targetVelocityMs); chk('limit', s.velocityLossLimitPct);
    if (s.plateDiameterCm !== undefined) chk('diam', s.plateDiameterCm);
    return bad;
  }
  function syncSelectors() {
    const st = frame.getSettings() || {};
    if (liftSel) liftSel.value = st.lift || 'squat';
    if (viewSel) viewSel.value = st.view || 'side';
  }
  /* El analizador re-aplica la config autoritativa del embed tras cargar video. */
  window.BARRA_EMBED_REAPPLY = () => { if (handshake) { applySettings(frame.getSettings()); syncSelectors(); } };

  /* Invalida el preview pendiente: cualquier trabajo nuevo/revisión/reset. */
  function invalidateShare() {
    pendingShare = null;
    if (shareBtn) { shareBtn.textContent = translate('Compartir resultado'); shareBtn.disabled = true; }
    if (cancelBtn) cancelBtn.hidden = true;
    if (resultEl) resultEl.hidden = true;
  }
  window.BARRA_ONWORK = () => invalidateShare();

  /* Lifecycle del analizador -> protocolo. */
  window.BARRA_ONPHASE = p => {
    if (resetPending) return;
    if (p === 'analyzing' || p === 'calibrating') frame.setState(p);
    else if (p === 'phase-done') { if (!(window.BARRA_HAS_REPS && window.BARRA_HAS_REPS())) frame.setState('idle'); }
    else if (p === 'idle') frame.setState('idle');
  };
  window.BARRA_ONRESULT = () => {
    if (resetPending) return; /* un reset en curso no se re-habilita */
    invalidateShare();
    frame.setState('review');
    if (shareBtn) shareBtn.disabled = false;
    setStatus('revisión: confirmado el análisis');
  };

  /* Mensaje del host: ventana real + origen exacto + instancia negociada. */
  window.addEventListener('message', ev => {
    if (!handshake) {
      /* padre real + origen permitido, no opaco (''/'null'); resto se descarta */
      if (ev.source !== window.parent) return;
      if (!ev.origin || ev.origin === 'null' || allowed.indexOf(ev.origin) === -1) return;
    } else {
      if (ev.source !== parentWindow || ev.origin !== parentOrigin) return;
    }
    const msg = ev.data;
    /* Init o configure con valores no representables: se rechazan ANTES de
       mutar protocolo ni UI (no se liga instancia ni tocan los controles). */
    if (msg && (msg.type === 'configure' || msg.type === 'init') && msg.settings) {
      const bad = unrepresentable(msg.settings);
      if (bad.length) {
        sendTo(ev.source, ev.origin, { type: 'error', version: self.BARRA_EMBED.PROTOCOL, instanceId: msg.instanceId, requestId: msg.requestId, code: 'SETTINGS_NOT_APPLIED', recoverable: true, fields: bad });
        return;
      }
    }
    /* Reset en curso: los demás mensajes se rechazan; un reset se encola y se
       procesa sólo cuando el cleanup actual termine (serialización). */
    if (resetPending) {
      if (msg && msg.type === 'reset') {
        const rep = frame.onHostMessage(msg, ev.origin);
        /* sólo se encola un reset válido; un error (p. ej. WRONG_INSTANCE) se
           entrega ya, sin ejecutar cleanup. */
        if (rep && rep.type === 'reset') resetQ.push(rep);
        else if (rep) send(correlate(rep, msg));
        return;
      }
      send({ type: 'error', version: self.BARRA_EMBED.PROTOCOL, instanceId: frame.getInstanceId(), requestId: (msg && msg.requestId) || null, code: 'RESET_IN_PROGRESS', recoverable: true });
      return;
    }
    const reply = frame.onHostMessage(msg, ev.origin);
    if (!reply) return;
    /* Todo error (pre y post handshake) correlaciona instanceId/requestId del
       pedido, sin ligarlos (issue #1: ambos ids en cada mensaje). */
    if (reply.type === 'error') correlate(reply, msg);
    /* Errores pre-handshake: se devuelven al event.source real con su origen
       exacto (parentWindow aún no está ligado); no se liga en el fallo. */
    if (reply.type === 'error' && !handshake) { sendTo(ev.source, ev.origin, correlate(reply, msg)); return; }
    if (reply.type === 'ready') {
      const wasFirst = firstHandshake;
      parentWindow = ev.source; parentOrigin = ev.origin; handshake = true; firstHandshake = false;
      if (wasFirst) applySettings(frame.getSettings()); /* sólo en el primer handshake */
      syncSelectors();
      setStatus('listo: handshake ', ev.origin);
      reportResize();
    }
    if (reply.type === 'configured' && reply.settings) {
      const r = applySettings(reply.settings);
      if (!r.ok) {
        /* algún valor no es representable por los controles: no se ackea como
           aplicado, se reporta el rechazo correlacionado. */
        send({ type: 'error', version: self.BARRA_EMBED.PROTOCOL, instanceId: reply.instanceId, requestId: reply.requestId, code: 'SETTINGS_NOT_APPLIED', recoverable: true, fields: r.rejected });
        return;
      }
      syncSelectors();
      setStatus('config aplicado');
      send(reply);
      return;
    }
    if (reply.type === 'reset') { handleReset(reply); return; } /* ack diferido */
    send(reply);
  });

  /* Reset transaccional: confirma la pérdida, cancela el trabajo real y recién
     entonces commitea idle/limpieza y ackea. En denial conserva el estado. */
  function handleReset(reply) {
    resetPending = true;
    const hasWork = !$('work').hidden || !$('out').hidden;
    const proceed = !hasWork || window.confirm(translate('El análisis en curso se descarta. ¿Continuar?'));
    if (!proceed) {
      resetPending = false; /* estado intacto: sigue compartible */
      send({ type: 'error', version: self.BARRA_EMBED.PROTOCOL, instanceId: reply.instanceId, requestId: reply.requestId, code: 'RESET_CANCELED', recoverable: true });
      drainReset();
      return;
    }
    let done;
    try { done = window.BARRA_RESET ? window.BARRA_RESET() : Promise.resolve(); }
    catch (e) {
      resetPending = false; /* libera el lock ante un throw síncrono */
      send({ type: 'error', version: self.BARRA_EMBED.PROTOCOL, instanceId: reply.instanceId, requestId: reply.requestId, code: 'RESET_FAILED', recoverable: true });
      drainReset();
      return;
    }
    Promise.resolve(done).then(() => {
      frame.commitReset();
      resetPending = false;
      invalidateShare();
      setStatus('reset ok');
      send(reply); /* ack sólo tras cancelar y limpiar */
      reportResize();
      drainReset();
    }).catch(() => {
      resetPending = false;
      send({ type: 'error', version: self.BARRA_EMBED.PROTOCOL, instanceId: reply.instanceId, requestId: reply.requestId, code: 'RESET_FAILED', recoverable: true });
      drainReset();
    });
  }
  /* Procesa el siguiente reset encolado, si hay. */
  function drainReset() { if (resetQ.length) handleReset(resetQ.shift()); }

  /* Compartir: preview con destino + aprobación explícita en dos pasos. */
  if (shareBtn) shareBtn.addEventListener('click', () => {
    if (resetPending) { setStatus('reset en curso'); return; } /* no confirmar durante el cleanup */
    if (!pendingShare) {
      const snap = window.BARRA_SNAPSHOT ? window.BARRA_SNAPSHOT() : null;
      if (!snap) { setStatus('error: sin resultado'); return; }
      pendingShare = snap;
      renderPreview(snap);
      shareBtn.textContent = translate('Confirmar envío');
      if (cancelBtn) cancelBtn.hidden = false;
      setStatus('revisá el preview y confirmá');
      return;
    }
    const res = frame.emitResult(pendingShare, nextReq());
    pendingShare = null;
    shareBtn.textContent = translate('Compartir resultado');
    if (cancelBtn) cancelBtn.hidden = true;
    if (res.type === 'result') {
      if (resultEl) { resultEl.hidden = false; resultEl.textContent = JSON.stringify(res, null, 2); }
      send(res);
      setStatus('resultado compartido');
    } else {
      setStatus('error: ' + res.code);
    }
  });
  /* Cancelar el preview no invalida el trabajo: limpia el consentimiento y
     re-habilita Compartir si sigue habiendo una revisión válida visible. */
  if (cancelBtn) cancelBtn.addEventListener('click', () => {
    pendingShare = null;
    if (resultEl) resultEl.hidden = true;
    if (shareBtn) { shareBtn.textContent = translate('Compartir resultado'); shareBtn.disabled = !(window.BARRA_HAS_REPS && window.BARRA_HAS_REPS()); }
    if (cancelBtn) cancelBtn.hidden = true;
    setStatus('preview cancelado');
  });

  /* Botón del embed para cargar video: dispara el file input real. */
  if (videoBtn) videoBtn.addEventListener('click', () => { const f = $('file'); if (f) f.click(); });

  /* Acciones persistentes deshabilitadas en embed (storage de memoria). */
  if ($('saveSet')) $('saveSet').disabled = true;
  if ($('add')) $('add').disabled = true;

  if (liftSel) liftSel.addEventListener('change', () => { frame.sendHost(hostMsg('configure', { settings: { lift: liftSel.value } })); });
  if (viewSel) viewSel.addEventListener('change', () => { frame.sendHost(hostMsg('configure', { settings: { view: viewSel.value } })); });

  /* Resize automático del contenido, ligado al handshake (sin wildcard). */
  function reportResize() {
    if (!handshake || !parentWindow) return;
    const h = Math.max(1, document.body ? document.body.scrollHeight : 0);
    const w = Math.max(1, document.documentElement ? document.documentElement.clientWidth : 0);
    send(hostMsg('resize', { width: w, height: h }));
  }
  if (typeof ResizeObserver === 'function' && document.body) {
    let last = 0;
    new ResizeObserver(() => {
      const h = document.body.scrollHeight;
      if (h !== last) { last = h; if (handshake) reportResize(); }
    }).observe(document.body);
  }

  frame.sendHost(hostMsg('init', { allowedOrigins: allowed, settings: frame.getSettings() }));
  self.BARRA_EMBED_CONTROLLER = { frame, send, applySettings, invalidateShare };
})();