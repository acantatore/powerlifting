// A sticking point is a sustained local minimum in vertical ascent speed.
// The detector uses the same 30 Hz samples as the review controls.
(() => {
  'use strict'
  const fps = 30
  let markers = []

  function detect(points, scale, rep) {
    const { a, b } = rep
    if (rep.reason || rep.excluded || !Number.isFinite(scale) || scale <= 0 ||
        !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b >= points.length ||
        b - a < 16) return null

    if (globalThis.BARRA_STATS) {
      try { return BARRA_STATS.profile(points,scale,rep)?.marker ?? null }
      catch { /* JavaScript fallback */ }
    }
    const height = []
    let high = 0
    for (let i = a; i <= b; i++) {
      const p = points[i]
      if (!p || p.lost || !Number.isFinite(p.y) || !Number.isFinite(p.t) ||
          Math.abs(p.t - points[a].t - (i - a) / fps) > 0.001) return null
      const h = (points[a].y - p.y) * scale
      // Avoid interpreting a reversal or a merged pair of reps as a slowdown.
      if (high - h > Math.max(0.012, 2 * scale)) return null
      high = Math.max(high, h)
      height.push(h)
    }
    const distance = height.at(-1)
    if (distance < 0.08) return null

    // Least-squares slope over seven frames (200 ms). The denominator is
    // the sum of squared frame offsets from the center, 2 * (1 + 4 + 9).
    const speed = []
    for (let i = 3; i < height.length - 3; i++) {
      let slope = 0
      for (let k = 1; k <= 3; k++) slope += k * (height[i + k] - height[i - k])
      speed.push(slope * fps / 28)
    }

    // Require faster motion on both sides, sustained for three samples.
    // Search up to half a second away so unrelated peaks cannot qualify.
    function shoulder(index, direction) {
      let peak = 0
      for (let step = 5; step <= 15; step++) {
        const j = index + step * direction
        if (j < 0 || j >= speed.length) break
        peak = Math.max(peak, Math.min(speed[j], speed[j - direction], speed[j - 2 * direction]))
      }
      return peak
    }

    // Use the typical frame-to-frame change in velocity to raise the
    // threshold on noisy tracks. The median limits the effect of outliers.
    const changes = height.slice(1, -1).map((h, i) => Math.abs(height[i] + height[i + 2] - 2 * h) * fps)
    changes.sort((a, b) => a - b)
    const jitter = changes[Math.floor(changes.length / 2)]
    let best = null
    let strongest = 0
    for (let i = 5; i < speed.length - 5; i++) {
      const frame = i + 3
      const fraction = height[frame] / distance
      if (fraction < 0.1 || fraction > 0.9 || speed[i] < 0 ||
          speed[i] > speed[i - 1] || speed[i] > speed[i + 1]) continue
      const baseline = Math.min(shoulder(i, -1), shoulder(i, 1))
      const drop = baseline - Math.max(speed[i - 1], speed[i], speed[i + 1])
      // Heuristic noise floor: at least two pixels per 200 ms, 0.06 m/s
      // and a 20% drop relative to the smaller of the two shoulders.
      if (drop < Math.max(10 * scale, 0.06, 0.2 * baseline, 0.5 * jitter) || drop <= strongest) continue
      strongest = drop
      best = { point: points[a + frame], speed: speed[i], cm: height[frame] * 100, fraction }
    }
    return best
  }

  function clear() {
    markers = []
  }

  function draw(ctx, time) {
    const point = markers.find(p => Math.abs(p.t - time) <= 0.5 / fps)
    if (!point) return
    const radius = Math.max(10, ctx.canvas.width / 40)
    ctx.save()
    ctx.beginPath()
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
    ctx.lineWidth = radius * 0.4
    ctx.strokeStyle = '#101112'
    ctx.stroke()
    ctx.lineWidth = radius * 0.22
    ctx.strokeStyle = '#ffbb78'
    ctx.stroke()
    ctx.restore()
  }

  function render({ root, reps, points, scale, en, focus }) {
    clear()
    root.replaceChildren()
    root.hidden = !reps.length
    if (root.hidden) return

    const title = document.createElement('h3')
    title.className = 'insight-title'
    title.textContent = 'Sticking Point'
    const note = document.createElement('p')
    note.className = 'insight-note'
    root.append(title, note)
    const fmt = (value, digits) => en ? value.toFixed(digits) : value.toFixed(digits).replace('.', ',')
    reps.forEach((rep, i) => {
      const result = detect(points, scale, rep)
      if (!result) return
      const { point, speed, cm, fraction } = result
      markers.push(point)
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.rep = i + 1
      const value = document.createElement('strong')
      value.textContent = 'Rep ' + (i + 1) + ' · ' + fmt(speed, 2) + ' m/s'
      const height = document.createElement('span')
      height.textContent = fmt(cm, 1) + ' cm · ' + Math.round(100 * fraction) + '%'
      const jump = document.createElement('span')
      jump.textContent = (en ? 'View at ' : 'Ver en ') + fmt(point.t, 2) + ' s'
      button.append(value, height, jump)
      button.onclick = () => focus(rep, point.t)
      root.append(button)
    })
    if (markers.length) {
      note.textContent = en
        ? 'Estimated vertical speed at the dip before reacceleration. Height is measured from the start of the ascent.'
        : 'Velocidad vertical estimada en el mínimo antes de volver a acelerar. La altura se mide desde el inicio de la subida.'
    } else {
      note.textContent = en
        ? 'No clear slowdown followed by a recovery in the confirmed reps.'
        : 'No se distingue una desaceleración seguida de una recuperación en las repeticiones confirmadas.'
    }
  }

  globalThis.BARRA_STICKING = { detect, render, clear, draw }
})()
