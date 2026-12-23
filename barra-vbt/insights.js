// Standalone only. The embedded analyzer has no session store or export UI.
(() => {
  'use strict'
  const ghost = $('ghost')
  const sticking = $('sticking')
  const coach = $('coach')
  const advanced = $('advanced')
  const key = 'barra.advanced'
  try { advanced.checked = localStorage.getItem(key) === '1' } catch {}
  let historyRequest = 0
  let database
  let reference = null

  function clear() {
    historyRequest++
    reference = null
    BARRA_GHOST.clear()
    BARRA_STICKING.clear()
    BARRA_COACH.clear()
    for (const root of [ghost, sticking, coach]) {
      root.hidden = true
      root.replaceChildren()
    }
  }

  function redraw() {
    if (!busy && v.readyState >= 2 && !$('out').hidden) draw()
  }

  function focus(rep, time) {
    if (busy || !reps.includes(rep)) return
    selected = rep
    showReview()
    move(time)
    $('scene').scrollIntoView({block: 'start'})
  }

  // Older backups contain summaries without samples. Never infer a path from a mean.
  function usable(rep) {
    const path = rep.pathCm
    return rep.included !== false && Number.isFinite(rep.meanMs) && rep.meanMs > 0 &&
      Number.isFinite(rep.durationS) && rep.durationS > 0 && rep.durationS <= 90 &&
      Array.isArray(path) && path.length === Math.round(rep.durationS * 30) + 1 &&
      path.length > 1 && path.every(pair => Array.isArray(pair) && pair.length === 2 &&
        pair.every(Number.isFinite)) && path[0][0] === 0 && path[0][1] === 0
  }

  async function localBest({lift, view, kg, variation, currentId}) {
    database ??= await BARRA_IDB.open()
    return database.runTx(['sets', 'reps'], async api => {
      const sets = await api.all('sets')
      const comparable = sets.filter(set => set.id !== currentId &&
        set.analysisStatus === 'complete' && set.lift === lift && set.view === view &&
        set.loadKg === kg && (set.variation || null) === variation)
      let best = null
      for (const set of comparable) {
        const candidates = await api.where('reps', 'setId', set.id)
        for (const rep of candidates) {
          if (rep.meanMs > (best?.mean ?? 0) && usable(rep)) {
            best = {mean: rep.meanMs, duration: rep.durationS, path: rep.pathCm}
          }
        }
      }
      return best
    }, 'readonly')
  }

  function context() {
    const [x, , radius] = center()
    return {
      reps, points, scale, lift, view: viewName(), demo: example, partial: !!warning,
      plate: {rx: rearView ? Math.abs(marks[2][0] - x) : radius, ry: radius},
      linked: usingHevy(), kg: usingHevy() ? null : num('kg'),
      en: BARRA_I18N.language === 'en', play: playRep, focus, redraw
    }
  }

  async function refreshGhost(reload = true) {
    const request = ++historyRequest
    if (!advanced.checked || busy || $('out').hidden || !reps.length || !points.length) return
    const state = {...context(), root: ghost}
    const saved = reviewSource === all ? lastSnap : null
    const variation = $('variation').value || activeSession?.variation || null
    const currentId = saved?.replaceSetId || saved?.id
    const key = JSON.stringify([state.lift, state.view, state.kg, variation, currentId])
    if (!reload && reference?.key === key && reference.analysis === all) {
      BARRA_GHOST.render({...state, historical: reference.historical})
      return
    }
    reference = null
    BARRA_GHOST.render(state)
    if (state.demo || !state.kg) return
    // A history edit, new clip, or changed load can supersede the read.
    let historical
    try {
      historical = await localBest({...state, variation, currentId})
    } catch {
      // Same-video comparisons still work without IndexedDB.
      database = null
      return
    }
    if (request !== historyRequest) return
    reference = {key, analysis: all, historical}
    if (historical) BARRA_GHOST.render({...state, historical})
  }

  function render() {
    renderBlockChoices()
    if (!advanced.checked || !reps.length) {
      clear()
    } else {
      const state = context()
      BARRA_STICKING.render({...state, root: sticking})
      BARRA_COACH.render({...state, root: coach})
      refreshGhost(false)
    }
    redraw()
  }

  advanced.onchange = () => {
    try { localStorage.setItem(key, advanced.checked ? '1' : '0') } catch {}
    if (!$('out').hidden) render()
  }
  window.BARRA_INSIGHTS = {clear, render, refreshGhost, get enabled() { return advanced.checked }}
})()
