// node test-ghost.cjs — datos sintéticos, sin video ni conexión.
'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const vm = require('node:vm')

function setup() {
  const elements = {}
  const root = {
    replaceChildren() {},
    querySelector(selector) {
      return elements[selector] ??= {
        nextElementSibling: {},
        replaceChildren(...items) { this.options = items }
      }
    }
  }
  const scope = { Option: class { constructor(label) { this.label = label } } }
  vm.runInNewContext(readFileSync(__dirname + '/ghost.js', 'utf8'), scope)
  const ghost = scope.BARRA_GHOST
  const points = Array.from({ length: 46 }, (_, i) => ({
    x: 50 + i, y: 200 - i * 2, t: i / 30
  }))
  const first = { a: 0, b: 15, t: 0, duration: .5, mean: .6 }
  const second = { a: 15, b: 45, t: .5, duration: 1, mean: .3 }
  const ctx = { root, points, scale: .01, reps: [first, second],
    play(rep) { ctx.played = rep }, redraw() {} }
  function marker(time) {
    let position = null
    ghost.draw({
      save() {}, restore() {}, beginPath() {}, setLineDash() {}, lineTo() {}, fill() {}, stroke() {},
      arc(x, y) { position = [x, y] }
    }, time)
    return position
  }
  return { ctx, ghost, elements, marker, first, second }
}

test('Centímetros relativos al inicio de la subida y protección ante pérdidas', () => {
  const { ctx, ghost, second } = setup()
  const path = () => ghost.pathFor(second, ctx.points, ctx.scale)
  assert.deepEqual([...path()[0]], [0, 0])
  assert.deepEqual([...path().at(-1)], [30, 60])
  ctx.points[26].lost = true
  assert.equal(path(), null)
  ctx.points[26] = { x: 70, y: 100, t: 27 / 30 }
  assert.equal(path(), null)
  ctx.points[26] = { x: NaN, y: 100, t: 26 / 30 }
  assert.equal(path(), null)
})

test('Sincroniza por tiempo real y mantiene el bloqueo del fantasma más rápido', () => {
  const { ctx, ghost, elements, marker, second } = setup()
  ghost.render(ctx)
  assert.match(elements['[role=status]'].textContent, /-0,30 m\/s · \+0,50 s/)
  elements['#ghost-play'].onclick()
  assert.equal(ctx.played, second)
  assert.equal(marker(.4), null)
  assert.deepEqual(marker(.5), [65, 170])
  assert.deepEqual(marker(.7), [71, 158])
  ghost.render({ ...ctx, en: true })
  assert.deepEqual(marker(1.4), [80, 140])
  assert.equal(marker(1.6), null)
  elements['#ghost-current'].selectedIndex = 0
  elements['#ghost-current'].onchange()
  assert.equal(marker(1.4), null)
  assert.match(elements['[role=status]'].textContent, /\+0.30 m\/s · -0.50 s/)
  elements['#ghost-play'].onclick()
  assert.deepEqual(marker(.5), [65, 170])
  ghost.clear()
  assert.equal(marker(.5), null)
})

test('El historial tardío conserva la referencia en curso y editar la serie la invalida', () => {
  const { ctx, ghost, elements, marker, first, second } = setup()
  ghost.render(ctx)
  elements['#ghost-play'].onclick()
  ctx.historical = { mean: .9, duration: .5, path: ghost.pathFor(first, ctx.points, ctx.scale) }
  ghost.render(ctx)
  assert.deepEqual(marker(.7), [71, 158])
  assert.equal(elements['#ghost-reference'].selectedIndex, 0)
  ghost.render({ ...ctx, reps: [second] })
  assert.equal(marker(.7), null)
  assert.equal(elements['#ghost-reference'].options[0].label, 'Mejor local')
})

test('Una sola rep requiere referencia local. El video usa la escala actual y la demo la descarta', () => {
  const { ctx, ghost, elements, marker, second } = setup()
  ctx.reps = [second]
  ghost.render(ctx)
  assert.ok(ctx.root.hidden)
  ctx.historical = { mean: .6, duration: .5, path: Array.from({ length: 16 }, (_, i) => [-i, 2 * i]) }
  ctx.scale = .005
  ghost.render(ctx)
  assert.ok(!ctx.root.hidden)
  elements['#ghost-play'].onclick()
  assert.deepEqual(marker(.7), [53, 146])
  ghost.render({ ...ctx, demo: true })
  assert.ok(ctx.root.hidden)
  assert.equal(marker(.7), null)
})
