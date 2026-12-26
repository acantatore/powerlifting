// node test-tracking.cjs — compare the shipped WASM with app.js, no DOM or FFmpeg.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const read=file=>readFileSync(__dirname+'/'+file)
const src=read('app.js').toString()
const oracle=new Function('canvas','rearView','marks',
 src.slice(src.indexOf('function tracker('),src.indexOf('async function run('))+';return tracker')
const worker=vm.createContext({})
vm.runInContext(read('tracking.js').toString(),worker)
const {create}=worker.BARRA_TRACKING
const wasm=new WebAssembly.Instance(new WebAssembly.Module(read('tracking.wasm'))).exports
wasm.__wasm_call_ctors?.()
const w=300,h=280
function frame(cx,cy,r,rx=r,light=0){
 const d=new Uint8ClampedArray(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*(y*w+x),dx=x-cx,dy=y-cy
  const dist=(dx/rx)**2+(dy/r)**2
  const t=dist>1?20:dist>.43?180:dx<0?125:60
  d[i]=t+light+dx%13;d[i+1]=t+light+dy%17;d[i+2]=t+light;d[i+3]=255
 }
 return d
}
function pair(data,x,y,r,rear=false,rx=r,disc=false){
 const js=oracle({width:w,height:h},rear,[null,null,[x+rx]])(data,x,y,r,disc)
 const track=create(wasm,data,x,y,r,w,h,rear,rx,disc)
 return {js,track}
}
let compared=0
function check({js,track},data){
 const expected=js(data),actual=track(data)
 assert.deepEqual({...actual},expected,`frame ${compared}: ${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`)
 compared++
 return actual
}
const side=pair(frame(150,190,32),149.5,190.4,32)
try{
 for(let i=0;i<28;i++){
  const x=150+Math.min(10,i),y=190-5*Math.min(i,28-i)
  assert.deepEqual({...check(side,frame(x,y,32))},{x,y})
 }
}finally{side.track.close()}
side.track.close()
assert.throws(()=>side.track(frame(150,190,32)))
// Wide view with stride > 1 and a lateral ellipse. Interleave two trackers
// in one memory, reversing height and varying light on the way back.
const disc=pair(frame(150,190,90),150,190,90,false,90,true)
const rear=pair(frame(120,200,48,19),120,200,48,true,19)
try{
 for(let i=0;i<=36;i++){
  const lift=Math.min(i,36-i)
  check(disc,frame(150+Math.round(lift/2),190-lift*6,90,90,Math.round(i*.85)))
  check(rear,frame(120+lift,200-lift*8,48,19,lift*2))
 }
}finally{disc.track.close();rear.track.close()}
// The JS tracker supplies both the exact message and frame of failure.
function sameError(js,track){
 let message
 assert.throws(js,e=>!!(message=e.message))
 assert.throws(track,e=>e.message===message)
}
const flat=new Uint8ClampedArray(w*h*4).fill(120)
for(const x of [3,150]){
 sameError(()=>oracle({width:w,height:h},false)(flat,x,140,30,true),
  ()=>create(wasm,flat,x,140,30,w,h,false,30,true))
}
for(const adaptive of [false,true]){
 const p=pair(frame(150,140,30),150,140,30,false,30,adaptive)
 const blank=new Uint8ClampedArray(w*h*4)
 try{sameError(()=>p.js(blank),()=>p.track(blank))}finally{p.track.close()}
}
const occluded=pair(frame(150,140,30),150,140,30,false,30,true)
try{
 check(occluded,flat);check(occluded,flat)
 sameError(()=>occluded.js(flat),()=>occluded.track(flat))
}finally{occluded.track.close()}
console.log('Tracking WASM OK ·',compared,'frames + calibration and loss errors')
