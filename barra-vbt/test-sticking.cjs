const assert = require('node:assert/strict')
require('./sticking.js')
const { detect } = globalThis.BARRA_STICKING

// Segments contain the number of frames and vertical velocity in m/s.
const scale = 0.0025
function trace(segments) {
  const points = [{ x: 320, y: 360, t: 2 }]
  for (const [frames, speed] of segments) {
    for (let i = 0; i < frames; i++) {
      points.push({ x: 320, y: points.at(-1).y - speed / (30 * scale), t: 2 + points.length / 30 })
    }
  }
  return points
}

const dip = trace([[12, 0.6], [9, 0.1], [12, 0.6]])
const rep = { a: 0, b: dip.length - 1 }
const result = detect(dip, scale, rep)
assert.ok(Math.abs(result.speed - 0.1) < 0.001)
assert.ok(Math.abs(result.cm - 25.5) < 1)
assert.ok(Math.abs(result.fraction - 0.5) < 0.03)
assert.ok(Math.abs(result.point.t - 2.55) < 0.06)
assert.ok(dip.includes(result.point))

// Rep boundaries matter even when the surrounding clip has a clear dip.
assert.equal(detect(dip, scale, { a: 0, b: 20 }), null)
const padded = [ ...trace([[15, 0]]), ...dip ]
assert.deepEqual(detect(padded, scale, { a: 16, b: 16 + rep.b }), result)
assert.equal(detect(dip, scale, { ...rep, excluded: true }), null)
assert.equal(detect(dip, scale, { ...rep, reason: 'Revisar' }), null)
assert.equal(detect(dip, 0, rep), null)
assert.equal(detect(dip, scale, { a: -1, b: 30 }), null)
assert.equal(detect(dip, scale, { a: 0, b: dip.length }), null)
for (const patch of [{ lost: true }, { t: 3.5 }, { y: NaN }]) {
  const damaged = dip.slice()
  damaged[13] = { ...damaged[13], ...patch }
  assert.equal(detect(damaged, scale, rep), null)
}

for (const segments of [
  [[15, 0.6], [15, 0.15]],                 // Lockout braking
  [[15, 0.15], [15, 0.6]],                 // Initial acceleration
  [[35, 0.3]],                              // Constant velocity
  [[7, 0.6], [2, 0.1], [6, 0.6]],          // Too short to resolve
  [[10, 0.5], [10, 0.45], [10, 0.5]],      // Small fluctuation
  [[10, 0.5], [10, -0.15], [10, 0.5]],     // Reversal
  [[10, 0.5], [10, 0.05], [10, 0.05]],     // No recovery
  [[20, 0.5], [8, 0], [8, 0.1]]            // Movement near lockout
]) {
  const points = trace(segments)
  assert.equal(detect(points, scale, { a: 0, b: points.length - 1 }), null)
}

const quantized = dip.map(p => ({ ...p, y: Math.round(p.y) }))
assert.ok(detect(quantized, scale, rep))
const noisy = trace([[33, 0.3]]).map((p, i) => ({ ...p, y: p.y + [1, -2, 1, 2, -1][i % 5] }))
assert.equal(detect(noisy, scale, rep), null)
console.log('Sticking Point OK')
