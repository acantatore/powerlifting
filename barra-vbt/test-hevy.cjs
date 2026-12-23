'use strict'
// node test-hevy.cjs — sin navegador, servidor, cuentas ni datos reales.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const source = require('node:fs').readFileSync(__dirname + '/hevy.js', 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))
const connected = { connected: true }, disconnected = { connected: false }
const item = (title, sets = []) => ({ title, sets })
const fixture = {
  page: 1, page_count: 2,
  workouts: [
    { id: 'a', start_time: '2026-01-12T12:34:00Z', exercises: [
      item('Goblet Squat'), item('Bench Press (Dumbbell)'), item('Peso muerto rumano')
    ] },
    { id: 'b', start_time: '2026-01-12T12:34:00Z', exercises: [
      item('Press militar'), item('Bench Press (Barbell)'),
      item('Press de banca <b>pausa</b>', [
        { index: 0, weight_kg: 95.25, reps: 4 },
        { index: 1, weight_kg: 95.25, reps: 4 },
        { index: 2, weight_kg: null, reps: null }
      ])
    ] }
  ]
}

function harness({ query = '', accept = true, keepWork = false, busy = false, replies = [] } = {}) {
  const nodes = {}, requests = [], selected = [], notifications = [], navigation = [], events = {}
  const timers = new Set()
  let clears = 0, demos = 0, channel
  class Option {
    constructor(text, value) { Object.assign(this, { text, value }) }
  }
  const root = {
    set innerHTML(html) {
      for (const [, name] of html.matchAll(/id="hevy-([a-z-]+)"/g)) {
        nodes[name] = {
          value: '', textContent: '', hidden: false, disabled: false, options: [],
          replaceChildren(...options) { this.options = options },
          removeAttribute(name) { delete this[name] }
        }
      }
    }
  }
  const document = { getElementById: id => id === 'hevy' ? root : nodes[id.slice(5)] }
  const window = {
    location: { href: 'https://barra.example/vbt/' + query, assign: url => navigation.push(url) },
    history: { replaceState: (_, __, url) => { window.location.href = url } },
    addEventListener: (name, handler) => { events[name] = handler },
    BroadcastChannel: class {
      constructor() { channel = this }
      postMessage(message) { notifications.push(message) }
    },
    BARRA_BUSY: () => busy
  }
  async function fetch(path, options) {
    requests.push({ path, ...options })
    const response = replies.shift()
    if (response === undefined) throw new Error('sin red')
    const status = typeof response === 'number' ? response : 200
    return { status, ok: status === 200, json: () => response }
  }
  vm.runInNewContext(source, {
    window, document, Option, fetch, AbortController, URL,
    setTimeout(fn, delay) { const timer = { fn, delay }; timers.add(timer); return timer },
    clearTimeout(timer) { timers.delete(timer) }
  })
  const ui = window.BarraHevy.mount({
    onSelect(value) { selected.push(value); return accept },
    onClear() { clears++ },
    onDemo() { demos++; return accept },
    keepWork: () => keepWork
  })
  function click(name) {
    assert.ok(!nodes[name].hidden && !nodes[name].disabled, 'Botón inaccesible: ' + name)
    return nodes[name].onclick()
  }
  function choose(name, index) {
    const select = nodes[name]
    assert.ok(!select.disabled && select.options.some(opt => opt.value === String(index)), name + ' ' + index)
    select.value = String(index)
    select.onchange()
  }
  return {
    nodes, window, requests, selected, navigation, notifications, channel, events, ui, click, choose, timers,
    get clears() { return clears }, get demos() { return demos }
  }
}

async function open(h) {
  await h.click('connect')
  assert.equal(h.requests.length, 1)
  await h.click('load')
  h.choose('workout', 1)
  h.choose('exercise', 1)
  h.choose('set', 0)
}

test('Uso manual y demo sin tráfico. Selección explícita incluso para dos series idénticas', () => {
  const h = harness()
  assert.equal(h.ui.isLinked(), false)
  h.click('try')
  assert.equal(h.ui.isDemo(), true)
  h.choose('workout', 0)
  h.choose('exercise', 0)
  assert.equal(h.ui.isLinked(), false)
  assert.equal(h.selected.length, 0)
  const labels = h.nodes.set.options.map(opt => opt.text).join(' ')
  assert.match(labels, /Serie 1 · 100 kg × 2/)
  assert.match(labels, /Serie 2 · 100 kg × 2/)
  h.choose('set', 1)
  assert.equal(h.ui.isLinked(), true)
  assert.match(h.nodes.description.textContent, /Serie 2/)
  assert.deepEqual({ ...h.selected[0] }, { lift: 'Banca', kg: 100, reps: 2 })
  assert.equal(h.nodes.confirmed.textContent, '—')
  h.click('video')
  assert.equal(h.demos, 1)
  h.choose('set', 2)
  assert.equal(h.clears, 1)
  assert.equal(h.selected[1].kg, 102.06)
  assert.match(h.nodes.description.textContent, /225 lb ≈ 102,06 kg/)
  h.ui.update({ confirmed: 2, doubtful: 1 })
  assert.equal(h.nodes.recorded.textContent, 3)
  assert.equal(h.nodes.confirmed.textContent, 2)
  assert.equal(h.nodes.doubtful.textContent, 1)
  assert.match(h.nodes.comparison.textContent, /difiere/)
  h.ui.update({ confirmed: 3, doubtful: 0 })
  assert.match(h.nodes.comparison.textContent, /Coinciden/)
  h.ui.update(null)
  assert.equal(h.nodes.doubtful.textContent, '—')
  h.click('clear')
  assert.equal(h.ui.isLinked(), false)
  assert.equal(h.ui.isDemo(), true)
  h.click('disconnect')
  assert.equal(h.ui.isDemo(), false)
  assert.equal(h.requests.length, 0)
})

test('Sesión existente, sin ejercicios compatibles, variantes, fechas coincidentes, kg y campos faltantes', async () => {
  const h = harness({ replies: [connected, fixture] })
  await h.click('connect')
  assert.equal(h.requests.length, 1)
  await h.click('load')
  assert.notEqual(h.nodes.workout.options[1].text, h.nodes.workout.options[2].text)
  h.choose('workout', 0)
  assert.equal(h.nodes.exercise.disabled, true)
  assert.match(h.nodes.empty.textContent, /No encontramos series compatibles/)
  h.choose('workout', 1)
  h.choose('exercise', 0)
  assert.equal(h.nodes.set.disabled, true)
  assert.match(h.nodes.empty.textContent, /no tiene series/)
  h.choose('exercise', 1)
  h.choose('set', 1)
  assert.deepEqual({ ...h.selected[0] }, { lift: 'Banca', kg: 95.25, reps: 4 })
  assert.match(h.nodes.description.textContent, /2026.*<b>pausa<\/b>.*95,25 kg/)
  h.choose('set', 2)
  assert.equal(h.selected[1].kg, null)
  assert.equal(h.selected[1].reps, null)
  h.ui.update({ confirmed: 0, doubtful: 0 })
  assert.equal(h.nodes.recorded.textContent, '—')
  assert.equal(h.nodes.confirmed.textContent, 0)
  h.choose('workout', 0)
  assert.equal(h.clears, 2)
  assert.equal(h.ui.isLinked(), false)
  h.ui.update({ confirmed: 5, doubtful: 1 })
  assert.equal(h.nodes.confirmed.textContent, '')
})

test('Una página a pedido, reintentos, sin historial en el DOM ni escrituras de entrenamiento', async () => {
  const h = harness({ replies: [connected, fixture, 429, { page: 2, page_count: 2, workouts: [] }, fixture, disconnected] })
  await open(h)
  assert.equal(h.nodes.prev.disabled, true)
  await h.click('next')
  assert.match(h.nodes.status.textContent, /demasiadas/)
  assert.equal(h.ui.isLinked(), true)
  await h.click('next')
  assert.equal(h.ui.isLinked(), false)
  assert.equal(h.nodes.next.disabled, true)
  assert.match(h.nodes.empty.textContent, /No hay entrenamientos/)
  assert.doesNotMatch(JSON.stringify(h.nodes), /pausa|95,25/)
  await h.click('prev')
  await h.click('disconnect')
  assert.deepEqual(h.requests.map(r => [r.path.replace('./api/hevy/', ''), r.method]), [
    ['session', 'GET'], ['workouts?page=1', 'GET'], ['workouts?page=2', 'GET'],
    ['workouts?page=2', 'GET'], ['workouts?page=1', 'GET'], ['disconnect', 'POST']
  ])
  for (const request of h.requests) {
    assert.equal(request.headers['X-Barra'], '1')
    assert.equal(request.body, undefined)
    assert.equal(request.cache, 'no-store')
    assert.equal(request.credentials, 'same-origin')
    assert.equal(request.mode, 'same-origin')
    assert.equal(request.redirect, 'error')
  }
})

test('La sesión vencida y el cambio en otra pestaña purgan selección y datos', async () => {
  for (const reason of ['expired', 'other-tab', 'pagehide']) {
    const h = harness({ replies: [connected, fixture, 401] })
    await open(h)
    if (reason === 'expired') await h.click('next')
    if (reason === 'other-tab') h.channel.onmessage({ data: 'reset' })
    if (reason === 'pagehide') h.events.pagehide()
    assert.equal(h.clears, 1)
    assert.equal(h.ui.isLinked(), false)
    assert.equal(h.nodes.connect.hidden, false)
    assert.equal(h.timers.size, 0)
    assert.doesNotMatch(JSON.stringify(h.nodes), /pausa|95,25/)
  }
})

test('La sesión caduca sin tráfico al cumplirse el plazo del servidor o como máximo en dos horas', async () => {
  for (const seconds of [65, 9000]) {
    const h = harness({ replies: [{ ...connected, expires_in: seconds }, fixture] })
    await open(h)
    assert.equal(h.timers.size, 1)
    const [timer] = h.timers
    assert.ok(timer.delay > 0 && timer.delay <= Math.min(seconds, 7200) * 1000)
    timer.fn()
    assert.equal(h.ui.isLinked(), false)
    assert.equal(h.clears, 1)
    assert.equal(h.requests.length, 2)
    assert.doesNotMatch(JSON.stringify(h.nodes), /pausa|95,25/)
  }
})

test('Respuesta tardía tras desconectar, red caída y reintento explícito', async () => {
  let resolve
  const late = new Promise(done => { resolve = done })
  const h = harness({ replies: [connected, fixture, late, 503, disconnected] })
  await open(h)
  const pending = h.click('next')
  await tick()
  await h.click('disconnect')
  assert.equal(h.requests[2].signal.aborted, true)
  assert.equal(h.ui.isLinked(), false)
  assert.match(h.nodes.status.textContent, /No pudimos confirmar/)
  resolve({ ...fixture, page: 2 })
  await pending
  assert.doesNotMatch(JSON.stringify(h.nodes), /pausa|95,25/)
  await h.click('disconnect')
  assert.equal(h.nodes.connect.hidden, false)
  assert.ok(h.notifications.every(message => message === 'reset'))
})

test('Si se empieza una prueba durante la verificación, la cuenta no invade la demo', async () => {
  let resolve
  const late = new Promise(done => { resolve = done })
  const h = harness({ replies: [late] })
  const pending = h.click('connect')
  await tick()
  h.click('try')
  resolve(connected)
  await pending
  h.channel.onmessage({ data: 'reset' })
  assert.equal(h.ui.isDemo(), true)
  assert.equal(h.nodes.load.hidden, true)
  assert.equal(h.requests.length, 1)
})

const authUrl = 'https://hevy.com/oauth/authorize?state=ejemplo&scope=read-workout'

test('Redirección solo a Hevy. Con trabajo abierto se ofrece una pestaña aparte', async () => {
  for (const [target, keepWork, valid] of [
    [authUrl, false, true], [authUrl, true, true],
    [authUrl.replace('hevy.com', 'hevy.com.example'), true, false],
    [authUrl + '&scope=extra', false, false]
  ]) {
    const h = harness({ replies: [disconnected, { url: target }], keepWork })
    await h.click('connect')
    assert.deepEqual(h.navigation, valid && !keepWork ? [authUrl] : [])
    assert.equal(h.nodes.authorization.hidden, !valid || !keepWork)
    assert.equal(h.nodes.authorize.href, valid && keepWork ? authUrl : undefined)
    assert.equal(h.requests[1].method, 'POST')
    assert.equal(h.requests[1].path, './api/hevy/connect')
  }
})

test('Al autorizar en otra pestaña se espera al análisis y se permite verificar sin el canal', async () => {
  const h = harness({ keepWork: true, busy: true, replies: [
    disconnected, { url: authUrl }, disconnected, connected
  ] })
  await h.click('connect')
  let prevented = false
  h.nodes.authorize.onclick({ preventDefault() { prevented = true } })
  assert.ok(prevented)
  assert.match(h.nodes.status.textContent, /termine el análisis/)
  await h.click('verify')
  assert.match(h.nodes.status.textContent, /todavía no está confirmada/)
  await h.click('verify')
  assert.equal(h.nodes.load.hidden, false)
  assert.equal(h.nodes.authorize.href, undefined)
  h.channel.onmessage({ data: 'oauth:connected' })
  assert.equal(h.nodes.load.hidden, false)
  assert.deepEqual(h.requests.map(r => r.path), [
    './api/hevy/session', './api/hevy/connect', './api/hevy/session', './api/hevy/session'
  ])
})

test('Cerrar la autorización y seguir sin Hevy permite volver a conectar', async () => {
  const h = harness({ keepWork: true, replies: [disconnected, { url: authUrl }, disconnected, { url: authUrl }] })
  await h.click('connect')
  h.click('cancel')
  assert.equal(h.nodes.authorize.href, undefined)
  assert.match(h.nodes.status.textContent, /seguir con tu video/)
  h.channel.onmessage({ data: 'oauth:denied' })
  await h.click('connect')
  assert.equal(h.nodes.authorize.href, authUrl)
})

test('El retorno elimina el indicador y valida la sesión, sin pedir entrenamientos', async () => {
  for (const result of ['connected', 'denied', 'error']) {
    const h = harness({ query: '?hevy=' + result, replies: [disconnected] })
    await tick()
    assert.equal(h.window.location.href, 'https://barra.example/vbt/')
    assert.equal(h.nodes.panel.open, true)
    assert.equal(h.nodes.connect.hidden, false)
    assert.match(h.nodes.status.textContent, /verificar|Cancelaste|Falló/)
    assert.deepEqual(h.requests.map(r => r.path), ['./api/hevy/session'])
  }
  const h = harness({ query: '?hevy=connected', replies: [connected] })
  await tick()
  assert.equal(h.nodes.load.hidden, false)
  assert.equal(h.requests.length, 1)
  assert.deepEqual(h.notifications, ['oauth:connected'])
})

test('Sin servidor y con el análisis ocupado siguen disponibles el flujo manual y la prueba', async () => {
  const h = harness({ accept: false })
  await h.click('connect')
  assert.match(h.nodes.status.textContent, /carga manual/)
  h.click('try')
  h.choose('workout', 0)
  h.choose('exercise', 0)
  h.choose('set', 0)
  assert.equal(h.ui.isLinked(), false)
  assert.equal(h.nodes.set.value, '')
  assert.match(h.nodes.empty.textContent, /termine el análisis/)
})

test('Reconoce variantes de barra por plantilla incluso cuando cambia el idioma', async () => {
  const workouts = [{ start_time:'2026-01-12T12:34:00Z', exercises:[
    {...item('Bankdrücken'), exercise_template_id:'79D0BB3A'},
    {...item('Enges Bankdrücken'), exercise_template_id:'35B51B87'},
    item('Bench Press (Machine)')
  ] }]
  const h = harness({replies:[connected, { page:1, page_count:1, workouts }]})
  await h.click('connect')
  await h.click('load')
  h.choose('workout', 0)
  assert.equal(h.nodes.exercise.options.length, 3)
  assert.match(h.nodes.exercise.options[2].text, /Enges Bankdrücken/)
})

test('El enlace de demo abre la banca sin leer Hevy ni elegir una serie por peso', () => {
  const h=harness({query:'?demo=bench&lang=en'})
  assert.ok(h.nodes.panel.open)
  assert.equal(h.nodes.set.options.length,4)
  assert.equal(h.nodes.set.value,'')
  assert.equal(h.requests.length,0)
  assert.equal(h.selected.length,0)
  h.choose('set',1)
  assert.equal(h.selected[0].kg,100)
  h.click('video')
  assert.equal(h.demos,1)
})

test('Con la integración desactivada se ofrece la demo y no se inicia OAuth',async () => {
  const h=harness({replies:[{connected:false,available:false}]})
  await h.click('connect')
  assert.equal(h.navigation.length,0)
  assert.equal(h.requests.length,1)
  assert.match(h.nodes.status.textContent,/sin cuenta/)
  h.click('try')
  assert.ok(h.ui.isDemo())
})

test('El tipo de serie diferencia las aproximaciones sin cambiar la carga',async () => {
  const sets = ['warmup','normal','failure','dropset'].map((type,index)=>({index,type,weight_kg:75,reps:2}))
  const workouts=[{ exercises:[item('Spoto Press',sets)] }]
  const h=harness({replies:[connected,{page:1,page_count:1,workouts}]})
  await h.click('connect')
  await h.click('load')
  h.choose('workout',0)
  h.choose('exercise',0)
  assert.deepEqual(Array.from(h.nodes.set.options).slice(1).map(o=>o.text),[
    'Serie 1 · 75 kg × 2 · Calentamiento','Serie 2 · 75 kg × 2',
    'Serie 3 · 75 kg × 2 · Al fallo','Serie 4 · 75 kg × 2 · Descendente'
  ])
  h.choose('set',0)
  assert.match(h.nodes.description.textContent,/Calentamiento/)
  assert.equal(h.selected[0].kg,75)
})

test('Una sesión mixta reconoce los tres básicos, variantes y plantillas localizadas', async () => {
  const cases = [
    ['Sentadilla con pausa (Barra)', 'Sentadilla'], ['Front Squat','Sentadilla'],
    ['Kniebeuge','Sentadilla','D04AC939'], ['Low-bar back squat', 'Sentadilla'],
    ['Sentadilla de arranque','Sentadilla','2CFED196'], ['Squat (Barbell)','Sentadilla'],
    ['Press de banca (barra)', 'Banca'], ['Spoto Press','Banca'],
    ['Peso Muerto (Barra)', 'Peso muerto'], ['Sumo Deadlift','Peso muerto'],
    ['Kreuzheben', 'Peso muerto', 'C6272009'], ['Paused deadlift', 'Peso muerto'],
    ['Peso muerto con déficit', 'Peso muerto'], ['DL con pausa','Peso muerto']
  ]
  const ignored = ['Goblet Squat','Sentadilla búlgara','Squat (Smith Machine)','Belt Squat',
    'Peso muerto rumano','Romanian Deadlift (Barbell)','Stiff-legged deadlift','Deadlift High Pull',
    'Sentadilla sin peso','Peso muerto a una pierna','Sentadilla en máquina','Sumo Deadlift (Dumbbell)',
    'Peso muerto (mancuerna)','Split Squat','Squat (Bodyweight)','Hack Squat','Jump Squat',
    'Banco de remo','Squat to press','Deadlift (Band)','Bench Press (Machine)']
  const sets = [{index:0, weight_kg:120, reps:2}]
  const exercises = [...cases.map(([title,,id])=>({...item(title,sets),exercise_template_id:id})),
    ...ignored.map(title=>item(title,sets)),{...item('Sentadilla',sets),exercise_template_id:'9694DA61'}]
  const h=harness({replies:[connected,{page:1,page_count:1,workouts:[{exercises}]}]})
  await h.click('connect')
  await h.click('load')
  h.choose('workout',0)
  assert.deepEqual(Array.from(h.nodes.exercise.options).slice(1).map(o=>o.text),
    cases.map(([title],i)=>(i+1)+' · '+title))
  for(const [i,[,lift]] of cases.entries()){
    h.choose('exercise',i)
    assert.equal(h.ui.isLinked(),false)
    h.choose('set',0)
    assert.deepEqual({...h.selected.at(-1)},{lift,kg:120,reps:2})
    assert.equal(h.nodes.confirmed.textContent,'—')
    h.ui.update({confirmed:2,doubtful:0})
  }
  assert.equal(h.requests.length,2)
})

test('Los enlaces de sentadilla y peso muerto eligen el ejercicio sin conectar ni elegir la serie', () => {
  for(const [slug,lift] of [['squat','Sentadilla'],['deadlift','Peso muerto']]){
    const h=harness({query:'?demo='+slug})
    assert.equal(h.nodes.panel.open,true)
    assert.equal(h.ui.isDemo(),true)
    assert.equal(h.nodes.set.value,'')
    assert.equal(h.selected.length,0)
    h.choose('set',0)
    assert.equal(h.selected[0].lift,lift)
    assert.equal(h.selected[0].reps,2)
    h.click('video')
    assert.equal(h.demos,1)
    assert.equal(h.requests.length,0)
  }
})
