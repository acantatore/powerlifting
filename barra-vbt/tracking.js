// Classic script for both the page and importScripts. The caller initializes WASM once.
;(()=>{
 'use strict'
 const messages=[null,'Elegí un centro alejado del borde.',
  'Falta contraste en el centro. Probá con mejor luz o una marca visible en el extremo de la barra.',
  'Se perdió el centro del disco. Revisá la trayectoria y recalibrá antes de continuar.']
 function check(status){
  if(status)throw Object.assign(Error(messages[status]||'No se pudo leer un cuadro.'),{trackingLoss:status===3})
 }
 function create(e,data,x,y,r,w,h,rearView,rx,useDisc=false){
  const bytes=w*h*4
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||bytes>0x7fffffff||data.length!==bytes)
   throw Error('No se pudo leer un cuadro.')
  const adaptive=rearView||useDisc?1:0
  if(!rearView)rx=r
  if(![x,y,r,rx].every(Number.isFinite)||r<1||rx<1||x< -1||x>w||y< -1||y>h||r>Math.max(w,h)*2||rx>Math.max(w,h)*2)
   throw Error(messages[1])
  const stateBytes=e.barra_state_bytes(),count=e.barra_samples(h,r,adaptive)>>>0
  const size=stateBytes+4*count+bytes
  const state=e.blood_alloc(size,16)>>>0
  if(!state)throw Error('No se pudo leer un cuadro.')
  const bank=state+stateBytes,frame=bank+4*count
  let closed=false
  function copy(d){
   if(closed||d.length!==bytes)throw Error('No se pudo leer un cuadro.')
   // Memory can grow between calls (another tracker may share this instance).
   new Uint8Array(e.memory.buffer,frame,bytes).set(d)
  }
  function track(d){
   copy(d)
   check(e.barra_step(state,frame,bytes,bank,count))
   const point=new Int32Array(e.memory.buffer,state,2)
   return {x:point[0],y:point[1]}
  }
  track.close=()=>{if(!closed){closed=true;e.blood_free(state,size)}}
  try{
   copy(data)
   check(e.barra_init(state,frame,bytes,bank,count,x,y,r,w,h,adaptive,rx))
   return track
  }catch(error){track.close();throw error}
 }
 globalThis.BARRA_TRACKING={create}
})()
