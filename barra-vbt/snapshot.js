/* BARRA VBT — snapshot inmutable de la serie revisada (issue #1).
   Módulo puro: mismas fórmulas que el CSV (metrics + configValues) pero con
   valores SIN redondear, para que el embed entregue las medidas reales.
   app.js lo invoca como window.BARRA_SNAPSHOT; los tests lo cargan en Node. */
(function (root) {
  'use strict';

  /* reps: repeticiones retenidas (ordenadas). all: detectadas antes de excluir.
     cfg: {goal, limit, kg, rm, rpe, mvt}. meta: {lift, view, rearView, diamCm,
     example, warning}. Devuelve un objeto nuevo (inmutable para el host). */
  function buildSnapshot(reps, cfg, meta) {
    const rs = Array.isArray(reps) ? reps : [];
    const native = globalThis.BARRA_STATS?.metrics(rs,cfg);
    let best = 0, peak = 0, mean = 0;
    const loss = [];
    let hit = 0, first = null;
    if (!native) rs.forEach((r, i) => {
      best = Math.max(best, r.mean);
      peak = Math.max(peak, r.peak);
      mean += r.mean;
      const vl = (1 - r.mean / best) * 100;
      loss.push(vl);
      if (cfg.goal && r.mean >= cfg.goal) hit++;
      if (cfg.limit && first === null && vl + 1e-8 >= cfg.limit) first = i + 1;
    });
    if (native) {
      ({best,peak,hit,first} = native);
      loss.push(...native.loss);
    }
    const n = rs.length;
    const meanMs = native?.mean ?? (mean / (n || 1));
    const volume = native?.computed.volume ?? (cfg.kg || 0) * n;
    const intensity = cfg.rm ? (native?.computed.intensity ?? 100 * cfg.kg / cfg.rm) : null;
    return {
      lift: meta.lift,
      view: meta.view,
      loadKg: cfg.kg !== undefined ? cfg.kg : null,
      plateDiameterCm: meta.diamCm !== undefined ? meta.diamCm : null,
      targetVelocityMs: cfg.goal !== undefined ? cfg.goal : null,
      velocityLossLimitPct: cfg.limit !== undefined ? cfg.limit : null,
      rm1Kg: cfg.rm !== undefined ? cfg.rm : null,
      rpe: cfg.rpe !== undefined ? cfg.rpe : null,
      reps: rs.map((r, i) => ({
        index: i + 1,
        meanMs: r.mean,
        peakMs: r.peak,
        travelCm: r.dist * 100,
        durationS: r.duration,
        startS: r.t,
        lossPct: loss[i],
        deltaTargetMs: cfg.goal ? (native?.computed.delta[i] ?? r.mean - cfg.goal) : null,
        powerW: cfg.kg ? (native?.computed.power[i] ?? Math.round(cfg.kg * 9.81 * r.mean)) : null
      })),
      summary: {
        n,
        bestMs: best,
        meanMs,
        peakMs: peak,
        finalLossPct: n > 1 ? loss[n - 1] : null,
        volumeKg: volume,
        intensityPct: intensity,
        hitGoal: hit,
        firstLimitRep: first
      },
      status: meta.example ? 'simulated' : meta.warning ? 'partial' : 'complete'
    };
  }

  root.BARRA_SNAPSHOT_MODULE = { buildSnapshot };
})(typeof self !== 'undefined' ? self : this);
