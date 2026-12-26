// One dedicated worker per analysis; at most one RGBA buffer in flight.
'use strict'
const version = self.location.search
importScripts('tracking.js'+version)
let track
self.onmessage = async ({data:{pixels,init}}) => {
  try {
    if (init) {
      const response = await fetch('tracking.wasm'+version)
      const {instance:{exports:e}} = await WebAssembly.instantiate(await response.arrayBuffer(),{})
      e.__wasm_call_ctors?.()
      track = BARRA_TRACKING.create(e,pixels,...init)
      self.postMessage({ready:true})
    } else {
      self.postMessage({point:track(pixels)})
    }
  } catch (err) { self.postMessage({error:String(err.message||err),trackingLoss:!!err.trackingLoss}) }
}
