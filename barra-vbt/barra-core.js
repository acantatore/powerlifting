// Main-thread adapters stay synchronous for edits, history and embed snapshots.
;(() => {
  const url = new URL(document.currentScript.src)
  const asset = name => new URL(name+url.search,url).href
  async function load(name,signal) {
    const res = await fetch(asset(name+'.wasm'),{signal})
    if (!res.ok) throw Error(name)
    const {instance:{exports:e}} = await WebAssembly.instantiate(await res.arrayBuffer(),{})
    e.__wasm_call_ctors?.()
    return e
  }
  let detection, ready
  async function prepare() {
    const controller=new AbortController()
    let timer
    try {
      // Publish only after both jobs settle. A late fetch must not switch engines mid-run.
      const [det,analytics]=await Promise.race([
        Promise.all(['detection','analytics'].map(name=>load(name,controller.signal).catch(()=>null))),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('WASM timeout')),5000)})
      ])
      detection=det
      if(analytics){
        const engine = BARRA_ANALYTICS.bind(analytics)
        window.BARRA_STATS = {...engine,metrics(...args){
          try {return engine.metrics(...args)} catch {return null}
        }}
      }
    } finally {clearTimeout(timer);controller.abort()}
  }
  async function start(pixels,init,stats) {
    let worker
    function send(data,transfer=[]) {
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Tiempo de espera agotado.')),10000)
        worker.onmessage=({data})=>{
          clearTimeout(timer)
          if(data.error)reject(Object.assign(Error(data.error),{trackingLoss:data.trackingLoss}))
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
      await Promise.all([ready??=prepare(),send({pixels,init})])
      stats.tracker='blood-worker'
      const step=async pixels=>{
        try{return await send({pixels},[pixels.buffer])}
        catch(error){
          if(error.trackingLoss)throw error
          stats.workerFailed=true
          throw Error('Falló el procesamiento. Volvé a marcar el disco para continuar con JavaScript.')
        }
      }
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
