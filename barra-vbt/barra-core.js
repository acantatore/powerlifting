// Main-thread adapters stay synchronous for edits, history and embed snapshots.
;(() => {
  const url = new URL(document.currentScript.src)
  const asset = name => new URL(name+url.search,url).href
  async function load(name) {
    const res = await fetch(asset(name+'.wasm'))
    if (!res.ok) throw Error(name)
    const {instance:{exports:e}} = await WebAssembly.instantiate(await res.arrayBuffer(),{})
    e.__wasm_call_ctors?.()
    return e
  }
  let detection, ready
  function prepare() {
    return ready ??= Promise.all([
      load('detection').then(e=>{detection=e}).catch(()=>{}),
      load('analytics').then(e=>{
        const engine = BARRA_ANALYTICS.bind(e)
        window.BARRA_STATS = {...engine,metrics(...args){
          try {return engine.metrics(...args)} catch {return null}
        }}
      }).catch(()=>{})
    ])
  }
  async function start(pixels,init,stats) {
    let worker
    function send(data,transfer=[]) {
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Tiempo de espera agotado.')),10000)
        worker.onmessage=({data})=>{
          clearTimeout(timer)
          if(data.error)reject(Error(data.error))
          else resolve(data.point)
        }
        worker.onerror=worker.onmessageerror=()=>{
          clearTimeout(timer); reject(Error('No se pudo leer un cuadro.'))
        }
        worker.postMessage(data,transfer)
      })
    }
    try {
      if(!globalThis.WebAssembly)return null
      // Clone the calibration frame only: JS needs it if initialization fails.
      worker=new Worker(asset('tracking-worker.js'))
      await Promise.all([prepare(),send({pixels,init})])
      stats.tracker='blood-worker'
      const step=pixels=>send({pixels},[pixels.buffer])
      step.close=()=>worker.terminate()
      return step
    } catch {worker?.terminate();return null}
  }
  function compute(name,args) {
    if(!detection)return null
    try {
      const result=BARRA_DETECTION[name](detection,...args)
      if(name==='detect'&&window.BARRA_LAST_RUN) {
        const stats=window.BARRA_LAST_RUN
        stats.detection='blood'
        if(window.BARRA_STATS)stats.profiles=result.map(rep=>{
          if(rep.reason)return null
          try {return BARRA_STATS.profile(args[0],args[1],rep)} catch {return null}
        })
      }
      return result
    } catch {return null}
  }
  globalThis.BARRA_CORE={start,compute}
})()
