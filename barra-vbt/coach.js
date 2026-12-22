// Render the PNG from measurements alone. No video frames or workout metadata.
(() => {
  'use strict'
  const lime = '#c2fa51', white = '#f7f8f6', muted = '#bac2c8'
  const width = 1080, margin = 60
  let current = null

  function drawAscents(g, {points, scale, reps, en}, best, label, number) {
    const left = 165, right = 990, top = 575, bottom = 825
    const longest = Math.max(...reps.map(r => r.duration))
    const paths = reps.map(({a, b}) => points.slice(a, b + 1).map(p => ({
      time: p.t - points[a].t,
      cm: (points[a].y - p.y) * scale * 100
    })))
    const heights = paths.flat().map(p => p.cm)
    const low = Math.floor(Math.min(0, ...heights))
    const high = Math.ceil(Math.max(1, ...heights))
    const x = seconds => left + (right - left) * seconds / longest
    const y = cm => bottom - (bottom - top) * (cm - low) / (high - low)

    g.fillStyle = '#1d2022'
    g.fillRect(40, 465, 1000, 445)
    label(en ? 'Ascent height (cm)' : 'Altura de subida (cm)', margin, 523, 34)
    label((en ? 'Fastest' : 'Más rápida') + '  #' + (best + 1), 1010, 523, 30, lime, 'right')
    for (const cm of [low, (high + low) / 2, high]) {
      const row = y(cm)
      g.fillStyle = '#41474a'
      g.fillRect(left, row - 1, right - left, 2)
      label(String(Math.round(cm)), left - 23, row + 10, 28, muted, 'right')
    }
    for (const seconds of [0, longest / 2, longest]) {
      label(number(seconds) + ' s', x(seconds), bottom + 51, 26, muted, 'center')
    }
    // Each ascent starts at its own zero. Draw the fastest one last.
    function stroke(path, color) {
      g.beginPath()
      for (const p of path) g.lineTo(x(p.time), y(p.cm))
      g.lineJoin = g.lineCap = 'round'
      g.lineWidth = 7
      g.strokeStyle = color
      g.stroke()
    }
    paths.forEach((path, i) => { if (i !== best) stroke(path, '#8ebddd') })
    stroke(paths[best], lime)
  }

  function drawCard(canvas, data) {
    const {reps, en, demo, partial, kg, linked} = data
    const summary = metrics(reps, {})
    const best = reps.findIndex(r => r.mean === summary.best)
    const number = value => value.toFixed(2).replace('.', en ? '.' : ',')
    const loss = reps.length > 1 ? number(summary.loss.at(-1)) + ' %' : '—'
    const columns = Math.min(4, reps.length)
    const height = 1080 + Math.ceil(reps.length / columns) * 105
    // Bound the backing store on mobile even for very long sets.
    const ratio = Math.min(1, 4096 / height)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const g = canvas.getContext('2d')
    g.scale(ratio, ratio)
    function label(text, x, y, size, color = white, align = 'left', maxWidth = width) {
      g.font = 'bold ' + size + 'px Arial, sans-serif'
      g.fillStyle = color
      g.textAlign = align
      g.fillText(text, x, y, maxWidth)
    }
    g.fillStyle = '#101112'
    g.fillRect(0, 0, width, height)
    g.fillStyle = lime
    g.fillRect(margin, 50, 11, 39)
    label('BARRA', 86, 89, 51, lime)
    label('COACH CARD', 301, 87, 30, muted)
    const flags = []
    if (demo) flags.push(en ? 'DEMO' : 'SIMULACIÓN')
    if (partial) flags.push(en ? 'PARTIAL' : 'PARCIAL')
    label(flags.join(' · '), width - margin, 87, 30, '#ffbb78', 'right')

    const lift = globalThis.BARRA_I18N.t(data.lift)
    const view = globalThis.BARRA_I18N.t(data.view)
    const load = !linked && kg > 0 ? String(kg).replace('.', en ? '.' : ',') + ' kg' : ''
    const single = reps.length === 1
    const count = en ? reps.length + (single ? ' confirmed rep' : ' confirmed reps')
      : reps.length + (single ? ' rep. confirmada' : ' rep. confirmadas')
    label(lift, margin, 192, 78, white, 'left', load ? 580 : 960)
    label(load, width - margin, 192, 58, white, 'right', 350)
    label(count + '  ·  ' + view, margin, 251, 36, muted)
    g.fillStyle = '#34383a'
    g.fillRect(margin, 287, width - 2 * margin, 2)
    const headings = en ? ['Best mean', 'Set mean', 'Final loss'] : ['Mejor media', 'Media de la serie', 'Pérdida final']
    const values = [number(summary.best) + ' m/s', number(summary.mean) + ' m/s', loss]
    headings.forEach((heading, i) => {
      const x = margin + i * 335
      label(heading, x, 345, 31, muted)
      label(values[i], x, 416, 53, i === 0 ? lime : white, 'left', 290)
    })
    drawAscents(g, data, best, label, number)
    label(en ? 'Mean speed by rep (m/s)' : 'Velocidad media por repetición (m/s)', margin, 989, 36)
    const gutter = 44
    const step = (width - 2 * margin + gutter) / columns
    reps.forEach((rep, i) => {
      const x = margin + (i % columns) * step
      const y = 1055 + Math.floor(i / columns) * 105
      const bar = step - gutter
      label('#' + (i + 1), x, y, 31, muted)
      label(number(rep.mean), x + bar, y, 44, i === best ? lime : white, 'right', bar - 90)
      g.fillStyle = '#34383a'
      g.fillRect(x, y + 20, bar, 11)
      g.fillStyle = i === best ? lime : '#8ebddd'
      g.fillRect(x, y + 20, bar * rep.mean / summary.best, 11)
    })
    canvas.setAttribute('aria-label', ['Coach Card', ...flags, lift, load, view, count,
      ...headings.map((h, i) => h + ' ' + values[i])].filter(Boolean).join(' · '))
  }

  function shareableFiles(blob, filename) {
    if (!navigator.share || !navigator.canShare || !globalThis.File) return null
    try {
      const files = [new File([blob], filename, {type: 'image/png'})]
      return navigator.canShare({files}) ? files : null
    } catch {
      return null
    }
  }

  function clear() {
    if (!current) return
    current.root.hidden = true
    current.root.replaceChildren()
    current = null
  }

  function render(data) {
    const {root, reps, linked, en} = data
    if (current && ['root', 'reps', 'points', 'scale', 'kg', 'linked', 'en', 'demo', 'partial', 'lift', 'view']
      .every(key => current[key] === data[key])) return
    clear()
    root.hidden = !reps.length
    if (root.hidden) return
    current = data
    root.innerHTML = `
      <div class="spread">
        <h3 class="insight-title">Coach Card</h3>
        <button type="button" id="coachPreview" aria-controls="coachPanel" aria-expanded="false"></button>
      </div>
      <p class="insight-note"></p>
      <div id="coachPanel" hidden>
        <canvas id="coachCard" role="img" style="display:block;width:min(100%,420px);margin:14px auto;border-radius:12px"></canvas>
        <div class="row wrap" style="justify-content:center">
          <button type="button" class="primary" id="coachShare" hidden></button>
          <button type="button" id="coachDownload" disabled></button>
        </div>
        <p id="coachStatus" role="status"></p>
      </div>`
    const preview = root.querySelector('#coachPreview')
    const panel = root.querySelector('#coachPanel')
    const canvas = root.querySelector('#coachCard')
    const share = root.querySelector('#coachShare')
    const download = root.querySelector('#coachDownload')
    const status = root.querySelector('#coachStatus')
    const open = en ? 'Preview' : 'Vista previa'
    root.querySelector('.insight-note').textContent = linked
      ? (en ? 'Only confirmed reps. Video and Hevy data are excluded.' : 'Solo repeticiones confirmadas. Se omiten el video y los datos de Hevy.')
      : (en ? 'Confirmed reps and bar path, without video frames.' : 'Repeticiones confirmadas y trayectoria, sin imágenes del video.')
    preview.textContent = open
    share.textContent = en ? 'Share' : 'Compartir'
    download.textContent = en ? 'Download PNG' : 'Descargar PNG'
    const filename = 'BARRA-Coach-Card.png'
    const error = en ? 'Could not generate the PNG. Reopen the preview to retry.' : 'Falló la creación del PNG. Volvé a abrir la vista previa.'
    let preparing = false
    preview.onclick = () => {
      panel.hidden = !panel.hidden
      preview.setAttribute('aria-expanded', String(!panel.hidden))
      preview.textContent = panel.hidden ? open : (en ? 'Close preview' : 'Cerrar vista previa')
      if (panel.hidden || preparing || !download.disabled) return
      preparing = true
      try {
        drawCard(canvas, data)
        canvas.toBlob(blob => {
          if (current !== data) return
          preparing = false
          if (!blob) { status.textContent = error; return }
          status.textContent = ''
          download.disabled = false
          download.onclick = () => {
            const link = document.createElement('a')
            link.href = URL.createObjectURL(blob)
            link.download = filename
            link.click()
            setTimeout(() => URL.revokeObjectURL(link.href), 30000)
          }
          // Prepare the file before the tap so sharing retains user activation.
          const files = shareableFiles(blob, filename)
          if (!files) return
          share.hidden = false
          share.onclick = async () => {
            share.disabled = true
            status.textContent = ''
            try { await navigator.share({files}) }
            catch (err) {
              if (err.name !== 'AbortError') status.textContent = en
                ? 'Could not share. Download the PNG instead.' : 'No se pudo compartir. Descargá el PNG.'
            } finally { share.disabled = false }
          }
        }, 'image/png')
      } catch {
        preparing = false
        status.textContent = error
      }
    }
  }
  globalThis.BARRA_COACH = {render, clear}
})()
