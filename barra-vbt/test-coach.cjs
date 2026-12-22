'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const vm = require('node:vm')

const coach = readFileSync(__dirname + '/coach.js', 'utf8')
const vbt = readFileSync(__dirname + '/vbt.js', 'utf8')
const metrics = vbt.slice(vbt.indexOf('function metrics('), vbt.indexOf('function model('))

function fixture({count = 2, ...settings} = {}) {
  const nodes = {}, labels = [], encoded = [], downloads = []
  const root = {
    set innerHTML(html) {
      for (const [, id, attrs] of html.matchAll(/id="(coach\w+)"([^>]*)>/g)) {
        nodes[id] = {hidden: attrs.includes('hidden'), disabled: attrs.includes('disabled'),
          setAttribute(k, v) { this[k] = v }}
      }
      Object.assign(nodes.coachCard, {
        getContext: () => ({
          fillText(label) { labels.push(label) },
          scale() {}, fillRect() {}, beginPath() {}, stroke() {},
          lineTo(x, y) { assert.ok(Number.isFinite(x + y)) }
        }),
        toBlob(done, type) { encoded.push(() => done(new Blob(['card'], {type}))) }
      })
    },
    replaceChildren() { for (const id of Object.keys(nodes)) delete nodes[id] },
    querySelector: s => s.startsWith('#') ? nodes[s.slice(1)] : {}
  }
  const env = {
    navigator: {}, BARRA_I18N: {t: key => key}, File, URL, setTimeout: fn => fn(),
    document: {createElement: () => ({click() { downloads.push(this.download) }})}
  }
  vm.runInNewContext(metrics + '\n' + coach, env)
  const reps = [], points = []
  for (let i = 0; i < count; i++) {
    const a = points.length
    const frames = i === 0 ? 18 : 27
    for (let j = 0; j <= frames; j++) points.push({t: points.length / 30, y: 300 * (1 - j / frames)})
    reps.push({a, b: a + frames, duration: frames / 30, mean: 9 / frames, peak: 1})
  }
  const data = {root, reps, points, scale: .001, lift: 'Banca', view: 'Perfil', kg: 137.25, ...settings}
  env.BARRA_COACH.render(data)
  return {nodes, data, labels, downloads, env, finish: () => encoded.shift()()}
}

test('La tarjeta de una serie vinculada solo dibuja las mediciones locales', () => {
  const {nodes, labels, downloads, finish} = fixture({linked: true, demo: true, partial: true})
  assert.equal(labels.length, 0)
  nodes.coachPreview.onclick()
  finish()
  assert.ok(labels.includes('SIMULACIÓN · PARCIAL'))
  assert.ok(labels.includes('33,33 %'))
  assert.ok(labels.includes('0,50') && labels.includes('0,33'))
  assert.doesNotMatch(labels.join(' '), /kg|137|Hevy/)
  assert.equal(nodes.coachShare.hidden, true)
  assert.equal(nodes.coachDownload.disabled, false)
  nodes.coachDownload.onclick()
  assert.deepEqual(downloads, ['BARRA-Coach-Card.png'])
})

test('Carga manual, una sola repetición y cancelación del diálogo de compartir', async () => {
  const {nodes, env, labels, finish} = fixture({count: 1, en: true})
  let sent
  env.navigator.canShare = () => true
  env.navigator.share = async payload => {
    sent = payload
    throw new DOMException('Canceled', 'AbortError')
  }
  nodes.coachPreview.onclick()
  finish()
  assert.ok(labels.includes('137.25 kg') && labels.includes('—'))
  assert.ok(!sent && !nodes.coachShare.hidden)
  await nodes.coachShare.onclick()
  assert.deepEqual(Object.keys(sent), ['files'])
  assert.equal(sent.files[0].type, 'image/png')
  assert.equal(nodes.coachStatus.textContent, '')
  assert.equal(nodes.coachShare.disabled, false)
  env.navigator.share = async () => { throw new Error('blocked') }
  await nodes.coachShare.onclick()
  assert.match(nodes.coachStatus.textContent, /Download/)
  assert.equal(nodes.coachDownload.disabled, false)
})

test('Series largas y cambios de análisis durante la codificación de la imagen', () => {
  const {nodes, env, data, labels, finish} = fixture({count: 90, lift: 'Peso muerto'})
  nodes.coachPreview.onclick()
  assert.ok(labels.includes('#90'))
  env.BARRA_COACH.render({...data, linked: true})
  finish()
  assert.ok(nodes.coachPanel.hidden && nodes.coachDownload.disabled)
  env.BARRA_COACH.render({...data, reps: []})
  assert.ok(data.root.hidden && !nodes.coachDownload)
})
