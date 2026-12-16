/* BARRA VBT — protocolo del embed (issue #1). Módulo puro, sin DOM ni red,
   para poder testearlo en Node. Implementa el contrato host↔frame v1:
   init/ready, configure/configured, reset, result, resize, error.

   Reglas duras del issue:
   - versión mayor 1; versión incompatible => error, sin mutar el estado.
   - nunca derivar confianza de un query param; validar origen y ventana.
   - settings y resultados sólo en memoria; nada de localStorage ni videos remotos.
   - un result por acción explícita de compartir, con id único para dedup. */
(function (g) {
  'use strict';

  const PROTOCOL = 1;
  const LIFTS = ['squat', 'bench_press', 'deadlift'];
  const VIEWS_FOR = {
    side: LIFTS,
    rear_three_quarter: ['squat']
  };

  const err = (code, recoverable, requestId) => ({
    type: 'error', version: PROTOCOL, requestId: requestId || null,
    code, recoverable: !!recoverable
  });

  function validLift(l) { return LIFTS.indexOf(l) !== -1; }
  function validView(lift, view) {
    if (typeof view !== 'string' || !Object.prototype.hasOwnProperty.call(VIEWS_FOR, view)) return false;
    const arr = VIEWS_FOR[view];
    return Array.isArray(arr) && arr.indexOf(lift) !== -1;
  }

  /* Validación atómica de settings: o entra todo o no entra nada.
     Se valida el PAR efectivo completo (lift y vista finales, nuevos o
     retenidos de `base`): un configure parcial no puede dejar una combinación
     inválida (p. ej. bench + rear_three_quarter). */
  function validateSettings(s, base) {
    if (!s || typeof s !== 'object') return { ok: false, code: 'INVALID_SETTINGS' };
    const out = {};
    if (s.lift !== undefined) {
      if (!validLift(s.lift)) return { ok: false, code: 'INVALID_LIFT' };
      out.lift = s.lift;
    }
    if (s.view !== undefined) {
      if (typeof s.view !== 'string' || !Object.prototype.hasOwnProperty.call(VIEWS_FOR, s.view)) return { ok: false, code: 'INVALID_VIEW' };
      out.view = s.view;
    }
    const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi);
    /* Esquema único: mismos límites que los inputs del standalone (issue #1). */
    if (s.loadKg !== undefined) { if (!num(s.loadKg, 1, 1500)) return { ok: false, code: 'INVALID_LOAD' }; out.loadKg = s.loadKg; }
    if (s.plateDiameterCm !== undefined) { if (!num(s.plateDiameterCm, 5, 100)) return { ok: false, code: 'INVALID_DIAMETER' }; out.plateDiameterCm = s.plateDiameterCm; }
    if (s.targetVelocityMs !== undefined) { if (!num(s.targetVelocityMs, 0.01, 3)) return { ok: false, code: 'INVALID_TARGET' }; out.targetVelocityMs = s.targetVelocityMs; }
    if (s.velocityLossLimitPct !== undefined) { if (!num(s.velocityLossLimitPct, 1, 100)) return { ok: false, code: 'INVALID_LIMIT' }; out.velocityLossLimitPct = s.velocityLossLimitPct; }
    /* Par efectivo: lift y vista finales (lo nuevo o lo retenido de base). */
    const lift = out.lift !== undefined ? out.lift : ((base && base.lift) || 'squat');
    const view = out.view !== undefined ? out.view : ((base && base.view) || 'side');
    if (!validView(lift, view)) return { ok: false, code: 'INVALID_VIEW' };
    return { ok: true, settings: out };
  }

  /* Estado de un frame embebido. Todo en memoria. */
  function createFrame(opts) {
    opts = opts || {};
    const inst = {
      version: PROTOCOL,
      instanceId: null,
      state: 'idle',                 /* idle | calibrating | analyzing | review */
      settings: null,
      results: [],
      lastResultId: 0
    };
    const allowedOrigins = opts.allowedOrigins || [];
    let handshakeDone = false;
    let initialNegotiation = null; /* payload canónico del primer init */

    const busy = () => inst.state !== 'idle';

    function readyReply(requestId) {
      return {
        type: 'ready', version: PROTOCOL, instanceId: inst.instanceId, requestId: requestId || null,
        lifts: LIFTS.slice(), views: Object.keys(VIEWS_FOR)
      };
    }

    /* Identificadores obligatorios en todo mensaje del host (issue #1). */
    function needIds(msg) {
      if (typeof msg.instanceId !== 'string' || !msg.instanceId) return err('MISSING_INSTANCE_ID', false, msg.requestId);
      if (msg.requestId === undefined || msg.requestId === null || msg.requestId === '') return err('MISSING_REQUEST_ID', true, msg.requestId);
      return null;
    }

    /* Mensaje del host. Devuelve la respuesta a mandar al host (o null). */
    function onHostMessage(msg, origin) {
      if (!msg || typeof msg !== 'object') return err('MALFORMED', true, msg && msg.requestId);
      if (msg.version !== PROTOCOL) return err('INCOMPATIBLE_VERSION', false, msg.requestId);
      /* Origen: debe estar en la allowlist. Origen opaco (null/'') se rechaza
         explícitamente, incluso si la configuración lo incluyera por error. */
      if (!origin || origin === 'null' || allowedOrigins.indexOf(origin) === -1) return err('ORIGIN_NOT_ALLOWED', false, msg.requestId);
      const idErr = needIds(msg);
      if (idErr) return idErr;

      switch (msg.type) {
        case 'init': {
          /* Reintento tras el handshake: se compara contra la negociación
             canónica ANTES de validar (los settings son mutables), para que un
             init idéntico sea idempotente y no re-valide contra el estado vivo. */
          if (handshakeDone) {
            if (msg.instanceId !== inst.instanceId) return err('WRONG_INSTANCE', false, msg.requestId);
            const same = JSON.stringify(msg.settings === undefined ? null : msg.settings) === JSON.stringify(initialNegotiation);
            if (same) return readyReply(msg.requestId);
            return err('INIT_NOT_IDENTICAL', true, msg.requestId);
          }
          /* Primer init: validar TODO el payload antes de ligar nada (sin mutar). */
          let validated = null;
          if (msg.settings !== undefined) {
            const v = validateSettings(msg.settings, inst.settings);
            if (!v.ok) return err(v.code, true, msg.requestId);
            validated = v.settings;
          }
          inst.instanceId = msg.instanceId;
          if (validated) inst.settings = Object.assign({}, inst.settings, validated);
          handshakeDone = true;
          initialNegotiation = msg.settings === undefined ? null : msg.settings;
          return readyReply(msg.requestId);
        }
        case 'configure': {
          if (!handshakeDone) return err('NOT_INITIALIZED', true, msg.requestId);
          if (msg.instanceId !== inst.instanceId) return err('WRONG_INSTANCE', false, msg.requestId);
          if (busy()) return err('BUSY', true, msg.requestId);
          const v = validateSettings(msg.settings, inst.settings);
          if (!v.ok) return err(v.code, true, msg.requestId);
          inst.settings = Object.assign({}, inst.settings, v.settings);
          return { type: 'configured', version: PROTOCOL, instanceId: inst.instanceId, requestId: msg.requestId, settings: inst.settings };
        }
        case 'reset': {
          if (!handshakeDone) return err('NOT_INITIALIZED', true, msg.requestId);
          if (msg.instanceId !== inst.instanceId) return err('WRONG_INSTANCE', false, msg.requestId);
          /* No muta acá: el controlador confirma la pérdida, cancela el trabajo
             real y recién entonces llama a commitReset() para ack. */
          return { type: 'reset', version: PROTOCOL, instanceId: inst.instanceId, requestId: msg.requestId, ok: true, pending: true };
        }
        default:
          return err('UNKNOWN_TYPE', true, msg.requestId);
      }
    }

    /* Commit del reset tras la confirmación y la limpieza reales. */
    function commitReset() {
      inst.state = 'idle';
      inst.results = [];
    }

    /* La app marca su fase para que configure se rechace con BUSY. */
    function setState(s) { inst.state = s; }
    function getSettings() { return inst.settings; }
    function getInstanceId() { return inst.instanceId; }
    /* El controlador inyecta el transporte real (postMessage a la ventana liga). */
    function sendHost(msg) { if (opts && typeof opts.send === 'function') opts.send(msg); }

    /* Un result por acción explícita de compartir; id único para dedup. */
    function emitResult(payload, requestId) {
      if (inst.state !== 'review') return err('NOT_IN_REVIEW', true, requestId);
      inst.lastResultId += 1;
      const result = Object.assign({}, payload, {
        type: 'result', version: PROTOCOL, instanceId: inst.instanceId,
        requestId: requestId || null, resultId: 'res-' + inst.instanceId + '-' + inst.lastResultId
      });
      inst.results.push(result);
      return result;
    }

    return {
      inst, onHostMessage, setState, getSettings, emitResult, readyReply, commitReset,
      getInstanceId, sendHost,
      isBusy: busy, isValidLift: validLift, isValidView: validView
    };
  }

  g.BARRA_EMBED = { PROTOCOL, LIFTS, VIEWS_FOR, createFrame, validateSettings };
})(typeof self !== 'undefined' ? self : this);