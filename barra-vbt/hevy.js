/* Selector opcional. Solo se conserva la página actual, en memoria. */
(() => {
  'use strict'
  const i18n = globalThis.BARRA_I18N
  const t = i18n?.t ?? (value => value)
  const sample = {
    page: 1, page_count: 1, workouts: [{
      id: 'demo', start_time: '2026-03-14T17:00:00Z', exercises: [{
        title: 'Press de banca con pausa (barra)', sets: [
          { index: 0, weight_kg: 100, reps: 2 },
          { index: 1, weight_kg: 100, reps: 2 },
          { index: 2, weight_lb: 225, reps: 3 }
        ]
      }, {
        title: 'Sentadilla con barra', sets: [
          { index: 0, weight_kg: 150, reps: 2 },
          { index: 1, weight_kg: 150, reps: 3 }
        ]
      }, {
        title: 'Peso muerto sumo', sets: [
          { index: 0, weight_kg: 180, reps: 2 },
          { index: 1, weight_kg: 190, reps: 1 }
        ]
      }]
    }]
  }
  const demos = new Map([['bench','Banca'], ['squat','Sentadilla'], ['deadlift','Peso muerto']])

  const kgPerLb = 0.45359237
  const number = () => new Intl.NumberFormat(i18n?.locale ?? 'es-AR', { maximumFractionDigits: 3 })
  const date = () => new Intl.DateTimeFormat(i18n?.locale ?? 'es-AR', { dateStyle: 'medium', timeStyle: 'short' })
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null
  const list = value => Array.isArray(value) ? value : []

  // Las plantillas del catálogo son estables aunque cambie el idioma de Hevy.
  const templates = new Map()
  for (const [lift, ids] of [
    ['Banca', ['79D0BB3A','35B51B87','DA0F0470','50DFDFAB','867AC3B6']],
    ['Sentadilla', ['D04AC939','CE1054CE','5046D0A9','1283BBA6','38FC1AB9','6622E5A0','2CFED196']],
    ['Peso muerto', ['C6272009','D20D7BBE','B923B230']]
  ]) for (const id of ids) templates.set(id, lift)

  // El detector de peso muerto necesita un despegue desde el piso. No usar
  // variantes rumanas, tirones altos, máquinas ni ejercicios unilaterales.
  const incompatible = new Set([
    '9694DA61','3F5F8D40','DDCC3821','AC5A4C58','0F24286A','70D4EBBF','3D0C7C75',
    '05293BCA','5E10D0E6','B5D3A742','30E293E3','2B4B7310','93472AC1','72CFFAD5',
    '0B9B92BA','937292AB','20870ED5','FA5D0DE1','99507114','5F4E6DD3'
  ])
  function liftFor(exercise) {
    const id = exercise.exercise_template_id
    if (incompatible.has(id)) return null
    const title = exercise.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (/\b(dumbbells?|db|mancuernas?|machine|maquina|smith|multipower|cable|kettlebells?|kb|pesas? rusas?|bands?|bandas?|dips?|fondos?|rows?|remos?)\b/.test(title)) return null
    if (/\b(goblet|hack|belt|cinturon|bulgar\w*|split|pistol|jump|salto|pendul\w*|sissy|bodyweight|sin peso|peso corporal|unilateral|single leg|una pierna|to press|thruster)\b/.test(title)) return null
    if (/\b(rdl|sldl|romanian|ruman[oa]|stiff|piernas (?:rigidas|rectas)|high pull|tiron alto)\b/.test(title)) return null
    if (templates.has(id)) return templates.get(id)
    // Nombres personalizados en castellano o inglés. No adivinar en combinados.
    const squat = /\b(squat|sentadilla|sentadillas)\b/.test(title) || /^sq\b/.test(title)
    const deadlift = /\b(dead ?lift|peso muerto)\b/.test(title) || /^(dl|pm)\b/.test(title)
    const bench = /\b(bench ?press|press (?:de |en )?(?:banc[ao]|plano|inclinado|declinado)|spoto press|supino)\b/.test(title) || /^(bench|banca)\b/.test(title)
    if (Number(squat) + Number(deadlift) + Number(bench) !== 1) return null
    return squat ? 'Sentadilla' : deadlift ? 'Peso muerto' : 'Banca'
  }

  function readSet(set, i) {
    const index = count(set.index) ?? i
    const reps = count(set.reps)
    // La API expone kg. El ejemplo sintético también permite probar un registro en lb.
    const lb = set.weight_kg == null && set.weight_lb != null
    const value = lb ? set.weight_lb : set.weight_kg
    const valid = Number.isFinite(value) && value >= 0
    const rawKg = lb ? value * kgPerLb : value
    const kg = valid && rawKg >= 1 && rawKg <= 1500 ? (lb ? +rawKg.toFixed(2) : rawKg) : null
    const load = () => valid ? number().format(value) + (lb ? ' lb' : ' kg') : t('Sin carga')
    const equivalent = () => valid ? ' ≈ ' + number().format(lb ? (kg ?? rawKg) : value / kgPerLb) + (lb ? ' kg' : ' lb') : ''
    const suffix = new Map([['warmup','Calentamiento'],['dropset','Descendente'],['failure','Al fallo']]).get(set.type)
    return { index, reps, kg, lb, get typeLabel() { return suffix ? ' · ' + t(suffix) : '' }, get load() { return load() }, get equivalent() { return equivalent() } }
  }

  function readWorkout(workout) {
    const time = Date.parse(workout.start_time)
    const when = () => Number.isFinite(time) ? date().format(time) : t('Fecha no disponible')
    const exercises = []
    list(workout.exercises).forEach((ex, i) => {
      if (typeof ex?.title !== 'string') return
      const lift = liftFor(ex)
      if (!lift) return
      const sets = list(ex.sets).map((set, index) => readSet(set ?? {}, index))
      exercises.push({ title: ex.title, index: i, lift, sets })
    })
    return { get when() { return when() }, exercises }
  }

  function options(select, prompt, labels = []) {
    // Option crea texto plano, incluso si el título del ejercicio incluye HTML.
    select.replaceChildren(new Option(prompt, ''), ...labels.map((label, i) => new Option(label, String(i))))
    select.value = ''
    select.disabled = !labels.length
  }

  async function api(path, signal, method = 'GET') {
    const response = await fetch('./api/hevy/' + path, {
      method, signal, headers: { 'X-Barra': '1' }, cache: 'no-store',
      credentials: 'same-origin', mode: 'same-origin', redirect: 'error'
    })
    if (!response.ok) throw new Error('Hevy', { cause: response.status })
    const data = await response.json()
    if (signal.aborted) throw new Error(t('Solicitud cancelada'))
    return data
  }

  function mount({ onSelect, onClear, onDemo, activeLift, keepWork }) {
    const root = document.getElementById('hevy')
    const el = name => document.getElementById('hevy-' + name)
    root.innerHTML = `
      <details class="box" id="hevy-panel">
        <summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>Series de Hevy <span id="hevy-badge"></span></summary>
        <p id="hevy-intro">Compará tu video con una serie de Hevy. Solo lectura.</p>
        <p id="hevy-status" role="status"></p>
        <div id="hevy-authorization" hidden>
          <p>Dejá abierta esta pestaña para conservar el video y el análisis. Si tu navegador la recarga al volver, conectá Hevy antes de cargar el video.</p>
          <div class="row">
            <a id="hevy-authorize" target="_blank" rel="noopener noreferrer">Autorizar en otra pestaña</a>
            <button type="button" id="hevy-verify">Comprobar autorización</button>
            <button type="button" id="hevy-cancel">Seguir sin Hevy</button>
          </div>
        </div>
        <p id="hevy-return" hidden>Si ya tenías un video abierto, volvé a la pestaña original de BARRA para continuar.</p>
        <div id="hevy-browser" hidden>
          <div id="hevy-skeleton" aria-hidden="true" hidden><i></i><i></i><i></i></div>
          <div id="hevy-fields">
            <label>Entrenamiento<select id="hevy-workout" autocomplete="off"></select></label>
            <label>Ejercicio<select id="hevy-exercise" autocomplete="off"></select></label>
            <label>Serie<select id="hevy-set" autocomplete="off"></select></label>
          </div>
          <div class="row" id="hevy-pages" hidden>
            <button type="button" id="hevy-prev">Anterior</button>
            <small id="hevy-page"></small>
            <button type="button" id="hevy-next">Siguiente</button>
          </div>
          <p id="hevy-empty" role="status"></p>
        </div>
        <div id="hevy-link" hidden>
          <span id="hevy-description" class="sr-only" aria-live="polite"></span>
          <p id="hevy-suggestion"></p>
          <div aria-live="polite" aria-atomic="true">
            <dl id="hevy-counts" aria-label="Repeticiones" hidden>
              <div><dt>Registradas</dt><dd id="hevy-recorded"></dd></div>
              <div><dt>Confirmadas</dt><dd id="hevy-confirmed"></dd></div>
              <div><dt>Dudosas</dt><dd id="hevy-doubtful"></dd></div>
            </dl>
            <p id="hevy-comparison"></p>
          </div>
          <div class="row">
            <button type="button" id="hevy-video" class="primary" hidden>Cargar video de prueba</button>
            <button type="button" id="hevy-clear">Quitar vínculo</button>
          </div>
        </div>
        <div class="row" id="hevy-actions">
          <button type="button" id="hevy-connect">Conectar Hevy</button>
          <button type="button" id="hevy-try">Probar sin cuenta</button>
          <button type="button" id="hevy-load" hidden>Cargar entrenamientos</button>
          <button type="button" id="hevy-disconnect" hidden>Desconectar</button>
        </div>
        <a id="hevy-notice" href="./privacy.html" target="_blank" rel="noopener noreferrer">Aviso de privacidad</a>
        <details id="hevy-privacy">
          <summary>Datos y desconexión</summary>
          <p>El servidor descarta tu nombre de usuario y foto. Solo usa tu sesión de Hevy si ya diste permiso.</p>
          <p>Cuando pedís una página, el servidor de BARRA lee hasta cinco entrenamientos de Hevy. Tu navegador recibe la fecha, los ejercicios, las cargas y las repeticiones. Solo conserva la página actual en memoria. El servidor guarda las credenciales en memoria hasta dos horas. No hay sincronización automática.</p>
          <p>Desconectar elimina la sesión de BARRA en este navegador. Para revocar el permiso también en Hevy, abrí Apps and AI plugins en tu perfil. BARRA detecta la revocación en la siguiente consulta.</p>
          <p>Los datos de Hevy no se guardan en el historial, los CSV ni los respaldos.</p>
        </details>
      </details>`

    i18n?.bind(root)
    const workouts = el('workout'), exercises = el('exercise'), sets = el('set')
    let statusText = '', emptyText = '', comparison = null
    function status(message) {
      statusText = message
      el('status').textContent = t(message)
    }
    function empty(message) {
      emptyText = message
      el('empty').textContent = t(message)
    }
    let mode = 'idle', pending = '', request = null, authorizing = false
    let expiresAt = 0, expiryTimer
    let page = 0, pages = 0, rows = [], linked = null
    const isDemo = () => mode === 'demo'
    const isLinked = () => !!linked

    function controls() {
      el('notice').href = './privacy.html' + (i18n?.language === 'en' ? '#en' : '')
      const idle = mode === 'idle'
      el('badge').textContent = isDemo() ? t('Ejemplo') : linked ? t('Serie ') + (linked.index + 1) + ' · ' + linked.load :
        mode === 'live' ? t('Conectado') : mode === 'retry' ? t('Desconexión pendiente') : ''
      el('intro').hidden = el('connect').hidden = el('try').hidden = !idle || authorizing
      el('connect').disabled = !!pending
      el('authorization').hidden = !authorizing
      el('verify').disabled = !!pending
      el('disconnect').hidden = idle
      el('disconnect').textContent = isDemo() ? t('Salir de la prueba') : mode === 'retry' ? t('Reintentar desconexión') : t('Desconectar')
      el('disconnect').disabled = pending === 'disconnect'
      el('load').hidden = mode !== 'live' || page > 0
      el('load').disabled = !!pending
      const loading = pending === 'load'
      el('browser').hidden = !page && !loading
      el('browser').ariaBusy = String(loading)
      el('skeleton').hidden = !loading
      el('fields').hidden = loading || !rows.length
      el('pages').hidden = pages <= 1
      el('page').textContent = page ? t('Página ') + page + t(' de ') + pages : ''
      el('prev').disabled = !!pending || page <= 1
      el('next').disabled = !!pending || page >= pages
      for (const select of [workouts, exercises, sets]) select.disabled = !!pending || select.options.length <= 1
      el('link').hidden = !linked
      el('video').hidden = !isDemo()
    }

    function update(result) {
      if (!linked) return
      comparison = result
      const confirmed = count(result?.confirmed), doubtful = count(result?.doubtful)
      el('counts').hidden = confirmed == null || doubtful == null
      el('recorded').textContent = linked.reps ?? '—'
      el('confirmed').textContent = confirmed ?? '—'
      el('doubtful').textContent = doubtful ?? '—'
      el('comparison').textContent =
        confirmed == null || doubtful == null ? '' :
        linked.reps == null ? t('La serie no tiene repeticiones registradas.') :
        linked.reps !== confirmed ? t('El conteo confirmado difiere del registro. Revisá los tramos del video.') :
        doubtful ? t('El conteo confirmado coincide. Todavía hay tramos por revisar.') :
        t('Coinciden los conteos. No se emparejan repeticiones individuales.')
    }

    function clear() {
      sets.value = ''
      comparison = null
      const previous = linked
      linked = null
      for (const id of ['description', 'suggestion', 'recorded', 'confirmed', 'doubtful', 'comparison']) el(id).textContent = ''
      controls()
      if (previous) onClear()
    }

    function renderSets() {
      const exercise = rows[workouts.value]?.exercises[exercises.value]
      const labels = (exercise?.sets ?? []).map(s =>
        t('Serie ') + (s.index + 1) + ' · ' + s.load + ' × ' + (s.reps ?? '—') + s.typeLabel)
      options(sets, t('Elegí una serie'), labels)
      empty(exercise && !labels.length ? 'Este ejercicio no tiene series.' : '')
    }

    function chooseExercise() {
      clear()
      renderSets()
    }

    function exerciseTitle(ex) {
      return isDemo() ? t(ex.title) : ex.title
    }

    function renderExercises() {
      const workout = rows[workouts.value]
      const labels = (workout?.exercises ?? []).map(ex => isDemo() ? exerciseTitle(ex) : (ex.index + 1) + ' · ' + exerciseTitle(ex))
      options(exercises, t('Elegí el ejercicio'), labels)
    }

    function chooseWorkout() {
      renderExercises()
      chooseExercise()
      const workout = rows[workouts.value]
      if (workout && !workout.exercises.length) empty('No encontramos series compatibles en este entrenamiento. Elegí otro o seguí con la carga manual.')
    }

    function chooseSet() {
      const choice = sets.value
      clear()
      const workout = rows[workouts.value]
      const exercise = workout?.exercises[exercises.value]
      const set = exercise?.sets[choice]
      if (!set) return
      sets.value = choice
      linked = set
      empty('')
      describe(workout, exercise, set)
      controls()
      update(null)
      const result = onSelect({ lift: exercise.lift, kg: set.kg, reps: set.reps })
      if (result === false || result === 'cancelled') {
        linked = null
        clear()
        if (result === false) empty('Esperá a que termine el análisis para vincular una serie.')
      }
    }

    function describe(workout, exercise, set) {
      el('description').textContent = [workout.when, exerciseTitle(exercise), t('Serie ') + (set.index + 1), set.load + set.equivalent + set.typeLabel].join(' · ')
      el('suggestion').textContent = set.kg == null ? t('Ingresá la carga en kg junto al video.') :
        set.lb ? set.load + set.equivalent : ''
    }

    function renderWorkouts() {
      options(workouts, t('Elegí el entrenamiento'), rows.map((w, i) => {
        if (isDemo()) return w.when
        const lifts = [...new Set(w.exercises.map(ex => t(ex.lift)))]
        return (i + 1) + ' · ' + w.when + ' · ' + (lifts.join(' / ') || t('Sin ejercicios compatibles'))
      }))
    }

    i18n?.onChange(() => {
      const previousEmpty = emptyText
      const [w, e, s] = [workouts.value, exercises.value, sets.value]
      renderWorkouts()
      workouts.value = w
      renderExercises()
      exercises.value = e
      renderSets()
      sets.value = s
      if (linked) {
        describe(rows[w], rows[w].exercises[e], linked)
        update(comparison)
      }
      status(statusText)
      empty(previousEmpty)
      controls()
    })

    function showPage(data, expected) {
      if (data.page !== expected || count(data.page_count) == null || !Array.isArray(data.workouts)) throw new Error(t('Página inválida'))
      rows = data.workouts.map(readWorkout)
      page = data.page
      pages = data.page_count
      renderWorkouts()
      chooseWorkout()
      if (!rows.length) empty('No hay entrenamientos en esta página.')
      controls()
    }

    function clearAuthorization() {
      authorizing = false
      el('authorize').removeAttribute('href')
    }

    function forget(message = '') {
      request?.abort()
      clearTimeout(expiryTimer)
      clearAuthorization()
      expiresAt = 0
      request = null
      pending = ''
      mode = 'idle'
      rows = []
      page = pages = 0
      options(workouts, t('Elegí el entrenamiento'))
      chooseWorkout()
      status(message)
    }

    // La caducidad es local, sin sondeos ni renovación en segundo plano.
    const expired = 'La sesión de Hevy venció o se revocó. Volvé a conectar.'
    function checkExpiry() {
      if (expiresAt && Date.now() >= expiresAt) forget(expired)
    }
    window.addEventListener('focus', checkExpiry)
    window.addEventListener('pageshow', checkExpiry)
    window.addEventListener('visibilitychange', checkExpiry)
    window.addEventListener('pagehide', () => forget())

    // Solo se envían avisos de cambio de sesión, sin datos de la cuenta.
    const outcomes = ['connected', 'denied', 'error']
    let channel
    try {
      if (window.BroadcastChannel) channel = new window.BroadcastChannel('barra-hevy')
    } catch { /* Contexto sin permisos para usar el canal. */ }
    if (channel) {
      channel.onmessage = ({ data }) => {
        const outcome = outcomes.find(value => data === 'oauth:' + value)
        if (outcome && authorizing) connect(outcome)
        else if (data === 'reset' && (mode === 'live' || pending === 'connect')) {
          forget('La conexión cambió en otra pestaña. Volvé a conectar para continuar.')
        }
      }
    }

    async function run(kind, task) {
      request?.abort()
      const controller = new AbortController()
      request = controller
      pending = kind
      controls()
      const timer = setTimeout(() => controller.abort(), 20000)
      try {
        await task(controller.signal)
      } catch (error) {
        if (controller !== request) return
        if (kind === 'disconnect') {
          status('Se borraron los datos locales. No pudimos confirmar la desconexión en el servidor. Volvé a intentarlo con conexión.')
        } else if (error.cause === 401 || error.cause === 403) {
          forget(expired)
          channel?.postMessage('reset')
        } else {
          status(error.cause === 429 ? 'Hevy recibió demasiadas consultas. Probá de nuevo más tarde.' : 'Hevy no está disponible. Podés volver a intentarlo o seguir con la carga manual.')
        }
      } finally {
        clearTimeout(timer)
        if (request === controller) {
          request = null
          pending = ''
          controls()
        }
      }
    }

    function connect(callback, returning = false) {
      status('Comprobando conexión…')
      return run('connect', async signal => {
        const start = Date.now()
        const session = await api('session', signal)
        if (typeof session.connected !== 'boolean') throw new Error(t('Sesión inválida'))
        if (session.available === false) {
          status('La conexión con Hevy todavía no está habilitada. Elegí Probar sin cuenta para explorar la demo.')
          return
        }
        const notice = callback === 'denied' ? 'Cancelaste la autorización.' : callback === 'error' ? 'Falló la autorización.' : ''
        if (session.connected) {
          const maxSeconds = 2 * 60 * 60
          expiresAt = start + 1000 * Math.min(count(session.expires_in) ?? maxSeconds, maxSeconds)
          if (expiresAt <= Date.now()) return forget(expired)
          expiryTimer = setTimeout(() => forget(expired), expiresAt - Date.now())
          clearAuthorization()
          mode = 'live'
          if (returning && callback === 'connected') channel?.postMessage('oauth:connected')
          status(notice || 'Conexión lista. Cargá los entrenamientos recientes para elegir tu serie.')
          return
        }
        if (callback) {
          if (callback === 'verify') {
            status('La autorización todavía no está confirmada. Si cerraste Hevy, podés seguir sin conectar o volver a intentarlo.')
            return
          }
          clearAuthorization()
          status(notice || 'No se pudo verificar la sesión. Volvé a conectar.')
          return
        }
        const auth = new URL((await api('connect', signal, 'POST')).url)
        if (auth.origin !== 'https://hevy.com' || auth.pathname !== '/oauth/authorize' || auth.username || auth.password ||
            auth.searchParams.getAll('scope').join(' ') !== 'read-workout') throw new Error(t('Autorización inválida'))
        channel?.postMessage('reset')
        if (keepWork?.()) {
          authorizing = true
          el('authorize').href = auth.href
          status('')
        } else {
          window.location.assign(auth.href)
        }
      })
    }

    function load(index) {
      status('Buscando entrenamientos…')
      return run('load', async signal => {
        showPage(await api('workouts?page=' + index, signal), index)
        status('')
      })
    }

    function disconnect() {
      const demo = isDemo()
      forget()
      if (demo) return
      mode = 'retry'
      status('Desconectando…')
      channel?.postMessage('reset')
      return run('disconnect', async signal => {
        const result = await api('disconnect', signal, 'POST')
        if (result.connected !== false) throw new Error(t('Desconexión sin confirmar'))
        mode = 'idle'
        status('Hevy desconectado.')
        channel?.postMessage('reset')
      })
    }

    el('connect').onclick = () => connect()
    el('authorize').onclick = event => {
      if (window.BARRA_BUSY?.()) {
        event.preventDefault()
        status('Esperá a que termine el análisis antes de abrir Hevy.')
        return
      }
      status('Cuando termines en Hevy, volvé acá. Si hace falta, tocá Comprobar autorización.')
    }
    el('verify').onclick = () => connect('verify')
    el('cancel').onclick = () => forget('Podés seguir con tu video y conectar Hevy más tarde.')
    el('load').onclick = () => load(1)
    el('prev').onclick = () => load(page - 1)
    el('next').onclick = () => load(page + 1)
    el('disconnect').onclick = disconnect
    el('clear').onclick = clear
    // Al cambiar de pestaña manualmente nunca conservar una serie de otro
    // movimiento. En una sesión mixta no elegimos entre variantes por el usuario.
    function changeLift(lift) {
      if (!rows.length) return
      const workout = rows[workouts.value]
      if (!workout) return
      if (workout.exercises[exercises.value]?.lift === lift) return
      const index = workout.exercises.findIndex(ex => ex.lift === lift)
      exercises.value = isDemo() && index >= 0 ? String(index) : ''
      chooseExercise()
    }
    function startDemo(lift) {
      forget()
      mode = 'demo'
      showPage(sample, 1)
      workouts.value = '0'
      chooseWorkout()
      changeLift(lift)
      status('')
    }
    el('try').onclick = () => startDemo(activeLift?.() ?? 'Banca')
    el('video').onclick = () => {
      if (isDemo() && linked) status(onDemo() === false ? 'No se cargó el video de prueba.' : 'Comparación con datos ficticios.')
    }
    workouts.onchange = chooseWorkout
    exercises.onchange = chooseExercise
    sets.onchange = chooseSet
    forget()

    const url = new URL(window.location.href)
    const callback = url.searchParams.get('hevy')
    const demoLift = demos.get(url.searchParams.get('demo'))
    if (outcomes.includes(callback)) {
      url.searchParams.delete('hevy')
      window.history.replaceState(window.history.state, '', url.href)
      el('panel').open = true
      el('return').hidden = false
      if (callback !== 'connected') channel?.postMessage('oauth:' + callback)
      connect(callback, true)
    } else if (demoLift) {
      el('panel').open = true
      startDemo(demoLift)
    }
    return { update, clear, isLinked, isDemo, demoLift, changeLift, isAuthorizing: () => authorizing }
  }

  window.BarraHevy = { mount }
})()
