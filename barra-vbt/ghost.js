/* Ghost Rep: posiciones relativas a 30 Hz, en cm. Solo se guarda la trayectoria
   numérica, nunca el cuadro inicial ni la posición de la cámara. */
(() => {
  'use strict'
  let selection = null
  let overlay = null

  function pathFor(rep, points, scale) {
    if (rep.reason || rep.excluded || !Number.isFinite(scale) || scale <= 0 ||
        !Number.isInteger(rep.a) || !Number.isInteger(rep.b) ||
        rep.a < 0 || rep.b >= points.length || rep.b <= rep.a) return null
    const first = points[rep.a]
    const cm = pixels => Math.round(pixels * scale * 10000) / 100
    const path = []
    for (let i = rep.a; i <= rep.b; i++) {
      const point = points[i]
      if (!point || point.lost || !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
          !Number.isFinite(point.t) || Math.abs(point.t - first.t - (i - rep.a) / 30) > .001) return null
      path.push([cm(point.x - first.x), cm(first.y - point.y)])
    }
    return path
  }

  function clear() {
    selection = null
    overlay = null
  }

  function render({ root, reps, points, scale, historical, demo, en, redraw, play, plate }) {
    const candidates = []
    reps.forEach((rep, index) => {
      const path = pathFor(rep, points, scale)
      if (path) candidates.push({ rep, path, label: 'Rep ' + (index + 1) })
    })
    const references = candidates.slice()
    if (!demo && historical?.path) {
      references.push({
        rep: historical, path: historical.path,
        label: en ? 'Local best' : 'Mejor local', saved: true
      })
    }
    root.hidden = !candidates.length || references.length < 2
    if (root.hidden) {
      const wasActive = !!overlay
      clear()
      root.replaceChildren()
      if (wasActive) redraw()
      return
    }

    // El historial puede llegar después de elegir la comparación del clip.
    let current = candidates.find(item => item.rep === selection?.rep) || candidates.at(-1)
    let reference = references.find(item => selection?.saved ? item.saved : item.rep === selection?.reference)
    root.innerHTML = `
      <h3 class="insight-title">Ghost Rep</h3>
      <div class="ghost-fields">
        <label>Video<select id="ghost-current"></select><span></span></label>
        <label>${en ? 'Reference' : 'Referencia'}<select id="ghost-reference"></select><span></span></label>
      </div>
      <p class="insight-note" role="status"></p>
      <div class="ghost-actions">
        <button type="button" id="ghost-play">${en ? 'Play comparison' : 'Ver comparación'}</button>
        <button type="button" id="ghost-hide" class="plain">${en ? 'Hide ghost' : 'Ocultar fantasma'}</button>
      </div>`
    const video = root.querySelector('#ghost-current')
    const ghost = root.querySelector('#ghost-reference')
    const hide = root.querySelector('#ghost-hide')
    const format = value => value.toFixed(2).replace('.', en ? '.' : ',')
    function signed(value) {
      if (Math.abs(value) < .005) return format(0)
      return (value > 0 ? '+' : '') + format(value)
    }
    const stats = rep => format(rep.mean) + ' m/s · ' + format(rep.duration) + ' s'
    video.replaceChildren(...candidates.map(item => new Option(item.label)))

    function update() {
      const others = references.filter(item => item !== current)
      if (!others.includes(reference)) {
        reference = others.reduce((best, item) => item.rep.mean > best.rep.mean ? item : best)
      }
      video.selectedIndex = candidates.indexOf(current)
      ghost.replaceChildren(...others.map(item => new Option(item.label)))
      ghost.selectedIndex = others.indexOf(reference)
      ghost.onchange = () => {
        reference = others[ghost.selectedIndex]
        update()
      }
      video.nextElementSibling.textContent = stats(current.rep)
      ghost.nextElementSibling.textContent = stats(reference.rep)
      const speed = signed(current.rep.mean - reference.rep.mean)
      const duration = signed(current.rep.duration - reference.rep.duration)
      root.querySelector('[role=status]').textContent = (en ? 'Video vs. reference' : 'Video vs. referencia') +
        ' · ' + speed + ' m/s · ' + duration + ' s'
      selection = { rep: current.rep, reference: reference.rep, saved: reference.saved }
      if (overlay) {
        if (overlay.rep !== current.rep || overlay.reference !== reference.rep) overlay = null
        redraw()
      }
      hide.hidden = !overlay
    }
    video.onchange = () => {
      current = candidates[video.selectedIndex]
      update()
    }
    root.querySelector('#ghost-play').onclick = () => {
      const origin = points[current.rep.a]
      const pixels = 1 / (100 * scale)
      const path = reference.path.map(([x, y]) => [origin.x + x * pixels, origin.y - y * pixels])
      overlay = { ...selection, path, plate }
      hide.hidden = false
      play(current.rep)
    }
    hide.onclick = () => {
      overlay = null
      hide.hidden = true
      redraw()
    }
    update()
  }

  function draw(ctx, time) {
    if (!overlay) return
    const { rep, path, plate } = overlay
    // Sin estirar el tiempo. Si la referencia termina antes, queda en el bloqueo.
    const elapsed = time - rep.t
    if (elapsed < -.001 || elapsed > rep.duration + .001) return
    const frame = Math.round(elapsed * 30)
    const [x, y] = path[Math.min(frame, path.length - 1)]
    ctx.save()
    ctx.lineWidth = 3
    ctx.strokeStyle = '#60dbff'
    ctx.shadowColor = '#07181d'
    ctx.shadowBlur = 4
    ctx.setLineDash([7, 5])
    ctx.beginPath()
    for (const [px, py] of path) ctx.lineTo(px, py)
    ctx.stroke()
    if (plate) {
      ctx.beginPath()
      ctx.ellipse(x, y, plate.rx, plate.ry, 0, 0, 2 * Math.PI)
      ctx.fillStyle = 'rgba(50, 193, 232, 0.12)'
      ctx.fill()
      ctx.stroke()
    }
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.arc(x, y, 14, 0, 2 * Math.PI)
    ctx.fillStyle = 'rgba(30, 182, 232, 0.32)'
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }

  globalThis.BARRA_GHOST = { render, draw, clear, pathFor }
})()
